// 区域联营 TP-8 · region-timer 纯规则规范源(零 DB 依赖, 可单测)
// 依据: docs/specs/region-joint-operation-p0-detailed-design-v1.0.md §12.1(region-timer 拟增独立轻量定时器);
//       docs/specs/region-joint-operation-final-execution-plan-v1.0.md TP-8 行(周期对账/到期提醒/清理批次/配额告警;
//       任务幂等/重试/告警; 退款/终止/到期演练; 定时器按区域开关灰度; 可停用)。
// 口径:
//   - 区域灰度: 仅 config.regions[region_id].enabled===true 且 region 文档存在且未 disabled 的区域参与(缺省白名单为空=不处理任何区域, fail-closed);
//   - 总开关: config.enabled===false 时完全停用(仅写心跳/返回 skipped:'disabled');
//   - 任务可分别开关: 全局 config.tasks[task] 与区域级 regions[rid].tasks[task] 双层与门;
//   - 幂等: 对账报告/告警事件使用确定性 _id(sha1 摘要), 重放/并发 add 冲突即跳过; 调整单亦确定性 _id;
//   - 重试: 任务抛错入 retry_queue(指数退避 delay_ms * 2^(attempts-1)), 达 max_attempts 转 P1 dead 告警并出队;
//   - 时间口径: 云函数运行时 TZ=UTC, 北京日界一律 +8h 固定偏移(Date.UTC 语义)。
const crypto = require('crypto');

const DAY_MS = 86400000;
const HOUR_MS = 3600000;
const MIN_MS = 60000;
const CN_OFF = 8 * HOUR_MS;

const TASKS = ['reconcile', 'expire_remind', 'cleanup', 'quota_alert'];
const TASK_LABELS = {
  reconcile: '周期对账(台账/对账单/退款反向核对+差异入队)',
  expire_remind: '到期提醒(资质到期/过期、工单 SLA 超时、终止冻结期届满)',
  cleanup: '清理批次(过期导出归档/清除过期结果/清理旧定时器日志)',
  quota_alert: '配额告警(供给配额饱和度/导出积压/导出日用量)'
};

// region-timer 写入 platform_event 的 type 白名单(清理任务据此安全清理旧日志)
const EVENT_TYPES = [
  'region_timer_reconcile',
  'region_timer_reconcile_diff',
  'region_timer_qualification_expiring',
  'region_timer_qualification_expired',
  'region_timer_ticket_sla_overdue',
  'region_timer_termination_freeze_due',
  'region_timer_quota_alert',
  'region_timer_export_stuck',
  'region_timer_export_volume',
  'region_timer_task_failed',
  'region_timer_task_dead',
  'region_timer_config_set',
  'region_timer_kill_switch',
  'region_timer_run'
];

const BOUNDS = {
  qualification_days: { min: 1, max: 180, label: 'remind.qualification_days' },
  saturation_pct: { min: 50, max: 100, label: 'quota.saturation_pct' },
  export_pending_max_age_min: { min: 1, max: 1440, label: 'quota.export_pending_max_age_min' },
  export_daily_max: { min: 1, max: 100000, label: 'quota.export_daily_max' },
  export_purge_days: { min: 1, max: 365, label: 'cleanup.export_purge_days' },
  run_log_days: { min: 1, max: 365, label: 'cleanup.run_log_days' },
  batch: { min: 1, max: 500, label: 'cleanup.batch' },
  window_days: { min: 1, max: 31, label: 'reconcile.window_days' },
  max_orgs: { min: 1, max: 200, label: 'reconcile.max_orgs' },
  max_attempts: { min: 1, max: 5, label: 'retry.max_attempts' },
  delay_ms: { min: 60000, max: 86400000, label: 'retry.delay_ms' }
};

const DEFAULT_CONFIG = {
  enabled: true,            // 总开关(可停用)
  dry_run: false,           // 演练模式: 只统计不写业务变更与告警
  tasks: { reconcile: true, expire_remind: true, cleanup: true, quota_alert: true },
  regions: {},              // 区域灰度白名单: { REGION_X: { enabled: true, tasks: { ...覆盖 } } }
  remind: {
    qualification_days: 30,   // 资质/保险到期前提醒天数
    ticket_sla_overdue: true, // 工单 SLA 超时提醒
    termination_reminder: true
  },
  quota: {
    saturation_pct: 90,            // 供给配额饱和度告警阈值(%)
    export_pending_max_age_min: 30, // 导出任务 pending/running 超时判定(分钟)
    export_daily_max: 200          // 单区域单日导出任务数上限告警
  },
  cleanup: {
    export_purge_days: 30, // 终态导出任务保留天数(超期清除结果快照/令牌)
    run_log_days: 30,      // 定时器事件日志保留天数
    batch: 200             // 单区域单任务清理批上限
  },
  reconcile: {
    window_days: 1,       // 对账窗口(北京自然日, 默认昨日)
    max_orgs: 50,         // 单区域单轮最多对账合作方数
    alert_on_diff: true   // 发现差异发 P1 告警
  },
  retry: {
    max_attempts: 3,
    delay_ms: 600000      // 首次重试延迟 10 分钟; 之后指数退避
  }
};

function isInt(v) { return typeof v === 'number' && Number.isInteger(v); }
function toInt(v) {
  if (isInt(v)) return v;
  if (typeof v === 'string' && /^-?\d+$/.test(v.trim())) return parseInt(v.trim(), 10);
  return NaN;
}
function str(v) { return (v === undefined || v === null) ? '' : String(v).trim(); }
function isObj(v) { return !!v && typeof v === 'object' && !Array.isArray(v); }
function clone(v) { return JSON.parse(JSON.stringify(v)); }
function validKey(s) { return typeof s === 'string' && /^[A-Za-z0-9_\-:.]{1,64}$/.test(s); }

function defaultConfig() { return clone(DEFAULT_CONFIG); }

// 宽松归一(读库容错): 未知键丢弃, 缺省补默认; 区域白名单仅保留对象项
function normalizeConfig(raw) {
  const out = defaultConfig();
  if (!isObj(raw)) return out;
  if (typeof raw.enabled === 'boolean') out.enabled = raw.enabled;
  if (typeof raw.dry_run === 'boolean') out.dry_run = raw.dry_run;
  if (isObj(raw.tasks)) {
    for (const t of TASKS) if (typeof raw.tasks[t] === 'boolean') out.tasks[t] = raw.tasks[t];
  }
  if (isObj(raw.regions)) {
    for (const rid of Object.keys(raw.regions)) {
      if (!validKey(rid)) continue;
      const e = raw.regions[rid];
      if (!isObj(e)) continue;
      const re = { enabled: e.enabled === true, tasks: {} };
      if (isObj(e.tasks)) {
        for (const t of TASKS) if (typeof e.tasks[t] === 'boolean') re.tasks[t] = e.tasks[t];
      }
      out.regions[rid] = re;
    }
  }
  const sections = ['remind', 'quota', 'cleanup', 'reconcile', 'retry'];
  for (const sec of sections) {
    if (!isObj(raw[sec])) continue;
    for (const k of Object.keys(out[sec])) {
      const v = raw[sec][k];
      if (typeof out[sec][k] === 'boolean') { if (typeof v === 'boolean') out[sec][k] = v; }
      else if (typeof out[sec][k] === 'number' && typeof v === 'number' && Number.isFinite(v)) out[sec][k] = v;
    }
  }
  return out;
}

// 严格校验(写配置/执行前): 枚举与数值范围
function validateConfig(cfg) {
  const bad = (msg) => ({ ok: false, code: 'RT_CONFIG_BAD_FIELD', msg });
  if (!isObj(cfg)) return bad('config 须为对象');
  const norm = normalizeConfig(cfg);
  if (typeof cfg.enabled !== 'boolean') return bad('enabled 须为布尔');
  if (typeof cfg.dry_run !== 'boolean') return bad('dry_run 须为布尔');
  if (!isObj(cfg.tasks)) return bad('tasks 须为对象');
  for (const k of Object.keys(cfg.tasks)) {
    if (TASKS.indexOf(k) < 0) return bad('tasks 含未知任务: ' + k);
  }
  for (const t of TASKS) if (typeof cfg.tasks[t] !== 'boolean') return bad('tasks.' + t + ' 须为布尔');
  if (!isObj(cfg.regions)) return bad('regions 须为对象');
  for (const rid of Object.keys(cfg.regions)) {
    if (!validKey(rid)) return bad('regions 键非法(1~64 位标识): ' + rid);
    const e = cfg.regions[rid];
    if (!isObj(e) || typeof e.enabled !== 'boolean') return bad('regions.' + rid + '.enabled 须为布尔');
    if (e.tasks !== undefined) {
      if (!isObj(e.tasks)) return bad('regions.' + rid + '.tasks 须为对象');
      for (const k of Object.keys(e.tasks)) {
        if (TASKS.indexOf(k) < 0) return bad('regions.' + rid + '.tasks 含未知任务: ' + k);
        if (typeof e.tasks[k] !== 'boolean') return bad('regions.' + rid + '.tasks.' + k + ' 须为布尔');
      }
    }
  }
  for (const sec of ['remind', 'quota', 'cleanup', 'reconcile', 'retry']) {
    if (!isObj(cfg[sec])) return bad(sec + ' 须为对象');
    for (const k of Object.keys(cfg[sec])) {
      const def = DEFAULT_CONFIG[sec][k];
      if (def === undefined) return bad(sec + '.' + k + ' 为未知字段');
      if (typeof def === 'boolean') { if (typeof cfg[sec][k] !== 'boolean') return bad(sec + '.' + k + ' 须为布尔'); continue; }
      const b = BOUNDS[k];
      const n = toInt(cfg[sec][k]);
      if (!Number.isInteger(n)) return bad(sec + '.' + k + ' 须为整数');
      if (b && (n < b.min || n > b.max)) return bad(sec + '.' + k + ' 须在 ' + b.min + '..' + b.max);
    }
  }
  return { ok: true, fields: norm };
}

// 配置补丁合并(cur 归一后 + patch): regions 按区域 key 合并, 值 null = 移除该区域灰度;
// 任务子集合并; 其余 section 逐字段覆盖。返回 validateConfig 结果。
function mergeConfigPatch(cur, patch) {
  const base = normalizeConfig(cur);
  if (!isObj(patch)) return { ok: false, code: 'RT_CONFIG_BAD_FIELD', msg: 'patch 须为对象' };
  const next = clone(base);
  for (const k of Object.keys(patch)) {
    if (k === 'regions') {
      if (!isObj(patch.regions)) return { ok: false, code: 'RT_CONFIG_BAD_FIELD', msg: 'regions 须为对象' };
      for (const rid of Object.keys(patch.regions)) {
        const v = patch.regions[rid];
        if (v === null) { delete next.regions[rid]; continue; }
        if (!isObj(v)) return { ok: false, code: 'RT_CONFIG_BAD_FIELD', msg: 'regions.' + rid + ' 须为对象或 null' };
        const prev = next.regions[rid] || { enabled: false, tasks: {} };
        const merged = {
          enabled: typeof v.enabled === 'boolean' ? v.enabled : prev.enabled,
          tasks: Object.assign({}, prev.tasks)
        };
        if (v.tasks !== undefined) {
          if (!isObj(v.tasks)) return { ok: false, code: 'RT_CONFIG_BAD_FIELD', msg: 'regions.' + rid + '.tasks 须为对象' };
          for (const t of Object.keys(v.tasks)) {
            if (TASKS.indexOf(t) < 0) return { ok: false, code: 'RT_CONFIG_BAD_FIELD', msg: 'regions.' + rid + '.tasks 含未知任务: ' + t };
            if (v.tasks[t] === null) { delete merged.tasks[t]; continue; }
            if (typeof v.tasks[t] !== 'boolean') return { ok: false, code: 'RT_CONFIG_BAD_FIELD', msg: 'regions.' + rid + '.tasks.' + t + ' 须为布尔' };
            merged.tasks[t] = v.tasks[t];
          }
        }
        next.regions[rid] = merged;
      }
    } else if (k === 'tasks') {
      if (!isObj(patch.tasks)) return { ok: false, code: 'RT_CONFIG_BAD_FIELD', msg: 'tasks 须为对象' };
      for (const t of Object.keys(patch.tasks)) {
        if (TASKS.indexOf(t) < 0) return { ok: false, code: 'RT_CONFIG_BAD_FIELD', msg: 'tasks 含未知任务: ' + t };
        if (typeof patch.tasks[t] !== 'boolean') return { ok: false, code: 'RT_CONFIG_BAD_FIELD', msg: 'tasks.' + t + ' 须为布尔' };
        next.tasks[t] = patch.tasks[t];
      }
    } else if (['remind', 'quota', 'cleanup', 'reconcile', 'retry'].indexOf(k) >= 0) {
      if (!isObj(patch[k])) return { ok: false, code: 'RT_CONFIG_BAD_FIELD', msg: k + ' 须为对象' };
      for (const f of Object.keys(patch[k])) {
        if (next[k][f] === undefined) return { ok: false, code: 'RT_CONFIG_BAD_FIELD', msg: k + '.' + f + ' 为未知字段' };
        next[k][f] = patch[k][f];
      }
    } else if (k === 'enabled' || k === 'dry_run') {
      if (typeof patch[k] !== 'boolean') return { ok: false, code: 'RT_CONFIG_BAD_FIELD', msg: k + ' 须为布尔' };
      next[k] = patch[k];
    } else {
      return { ok: false, code: 'RT_CONFIG_BAD_FIELD', msg: '未知配置字段: ' + k };
    }
  }
  return validateConfig(next);
}

// 灰度区域列表(启用中的区域白名单)
function grayRegionsOf(cfg) {
  const c = normalizeConfig(cfg);
  if (!c.enabled) return [];
  return Object.keys(c.regions).filter((rid) => c.regions[rid] && c.regions[rid].enabled === true).sort();
}

// 某区域本轮应执行任务(总开关 -> 区域灰度 -> 全局任务开关 -> 区域任务覆盖 四重与门)
function activeTasksOf(cfg, regionId) {
  const c = normalizeConfig(cfg);
  if (!c.enabled) return [];
  const re = c.regions[regionId];
  if (!re || re.enabled !== true) return [];
  const rt = re.tasks || {};
  return TASKS.filter((t) => c.tasks[t] !== false && rt[t] !== false);
}

// ───────── 北京日界 / 对账周期 ─────────
function beijingDayStart(now) {
  const n = Number(now) || 0;
  return Math.floor((n + CN_OFF) / DAY_MS) * DAY_MS - CN_OFF;
}
function beijingDateString(ts) {
  const d = new Date(Number(ts) + CN_OFF);
  const p = (x) => String(x).padStart(2, '0');
  return d.getUTCFullYear() + '-' + p(d.getUTCMonth() + 1) + '-' + p(d.getUTCDate());
}
// 对账窗口: [period_end - window_days*DAY, period_end), period_end = 今北京 00:00
function computeReconcilePeriod(now, windowDays) {
  const wd = (isInt(windowDays) && windowDays >= 1 && windowDays <= 31) ? windowDays : 1;
  const todayStart = beijingDayStart(now);
  const start = todayStart - wd * DAY_MS;
  return {
    period_start: start,
    period_end: todayStart,
    period_key: beijingDateString(start) + '_' + wd + 'd',
    window_days: wd
  };
}

// ───────── 确定性幂等 ID ─────────
function sha1hex(s) { return crypto.createHash('sha1').update(String(s)).digest('hex'); }
function reconcileEventId(regionId, orgId, periodKey) {
  return 'rt_rec_' + sha1hex([regionId, orgId, periodKey].join('|')).slice(0, 24);
}
function adjustmentId(regionId, orgId, periodKey, diffKey) {
  return 'adj_rt_' + sha1hex([regionId, orgId, periodKey, diffKey].join('|')).slice(0, 24);
}
function alertEventId(kind, parts) {
  const arr = Array.isArray(parts) ? parts : [parts];
  return 'rt_' + String(kind) + '_' + sha1hex(arr.map((x) => String(x)).join('|')).slice(0, 24);
}

// ───────── 对账时间取值/过滤 ─────────
function occTimeOfOrder(o) {
  const fund = o && o.fund ? o.fund : {};
  return Number(fund.settled_at) || Number(o && o.service_completed_at) || Number(o && o.evaluated_at)
    || Number(o && o.updated_at) || Number(o && o.created_at) || 0;
}
function occTimeOfLedger(r) {
  return Number(r && r.occurred_at != null ? r.occurred_at : (r && r.created_at)) || 0;
}
function inPeriod(time, start, end) {
  const t = Number(time) || 0;
  return t >= Number(start) && t < Number(end);
}
function filterRowsInPeriod(rows, timeFn, start, end) {
  return (Array.isArray(rows) ? rows : []).filter((r) => r && inPeriod(timeFn(r), start, end));
}

// ───────── 到期/提醒判定 ─────────
// 资质有效期状态: expired(已过期) / expiring(临期 <= remindDays) / ok
function qualificationExpiryState(q, now, remindDays) {
  const validTo = q && q.valid_to != null ? Number(q.valid_to) : NaN;
  if (!Number.isFinite(validTo) || validTo <= 0) return { state: 'ok', days_left: null, valid_to: null };
  const n = Number(now) || 0;
  if (validTo < n) return { state: 'expired', days_left: Math.floor((validTo - n) / DAY_MS), valid_to: validTo };
  const days = (validTo - n) / DAY_MS;
  const rd = (isInt(remindDays) && remindDays > 0) ? remindDays : 30;
  if (days <= rd) return { state: 'expiring', days_left: Math.ceil(days), valid_to: validTo };
  return { state: 'ok', days_left: Math.floor(days), valid_to: validTo };
}

// 工单 SLA 超时阶段(仅未结单工单; 与 TP-7 region_ops_rules.ticketSlaState 同口径)
function ticketSlaOverdue(ticket, now) {
  const t = ticket || {};
  const sla = isObj(t.sla) ? t.sla : {};
  const ts = str(t.ticket_status);
  if (ts === 'resolved' || ts === 'closed' || sla.resolved_at != null) return { overdue: false, stages: [], overdue_ms: 0 };
  const n = Number(now) || 0;
  const stages = [];
  let maxOverdue = 0;
  const check = (stage, dueKey, doneKey) => {
    const due = sla[dueKey] != null ? Number(sla[dueKey]) : NaN;
    if (!Number.isFinite(due) || due <= 0) return;
    const done = sla[doneKey] != null ? Number(sla[doneKey]) : null;
    if (done != null) return;
    if (n > due) {
      stages.push(stage);
      maxOverdue = Math.max(maxOverdue, n - due);
    }
  };
  check('first_response', 'first_response_due_at', 'first_response_at');
  check('accept', 'accept_due_at', 'accepted_at');
  // 结单阶段: 未 resolved 且已过 close_due_at(不论是否已首响/受理)
  const closeDue = sla.close_due_at != null ? Number(sla.close_due_at) : NaN;
  if (Number.isFinite(closeDue) && closeDue > 0 && n > closeDue) {
    stages.push('close');
    maxOverdue = Math.max(maxOverdue, n - closeDue);
  }
  return { overdue: stages.length > 0, stages, overdue_ms: maxOverdue };
}

// 终止 SOP 冻结期届满提醒(仅 in_progress 且 freeze_until 已到)
function terminationFreezeDue(org, now) {
  const t = org && isObj(org.termination) ? org.termination : null;
  if (!t || t.status !== 'in_progress') return { due: false, freeze_until: null };
  const fz = t.freeze_until != null ? Number(t.freeze_until) : NaN;
  if (!Number.isFinite(fz) || fz <= 0) return { due: false, freeze_until: null };
  const n = Number(now) || 0;
  if (n < fz) return { due: false, freeze_until: fz };
  return { due: true, freeze_until: fz };
}

// ───────── 清理/配额判定 ─────────
function exportTaskExpired(task, now) {
  if (!task) return false;
  if (task.status !== 'success') return false;
  const exp = task.expires_at != null ? Number(task.expires_at) : NaN;
  return Number.isFinite(exp) && exp > 0 && Number(now) > exp;
}
// 终态导出任务且更新时间早于保留期 -> 可清除结果快照/令牌(软清理, 保留审计记录)
function exportTaskPurgeable(task, now, purgeDays) {
  if (!task) return false;
  if (['cancelled', 'failed', 'expired'].indexOf(task.status) < 0) return false;
  if (task.purged_at != null) return false;
  const pd = (isInt(purgeDays) && purgeDays > 0) ? purgeDays : 30;
  const upd = Number(task.updated_at || task.created_at) || 0;
  return upd > 0 && Number(now) - upd > pd * DAY_MS;
}
function eventPurgeable(evt, now, runLogDays) {
  if (!evt || typeof evt.type !== 'string') return false;
  if (evt.type.indexOf('region_timer_') !== 0) return false;
  if (EVENT_TYPES.indexOf(evt.type) < 0) return false;
  const days = (isInt(runLogDays) && runLogDays > 0) ? runLogDays : 30;
  const ca = Number(evt.created_at) || 0;
  return ca > 0 && Number(now) - ca > days * DAY_MS;
}
function bindingSaturationBp(binding) {
  const b = binding || {};
  const cap = Math.round(Number(b.capacity_quota) || 0);
  const used = Math.round(Number(b.quota_used) || 0);
  if (cap <= 0) return used > 0 ? 10000 : 0;
  return Math.min(10000, Math.floor(used * 10000 / cap));
}
function quotaBreached(binding, saturationPct) {
  const pct = (isInt(saturationPct) && saturationPct > 0 && saturationPct <= 100) ? saturationPct : 90;
  return bindingSaturationBp(binding) >= pct * 100;
}
function exportTaskStuck(task, now, maxAgeMin) {
  if (!task) return false;
  if (task.status !== 'pending' && task.status !== 'running') return false;
  const mm = (isInt(maxAgeMin) && maxAgeMin > 0) ? maxAgeMin : 30;
  const t = Number(task.updated_at || task.created_at) || 0;
  return t > 0 && Number(now) - t > mm * MIN_MS;
}

// ───────── 重试队列 ─────────
// 失败入队: attempts+1, 指数退避 delay_ms * 2^(attempts-1); 达 max_attempts -> dead(出队, 发 P1)
function makeRetryEntry(entry, error, now, retryCfg) {
  const rc = Object.assign({}, DEFAULT_CONFIG.retry, isObj(retryCfg) ? retryCfg : {});
  const maxAttempts = (isInt(rc.max_attempts) && rc.max_attempts >= 1) ? rc.max_attempts : 3;
  const delay = (isInt(rc.delay_ms) && rc.delay_ms >= 60000) ? rc.delay_ms : DEFAULT_CONFIG.retry.delay_ms;
  const attempts = (Number(entry && entry.attempts) || 0) + 1;
  const next = Object.assign({}, entry || {}, {
    id: (entry && entry.id) || ('rtq_' + sha1hex([(entry && entry.task) || '', (entry && entry.region_id) || '', now].join('|')).slice(0, 20)),
    attempts,
    last_error: String((error && (error.message || error)) || '').slice(0, 200),
    updated_at: Number(now) || 0
  });
  if (attempts >= maxAttempts) {
    const dead = Object.assign({}, next, { next_at: null, dead_at: Number(now) || 0 });
    return { dead: true, entry: null, dead_entry: dead };
  }
  const backoff = delay * Math.pow(2, attempts - 1);
  next.next_at = (Number(now) || 0) + backoff;
  return { dead: false, entry: next, dead_entry: null };
}
function dueRetries(queue, now) {
  return (Array.isArray(queue) ? queue : []).filter((e) => e && e.next_at != null && Number(e.next_at) <= Number(now));
}

module.exports = {
  DAY_MS, HOUR_MS, MIN_MS, CN_OFF,
  TASKS, TASK_LABELS, EVENT_TYPES, BOUNDS, DEFAULT_CONFIG,
  defaultConfig, normalizeConfig, validateConfig, mergeConfigPatch,
  grayRegionsOf, activeTasksOf,
  beijingDayStart, beijingDateString, computeReconcilePeriod,
  sha1hex, reconcileEventId, adjustmentId, alertEventId,
  occTimeOfOrder, occTimeOfLedger, inPeriod, filterRowsInPeriod,
  qualificationExpiryState, ticketSlaOverdue, terminationFreezeDue,
  exportTaskExpired, exportTaskPurgeable, eventPurgeable,
  bindingSaturationBp, quotaBreached, exportTaskStuck,
  makeRetryEntry, dueRetries
};
