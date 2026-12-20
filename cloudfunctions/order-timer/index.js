// @VERIFIED 2026-10-13 已真机验证：order-timer 游标分页(禁用 skip)+单轮500硬上限+9段 scanAll+trackBacklog+R2争议升级/停用恢复（依据：project_memory L103-106, L113, L210）
// 对应 PRD 章节：PRD 8.3 订单超时与梯度退款统一规则 / 附录G 状态机
// 2026-11-05 N-3: 改期默认值统一由 _shared/config_defaults.js 副本提供（sync-config-defaults.ps1 同步）
const { resolveModify } = require('./config_defaults');
// order-timer 超时自动流转 · 定时触发器(云端 cron `0 */10 * * * * *`，每10分钟；2026-12-20 tcb 回读确认，配额治理 5→10 分钟) + 云端测试(action=run)
// 规则(rules.md §14):
//   S1 待确认 15 分钟未完成四确认 → 自动 S6 并释放需求回 matching
//   S0 待支付 30 分钟未支付(pay_expire_at) → 自动 S6
//   S3.5 中断超过 24 小时 → 默认转 S4(部分完成)
//   S2.5 改期申请超过确认时限(默认2小时)未确认 → 自动拒绝, 回原状态 S2/S3, 不改服务时间
//   S5 完成后 48 小时未评价 → 系统默认 4 星评价转 S9, 耍伴信用分 +1
const cloud = require('wx-server-sdk');
cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });
const db = cloud.database();
const _ = db.command;
const col = (n) => db.collection(n);
const log = require('./logger');
const { writeAudit } = require('./audit');
// 评价激励发放(规范源 _shared/eval_reward_grant.js, 修改后跑 sync-eval-reward-grant.ps1): C-P2-5 层2 补偿重试复用
const { grantEvalRewards } = require('./eval_reward_grant');
const { getGlobalConfig } = require('./config_cache');  // 2026-10-28 用量治理: admin_config 进程内 30s 缓存(规范源 _shared/config_cache.js)
// Wave1 状态机单源(规范源 _shared/order_state.js, 修改后跑 sync-order-state.ps1): CAS 语义收敛
const { casTransition } = require('./order_state');
// Wave2 止血⑥: S2 履约催办三段式纯规则(规范源 _shared/urge_rules.js, 修改后跑 sync-urge-rules.ps1)
const { dueStages } = require('./urge_rules');
// 订阅消息统一封装(2026-11-02 方案A): 规范源 _shared/sub_msg.js, 修改后跑 sync-sub-msg.ps1
const { softCanSend, sentPatch, exhaustedPatch, withKey, sendOnce } = require('./sub_msg');
// 信用分规则(规范源 _shared/credit_rules.js, 修改后跑 sync-credit-rules.ps1)
const { starCreditDelta } = require('./credit_rules');
// G3 超时前提醒纯规则(规范源 _shared/timeout_remind_rules.js, 修改后跑 sync-timeout-remind-rules.ps1)
const { dueRemindStages, remindCfg } = require('./timeout_remind_rules');
// 物理拆分(2026-10-13): 扫描段落已抽到同级模块(action_*.js), 经 sectionCtx 注入共享符号; 段内禁 require('./index')
const SECTIONS = Object.assign({},
  require('./action_timeout'),
  require('./action_modify'),
  require('./action_lifecycle'),
  require('./action_account'),
  require('./action_select_stale'),
);

const BATCH = 50; // 单次每类状态最多处理笔数, 防止超时

// 积压监控(P2): 某类扫描取满 BATCH 说明可能有 >BATCH 笔待处理(本轮只推进前 BATCH 笔),
//   记录到本次运行结果的 backlog 字段并告警, 供运维观测; 持续积压时需提高 BATCH 或分页循环。
const _backlog = [];
function trackBacklog(tag, arr) {
  if (arr && arr.length >= BATCH) { _backlog.push(tag + ':' + arr.length); log.w(`[backlog] ${tag} 取满 ${arr.length}/${BATCH}, 可能有积压`); }
}

// 分页扫描(2026-10-12 批1.3 引入; 2026-10-13 留存负债闭环改游标分页):
//   原 skip 分页在「并发写者活跃且单段积压 >BATCH」时有 skip 漂移: 前页文档被并发改写离开结果集后,
//   后续页 skip 定位整体前移 → 越过未处理文档(影响为延迟一轮, 且已由各段 CAS 防重复处理)。
//   改游标分页: 每页带「上页末位 _id」条件(_id 恒有索引, 无需新建组合索引; 云端实测 sort:{_id:1} 过滤查询可用,
//   生产先例 action_audit_verify.js), 并发增删改既不会跳过也不会重扫, 对写者完全稳定。
// 已于 2026-10-12 全量推广到所有状态扫描段(S1/S0/S2/S2_5/S3 里程碑/S3 加时/S3.5/S4/S5/S8/停用恢复)。
const SCAN_PAGE = BATCH;
const SCAN_MAX = 500;
async function scanAll(coll, buildWhere, cap) {
  const limit = cap || SCAN_MAX;
  const out = [];
  let lastId = '';
  while (out.length < limit) {
    const base = buildWhere();
    const cond = lastId ? Object.assign({}, base, { _id: _.gt(lastId) }) : base;
    const r = await col(coll).where(cond).orderBy('_id', 'asc').limit(SCAN_PAGE).get()
      .catch((e) => { log.w(`[scanAll] ${coll} 分页查询失败: ${e && e.message}`); return { data: [] }; });
    const rows = r.data || [];
    if (!rows.length) break;
    rows.forEach((x) => out.push(x));
    lastId = rows[rows.length - 1]._id;
    if (rows.length < SCAN_PAGE) break;
  }
  return out;
}

async function getConfig() {
  try {
    const c = await getGlobalConfig(db);   // 30s 进程内缓存(2026-10-28 用量治理)
    if (c) return c;
  } catch (e) { log.w('order-timer config read fail, fallback defaults', e && e.message); }  // 2026-11-15 D批: 空 catch 补留痕(兜底默认值不变)
  return { s1_timeout_min: 15, s0_timeout_min: 30, interrupt_timeout_h: 24, eval_window_h: 48, default_star: 4, after_sale_days: 15, partial_judge_days: 7, start_apply_timeout_min: 15, finish_confirm_timeout_min: 30 };
}

function num(v, fallback) {
  const n = Number(v);
  return (v === undefined || v === null || Number.isNaN(n)) ? fallback : n;
}

async function logStatus(orderId, from, to, action, operator) {
  await col('order_status_log').add({ data: {
    order_id: orderId, from_status: from, to_status: to,
    action, operator,
    created_at: Date.now(), updated_at: Date.now(), is_deleted: false
  }});
}

// 条件更新(防并发/防重复跑): 仅当订单仍处于 expectStatus 时更新, 返回是否"抢到"
// 语义收敛至 _shared/order_state.js 的 casTransition(规范源); 本处仅注入本地 col/_。
async function casStatus(orderId, expectStatus, patch, event) {
  return casTransition(col, _, orderId, expectStatus, patch, event ? { event } : undefined);
}

// ───────── error_scan 巡检(D7): 聚合窗口内异常 → 推管理员 system_notice ─────────
// 窗口 = 上次扫描以来(admin_config.error_scan_last_at; 缺省回看 1h, 单次最多 24h 防首次轰炸)。
// 游标推进天然去重: 持续存在的旧异常只在进入窗口那一刻报一次, 不逐 5 分钟重复轰炸。
// 巡检项: ①P0/P1 平台事件 ②audit_log result=fail ③卡死提现(processing 超 48h) ④网关鉴权失败突增(窗口≥3 次, 防单次误输噪声)
//
// 巡检豁免(批2.1 配置化): 豁免项提到 admin_config.error_scan_exempt_types(字符串数组), 缺省用内置默认(等价改造前行为)。
//   元素格式: "type"(豁免该类型全部) 或 "type:reason"(仅豁免 payload.reason 匹配者)。
//   内置默认: ①admin_probe:no_openid —— 无身份的机器调用(云端测试面板/运维探针/云函数互调),
//     不是可疑用户行为(真实越权探测是 reason=not_in_whitelist, 仍照常告警);
//     ②s4_stale_escalate —— order-timer 自身「S4 裁期届满 → 平台介入」的兜底推进, 属正常业务流转。
//   保留告警: safety_sos(P0 真实安全求助, 运营唯一主动触达) 等。
//   运维改配置: config_set 传 error_scan_exempt_types(数组, 全量替换); 空数组=全部恢复告警。
const DEFAULT_SCAN_EXEMPT = ['admin_probe:no_openid', 's4_stale_escalate'];
function scanExemptList(cfg) {
  const raw = cfg && cfg.error_scan_exempt_types;
  const list = (Array.isArray(raw) && raw.length) ? raw : DEFAULT_SCAN_EXEMPT;
  return list.map((x) => String(x)).filter(Boolean);
}
function isScanExemptEvent(e, exempt) {
  if (!e) return false;
  const type = String(e.type || '');
  const reason = String((e.payload || {}).reason || '');
  return exempt.some((rule) => {
    const i = rule.indexOf(':');
    const t = i < 0 ? rule : rule.slice(0, i);
    const r = i < 0 ? '' : rule.slice(i + 1);
    if (t !== type) return false;
    return r === '' ? true : r === reason;
  });
}

// 分级与收敛(批2.2):
//   severity —— 含 P0 平台事件 → P0(立即推, 不受收敛抑制); 其余 → P1(合并计数)。
//   收敛 —— 同一批异常签名连续两轮相同 → 静默(不再逐轮轰炸); 但距上次推送 ≥ SCAN_REPUSH_MS 仍重推一次(防运营漏看后彻底静默)。
const SCAN_REPUSH_MS = 3600 * 1000;

async function errorScan(now, cfg, adminOpenids) {
  const lastAt = Number(cfg.error_scan_last_at) || now - 3600 * 1000;
  const windowStart = Math.max(lastAt, now - 24 * 3600 * 1000);
  const exempt = scanExemptList(cfg);
  const issues = {};
  // 1. P0/P1 平台事件
  try {
    const r = await col('platform_event').where({ level: _.in(['P0', 'P1']), created_at: _.gt(windowStart) })
      .orderBy('created_at', 'asc').limit(50).get();
    const list = (r.data || []).filter((e) => !isScanExemptEvent(e, exempt));   // 剔除机器噪声/业务兜底事件
    if (list.length) issues.platform_events = list.map((e) => `${e.level}/${e.type}`);
  } catch (e) { log.d(`error_scan platform_event fail: ${e.message}`); }
  // 2. 审计失败(写操作失败留证; 集中突增通常意味着资金/鉴权链路异常)
  try {
    const r = await col('audit_log').where({ result: 'fail', at: _.gt(windowStart) }).count();
    if ((r.total || 0) > 0) issues.audit_fails = r.total;
  } catch (e) { log.d(`error_scan audit_log fail: ${e.message}`); }
  // 3. 卡死提现: processing 超 48h(mock T+1 到账回写依赖钱包入口触发, 超时即链路异常)
  try {
    const r = await col('withdraw_record')
      .where({ status: 'processing', created_at: _.lt(now - 48 * 3600 * 1000), is_deleted: false }).count();
    if ((r.total || 0) > 0) issues.stuck_withdrawals = r.total;
  } catch (e) { log.d(`error_scan withdraw fail: ${e.message}`); }
  // 4. 网关鉴权失败突增: admin-web 对 bad_key/missing_key 拒绝时写 platform_event(P2, type=gateway_bad_key)
  //    聚合窗口内次数, ≥3 才报(单次误输/端口扫描噪声不轰炸); 连续突增通常意味着密钥泄露或被暴力尝试
  try {
    const r = await col('platform_event').where({ type: 'gateway_bad_key', created_at: _.gt(windowStart) }).count();
    const gwN = r.total || 0;
    if (gwN >= 3) issues.gateway_bad_keys = gwN;
  } catch (e) { log.d(`error_scan gateway fail: ${e.message}`); }

  const issueCount = (issues.platform_events ? issues.platform_events.length : 0)
    + (issues.audit_fails || 0) + (issues.stuck_withdrawals || 0) + (issues.gateway_bad_keys || 0);
  const hasP0 = (issues.platform_events || []).some((s) => s.indexOf('P0/') === 0);
  const severity = issueCount > 0 ? (hasP0 ? 'P0' : 'P1') : '';
  // 异常签名(仅结构化要点, 排序后 join → 与事件先后无关): 用于「同一批连续两轮无变化则静默」
  const sig = issueCount ? JSON.stringify({
    pe: (issues.platform_events || []).slice().sort(),
    af: issues.audit_fails || 0,
    sw: issues.stuck_withdrawals || 0,
    gw: issues.gateway_bad_keys || 0
  }) : '';
  const lastSig = String(cfg.error_scan_last_sig || '');
  const lastPushAt = Number(cfg.error_scan_last_push_at) || 0;

  let pushed = false;
  if (issueCount > 0 && adminOpenids.length) {
    // 推送时机: 签名变化(首次出现/内容变化 → 立即推) 或 距上次推送 ≥1h(防漏看后彻底静默); 其余静默收敛。
    // 注: P0 与 P1 走同一收敛规则 —— 新出现的 P0 因签名变化即被立即推送, 不会延迟; 持续存在的 P0 也不会每 5 分钟轰炸。
    const changed = sig !== lastSig;
    const dueRepush = !changed && (now - lastPushAt >= SCAN_REPUSH_MS);
    if (changed || dueRepush) {
      const body = [
        issues.platform_events ? `P0/P1事件 ${issues.platform_events.length} 条: ${issues.platform_events.slice(0, 5).join(', ')}` : '',
        issues.audit_fails ? `审计失败 ${issues.audit_fails} 条` : '',
        issues.stuck_withdrawals ? `卡死提现(>48h在途) ${issues.stuck_withdrawals} 笔` : '',
        issues.gateway_bad_keys ? `网关鉴权失败突增 ${issues.gateway_bad_keys} 次` : ''
      ].filter(Boolean).join('; ');
      const rsErrScan = await Promise.allSettled(adminOpenids.map((openid) => col('system_notice').add({ data: {
        to_openid: openid, order_id: '', type: 'error_scan', severity,
        title: `巡检报告[${severity}]: 发现 ${issueCount} 条异常`,
        body,
        action_key: '', action_payload: {},
        created_at: now, read: false
      }})));
      rsErrScan.forEach((r) => { if (r.status === 'rejected') log.d(`error_scan notice fail: ${(r.reason && (r.reason.message || r.reason)) || ''}`); });
      pushed = true;
    }
  }
  // 游标推进(无论有无异常) + 心跳: 供门禁自观测「巡检是否在跑」(观测断层补丁, 见 docs/verification/tech-review-20261006.md P1)
  // 同时落异常签名与上次推送时间, 供下轮收敛判定。
  const curPatch = { error_scan_last_at: now, error_scan_heartbeat_at: now, updated_at: now, error_scan_last_sig: sig };
  if (pushed) curPatch.error_scan_last_push_at = now;
  // 2026-11-09 P3-28: 写入失败必须留痕(游标/心跳不推进会导致巡检窗口重复), 不再静默
  await col('admin_config').doc('global').update({ data: curPatch })
    .catch((e) => log.w('error_scan cursor write fail:', (e && e.message) || e));
  return { issue_count: issueCount, severity, issues, pushed, suppressed: issueCount > 0 && !pushed };
}

// ───────── C-P2-5 层2: 评价激励补偿重试扫描 ─────────
// 扫描 audit_log 中 result=fail 的 eval_reward_grant 记录, 对未写 eval_reward_at 标记的订单重试发放。
// 幂等靠层1 grantEvalRewards: grantOne 现金/信用分各自判重(已发跳过、未发补发); 双侧成功才写标记。
// audit_log 是不可变哈希链, 不能改旧记录 → 靠 order_main.eval_reward_at 是否存在去重(已成功则跳过)。
// 持续失败 → 每 5min 重试直到成功; 重试仍 fail 会再写一条 audit_log → error_scan 下个窗口告警推管理员。
async function rewardCompensate(now, cfg) {
  const out = { scanned: 0, retried: 0, succeeded: 0, failed: 0, skipped: 0 };
  let fails = [];
  try {
    const since = now - 7 * 86400 * 1000;
    const r = await col('audit_log').where({ action: 'eval_reward_grant', result: 'fail', at: _.gt(since) })
      .orderBy('at', 'asc').limit(50).get();
    fails = (r && r.data) || [];
  } catch (e) { log.d(`reward_compensate scan fail: ${e.message}`); return out; }
  out.scanned = fails.length;
  const orderIds = [...new Set(fails.map((f) => f && f.target_id).filter(Boolean))];
  const deps = { db, col, _, log, writeAudit, getConfig: async () => cfg };
  for (const orderId of orderIds) {
    try {
      const o = await col('order_main').doc(orderId).get();
      const order = o && o.data;
      // 已写标记 → 已补偿成功(或评价流程已发放), 跳过避免重复触发通知/审计
      if (!order || order.eval_reward_at) { out.skipped++; continue; }
      out.retried++;
      await grantEvalRewards(deps, order, now);
      // 判定成功: 重试后轮询标记(grantEvalRewards 双侧成功才写标记)
      const chk = await col('order_main').doc(orderId).get();
      if (chk && chk.data && chk.data.eval_reward_at) out.succeeded++; else out.failed++;
    } catch (e) { log.w(`reward_compensate retry fail(${orderId}): ${e.message}`); out.failed++; }
  }
  return out;
}

// ───────── audit_log 留存清理(P2): 每日 UTC 19 点(≈北京 03:00)删除 90 天前 audit_log ─────────
// 幂等: admin_config.audit_prune_last_day 记已执行 UTC 日期, 同一天只清一次(定时器每 5 分钟可能命中多次 19 点档)。
// 安全: 默认 dry-run 只统计(admin_config.audit_prune_dry_run 缺省 true); 人工确认数量合理后经 config_set 置 false 才真删。
// 结果落库(2026-10-07 补): 每轮(含 dry-run)把 {at,dry_run,matched,pruned,cutoff,days} 写入 admin_config.audit_prune_last,
//   供 config_get / export_collection 观测——此前结果只在函数返回值里, 而 order-timer 不经 HTTP 网关代理, 无法读取。
// 链安全: audit_verify 只重算每条内容哈希 + 校验 i>0 的 prev_hash 链接(起点 i=0 豁免),
//   故删除「最早的连续时间段」不会产生断链告警, 校验仍为 verdict=ok。
// 真删: 分页取 _id 批量删, 单次上限 5000 防跑飞。
const PRUNE_DAYS = 90;
const PRUNE_CAP = 5000;
async function auditPrune(now, cfg) {
  const gmtHour = new Date(now).getUTCHours();
  if (gmtHour !== 19) return { pruned: 0, dry_run: null, matched: 0, skipped: 'not_utc19' };
  const dayKey = new Date(now).toISOString().slice(0, 10);
  if (cfg.audit_prune_last_day === dayKey) return { pruned: 0, dry_run: null, matched: 0, skipped: 'already_today' };
  const cutoff = now - PRUNE_DAYS * 86400000;
  const dryRun = cfg.audit_prune_dry_run !== false; // 缺省 dry-run(不删)
  let matched = 0;
  try {
    const cnt = await col('audit_log').where({ at: _.lt(cutoff) }).count();
    matched = cnt.total || 0;
  } catch (e) { log.d(`auditPrune count fail: ${e.message}`); }
  let pruned = 0;
  if (!dryRun) {
    try {
      while (pruned < PRUNE_CAP) {
        const r = await col('audit_log').where({ at: _.lt(cutoff) }).limit(100).get();
        const list = r.data || [];
        if (!list.length) break;
        await Promise.allSettled(list.map((d) => col('audit_log').doc(d._id).remove()));
        pruned += list.length;
        if (list.length < 100) break;
      }
    } catch (e) { log.d(`auditPrune delete fail: ${e.message}`); }
  }
  // 结果落库(含 dry-run): 供 config_get / export_collection 观测;
  // dry-run 不写 last_day, 保持「置 false 后下一个 UTC 19 点档立即真删」的语义。
  const patch = { audit_prune_last: { at: now, dry_run: dryRun, matched, pruned, cutoff, days: PRUNE_DAYS } };
  if (!dryRun) patch.audit_prune_last_day = dayKey;
  // 2026-11-09 P3-28: 结果落库失败必须留痕, 不再静默
  await col('admin_config').doc('global').update({ data: patch })
    .catch((e) => log.w('audit_prune result write fail:', (e && e.message) || e));
  return { pruned, dry_run: dryRun, matched, skipped: '' };
}

// ── 需求①站内抢单通知: 向「范围内可接耍伴」批量推 system_notice 引导抢单 ──
// 触发: demand 落 grab_notify_pending=true(broadcast/select, demand-publish 写入); direct 定向已单发邀请, 不群发
// 距离/可接过滤对齐 home-action.nearby 与 demand-publish.buildRecommendPartners;
// system_notice 格式对齐 demand-publish direct_invite(jump_demand + demand_id)。
// 幂等/断点续跑: 处理完该需求 CAS 置 grab_notify_pending=false; 超时留 pending 下轮续跑(范围小+本函数 60s 超时, 重推概率低)。
// haversineKm/validLngLat 与 _shared/take_rules.js 同源(atan2 形式, 数学等价), order-timer 独立打包不自带 take_rules 故内联。
function validLngLat(lat, lng) {
  return typeof lat === 'number' && typeof lng === 'number'
    && lat >= -90 && lat <= 90 && lng >= -180 && lng <= 180
    && !(lat === 0 && lng === 0);
}
function haversineKm(lat1, lng1, lat2, lng2) {
  const R = 6371;
  const toRad = (d) => d * Math.PI / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a = Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}
// 2026-11-09 P2: 运行时 TZ=UTC，订阅消息时间按北京时间(+8)格式化
const CN_OFF = 8 * 3600 * 1000;
function fmtDate(ts) {
  const d = new Date(Number(ts) + CN_OFF);
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getUTCFullYear()}-${p(d.getUTCMonth() + 1)}-${p(d.getUTCDate())} ${p(d.getUTCHours())}:${p(d.getUTCMinutes())}`;
}
// ── 需求①增强 · 抢单提醒订阅消息(静默降级) ──
// 触发: 站内 system_notice 推送的同时, 对「已授权订阅」的耍伴额外发一条微信订阅消息。
// 降级原则: 云调用未开通 / 模板未配(tmpl_id 空) / 未授权(sub_msgs.demand_grab.authorized!==true) /
//   配额耗尽(errno 43101, 一次性订阅 quota) / 字段不足 → 一律 catch 吞掉, 绝不阻断 system_notice 与原流程。
// 字段映射通过 admin_config.sub_msg_templates.demand_grab.fields 配置化下发(缺省 thing1=内容, thing2=场景, time=开始时间),
// 关键字→值 的 key 由模板字段号决定(thing1/thing2/time几), 不硬编码。
async function sendDemandSub(d, subTmpl, openid, profile, httpsPusher) {
  const prev = profile && profile.sub_msgs && profile.sub_msgs.demand_grab;
  // 2026-11-02 P0热修(F1): 存量布尔可能已被旧版消费但无 sent_count → 放宽为"有额度就尝试", 43101 兜底
  if (!softCanSend(prev)) return;                            // 未授权/额度确已用完 → 仅站内
  const map = Object.assign(
    { thing1: 'subject', thing2: 'scene', time: 'start_time' },
    (subTmpl.fields && typeof subTmpl.fields === 'object') ? subTmpl.fields : {}
  );
  const subject = String((d.content_options && d.content_options[0]) || (d.title || '') || '新需求').slice(0, 20);
  const data = {};
  for (const kw of Object.keys(map)) {
    const s = map[kw];
    let v = '';
    if (s === 'subject') v = subject;
    else if (s === 'scene') v = String(d.scene || '').slice(0, 20);
    else if (s === 'start_time') v = (d.start_time && d.start_time > 0) ? fmtDate(d.start_time) : '';
    else if (typeof s === 'string') v = String(s).slice(0, 20);
    if (v) data[kw] = { value: String(v).slice(0, 20) };
  }
  if (!Object.keys(data).length) return;
  // 发送结果落库(成功/失败均记)→ demand.sub_msg_send_logs, 供读库确认订阅链路(自动化闭环验证 2026-10-10)
  const entry = { openid, at: Date.now(), status: 'ok', errCode: '', errMsg: '' };
  const sendArgs = {
    touser: openid,
    templateId: subTmpl.tmpl_id,
    page: subTmpl.page || 'pages-v2/demand-detail/demand-detail',
    data,
    miniprogramState: subTmpl.miniprogram_state || 'formal'
  };
  // 2026-11-02 方案A: 统一走 _shared/sub_msg.js sendOnce(唯一 send 入口);
  // 配置了 HTTPS 直连(push_https) 时作为 sender 传入, 否则默认云调用。
  const sender = httpsPusher ? (a) => httpsPusher.send(a) : null;
  const res = await sendOnce(cloud, sendArgs, sender);
  entry.channel = sender ? 'https' : 'cloud';
  if (res.sent) {
    try {
      await col('partner_profile').doc(profile._id).update({ data: {
        ['sub_msgs.demand_grab']: sentPatch(prev, Date.now()), updated_at: Date.now()
      } });
    } catch (e1) { log.w('partner_profile sub_msgs demand_grab sentPatch update fail:', e1 && e1.message); }
  } else {
    entry.status = 'fail';
    entry.errCode = res.errCode;
    entry.errMsg = res.errMsg;
    if (String(res.errCode) === '43101') {
      try {
        await col('partner_profile').doc(profile._id).update({ data: {
          ['sub_msgs.demand_grab']: exhaustedPatch(prev, Date.now()), updated_at: Date.now()
        } });
      } catch (e3) { log.w('partner_profile sub_msgs demand_grab exhaustedPatch update fail:', e3 && e3.message); }
    }
  }
  try {
    await col('demand').doc(d._id).update({ data: { sub_msg_send_logs: _.push([entry]), updated_at: Date.now() } });
  } catch (e2) { log.w('demand sub_msg_send_logs write fail:', e2 && e2.message); }
}
async function processDemandNotify(now, cfg) {
  const done = [];
  const fail = [];
  const minCredit = num(cfg.min_credit_take_order, 600);
  const takeCap = num(cfg.take_distance_max_km, 50);
  const pending = (await col('demand')
    .where({ grab_notify_pending: true, status: 'matching', is_deleted: false })
    .orderBy('created_at', 'asc').limit(BATCH).get()).data || [];
  // 批 6.1(评审修复): admin_config.sub_msg_https = { appid, secret } 配置后走 HTTPS 通道, 否则回退云调用。
  // pusher 在函数级创建一次, token 缓存跨 demand 共享(此前在每-demand 闭包内创建, 每条需求冗余换一次 token)
  const httpsCfg = (cfg.sub_msg_https && cfg.sub_msg_https.appid && cfg.sub_msg_https.secret) ? cfg.sub_msg_https : null;
  const httpsPusher = httpsCfg ? require('./push_https').createHttpsPusher(httpsCfg) : null;
  await Promise.allSettled(pending.map(async (d) => {
    const scene = d.scene || '';
    if (!scene) { await markDone(d, now); done.push(`${d.demand_no}:no_scene`); return; }
    // 可接耍伴候选: 同场景 + 审核通过 + 接单开 + 信用达标(同 buildRecommendPartners base)
    const base = { status: 'approved', is_deleted: _.neq(true), accept_switch: _.neq(false), accept_scenes: scene };
    let cands = [];
    try { cands = (await col('partner_profile').where(Object.assign({}, base, { credit_score: _.gte(minCredit) })).limit(50).get()).data || []; } catch (e) { cands = []; }
    if (!cands.length) { try { cands = (await col('partner_profile').where(base).limit(50).get()).data || []; } catch (e) { cands = []; } }
    // 范围内过滤: 求「耍伴 max_distance_km 与平台 take_distance_max_km 的较小值」为有效半径; 无坐标需求/耍伴无法确认范围, 不推
    const dLoc = d.location || {};
    const hasLoc = validLngLat(dLoc.latitude, dLoc.longitude);
    const targets = [];
    for (const p of cands) {
      const own = Number(p.max_distance_km);
      const eff = (Number.isFinite(own) && own > 0) ? Math.min(own, takeCap) : takeCap;
      const hl = p.home_location || {};
      if (!hasLoc || !validLngLat(hl.latitude, hl.longitude)) continue;
      if (haversineKm(dLoc.latitude, dLoc.longitude, hl.latitude, hl.longitude) > eff) continue;
      // 订阅授权/额度: 2026-11-02 方案A 统一按计数判定(存量布尔模型按 1 条兼容)
      const sub = softCanSend(p.sub_msgs && p.sub_msgs.demand_grab);
      targets.push({ openid: p.openid, sub, profile: p });
    }
    let pushed = 0;
    if (targets.length) {
      const subject = (d.content_options && d.content_options[0]) || '新需求';
      const results = await Promise.allSettled(targets.map((t) => col('system_notice').add({ data: {
        to_openid: t.openid, order_id: '', demand_id: d._id, type: 'demand_grab',
        title: '有新需求可接单',
        body: `${String(subject).slice(0, 30)} · 距你较近, 速来抢单`,
        action_key: 'jump_demand', action_payload: { demand_id: d._id },
        created_at: now, read: false
      }})));
      pushed = results.filter((r) => r.status === 'fulfilled').length;
      // P3-1(2026-11-03): allSettled 的 rejected 通知此前静默(只体现在 pushed 变小), 补日志便于事后定位
      const noticeFail = results.filter((r) => r.status === 'rejected');
      if (noticeFail.length) log.d(`demand_grab notice fail: ${noticeFail.length}/${results.length} ${(noticeFail[0].reason && (noticeFail[0].reason.message || String(noticeFail[0].reason))) || ''}`);
      // 订阅消息增强(不阻断): 仅当模板已配 + 耍伴已授权; 发送失败(配额/云调用未开/字段不足)仅告警(log.w)不阻断流程
      const subTmpl = (cfg.sub_msg_templates && cfg.sub_msg_templates.demand_grab) || null;
      const subTargets = (subTmpl && subTmpl.tmpl_id) ? targets.filter((t) => t.sub) : [];
      if (subTargets.length) {
        await Promise.allSettled(subTargets.map((t) => sendDemandSub(d, subTmpl, t.openid, t.profile, httpsPusher).catch((e) => {
          log.w(`sub_msg send fail ${t.openid}: errCode=${(e && e.errCode) || ''} ${(e && (e.errMsg || e.message)) || ''}`);
        })));
      }
    }
    await markDone(d, now);
    done.push(`${d.demand_no}:pushed=${pushed}`);
  }));
  return { done, fail, scanned: pending.length };

  async function markDone(d, t) {
    try {
      await col('demand').where({ _id: d._id, grab_notify_pending: true }).update({
        data: { grab_notify_pending: false, updated_at: t }
      });
    } catch (e) { fail.push(d.demand_no); }
  }
}

// ───────── S2 履约催办三段式(Wave2 止血⑥): 到点提醒耍伴 → T+1h 用户通知 → T+4h 引导申诉 ─────────
// 仅发站内 system_notice（订阅消息：order-timer 由定时触发器触发、无小程序上下文，云调用必报 -501001，
//   故自动链路降级站内；手动催办由小程序端触发 order-action，云调用有效，走订阅+站内双通道）。
// 幂等：每段先 CAS 写订单标记位(urge_t0_at/urge_t1_at/urge_t2_at，仅当字段不存在时写入)，抢到才发通知；
// 互斥：取消挂起(cancel_request.pending)/冻结(frozen)在 dueStages 纯规则内已跳过。
async function processUrgeReminder(now, cfg) {
  const s2s = await scanAll('order_main', () => ({ status: 'S2' }));
  const done = { t0: [], t1: [], t2: [] };
  await Promise.allSettled(s2s.map(async (o) => {
    const stages = dueStages(o, now, cfg);
    if (!stages.length) return;
    for (const s of stages) {
      const cond = { _id: o._id, status: 'S2' };
      cond[s.markField] = _.exists(false);   // 仅当该段标记位不存在时才抢（幂等防并发重复）
      const patch = { updated_at: now };
      patch[s.markField] = now;
      const upd = await col('order_main').where(cond).update({ data: patch });
      if (!upd.stats || upd.stats.updated !== 1) continue; // 已被抢先标记，跳过本段
      const receiver = s.to === 'partner' ? o.partner_openid : o.user_openid;
      if (receiver) {
        await col('system_notice').add({ data: {
          to_openid: receiver, order_id: o._id, type: 'urge_' + s.stage,
          title: s.title, body: s.body,
          action_key: 'jump_order', action_payload: { order_id: o._id },
          created_at: now, read: false
        }}).catch((e) => log.d(`urge notice fail: ${(e && e.message) || e}`));
      }
      done[s.stage].push(o.order_no);
      log.d(`urge ${s.stage} -> ${s.to}: ${o.order_no}`);
    }
  }));
  return { t0: done.t0.length, t1: done.t1.length, t2: done.t2.length, nos: done.t0.concat(done.t1, done.t2) };
}

// 批4.1: dev 环境到期自动回写 prod(防 mock 身份门控被遗忘长期开放)
// 仅当 env=dev 且未开 dev_bypass 且 dev_until 已过期时触发; 回写后写一条 P1 告警事件供巡检捕获。
async function revertExpiredDev(now, cfg) {
  if (!cfg || cfg.env !== 'dev') return { reverted: false, reason: 'not_dev' };
  if (cfg.dev_bypass === true) return { reverted: false, reason: 'bypass' };
  const du = Number(cfg.dev_until) || 0;
  if (du > 0 && now < du) return { reverted: false, reason: 'still_valid', dev_until: du };
  try {
    await col('admin_config').doc('global').update({ data: { env: 'prod', dev_until: 0, updated_at: now } });
  } catch (e) { return { reverted: false, reason: 'update_fail', err: e.message }; }
  try {
    await col('platform_event').add({ data: {
      level: 'P1', type: 'dev_env_expired', openid: 'system',
      payload: { dev_until: du, reverted_at: now },
      created_at: now, updated_at: now, is_deleted: false
    }});
  } catch (e) { log.d(`dev_env_expired event write fail: ${e.message}`); }
  return { reverted: true, reason: 'expired', dev_until: du };
}

// 批4.2: 清理过期/已删除的 admin_web_sessions(12h 会话), 防集合无限膨胀。每轮扫删 expires_at 已过或 is_deleted 的记录。
async function pruneSessions(now) {
  try {
    const r = await col('admin_web_sessions').where(_.or([
      { expires_at: _.lt(now) }, { is_deleted: true }
    ])).limit(200).get();
    const rows = (r && r.data) || [];
    if (!rows.length) return { pruned: 0 };
    await Promise.allSettled(rows.map((s) => col('admin_web_sessions').doc(s._id).remove()));
    return { pruned: rows.length };
  } catch (e) { return { pruned: 0, err: e.message }; }
}

exports.main = async (event, context) => {
  const { resolveOpenid, warmEnv } = require('./openid');
  await warmEnv(cloud); // 环境门控日志预热

  // ── 鉴权: 仅定时触发器或管理员可调 ──
  const wxCtx = cloud.getWXContext();
  const openid = await resolveOpenid(cloud, event);
  // 定时器识别(2026-10-07 修复): 本环境实际生效的是「腾讯云 SCF 标准定时触发器」, 其触发器信息在
  //   event({Type:'Timer',TriggerName:'orderTimer',Time,Message}) 里, context 无 TRIGGER_NAME,
  //   旧判定 isTimer=context.TRIGGER_NAME 恒为 false → 每轮被 ot_forbidden 拦截, 心跳/巡检从未运行(探针实证)。
  // 安全约束: SCF 分支要求「本次调用无用户 OPENID」——小程序端 callFunction 必带 OPENID,
  //   客户端即使伪造 event 也会因带 OPENID 而落回原鉴权逻辑, 无法绕过; 且 TriggerName 须与配置名一致。
  const SCF_TIMER_NAME = 'orderTimer';
  const isTimer = (!!(context && context.TRIGGER_NAME))
    || (!openid && !!(event && event.Type === 'Timer') && String(event.TriggerName || '') === SCF_TIMER_NAME);
  const cfg = await getConfig();
  const adminOpenids = cfg.admin_openids || [];
  const isAdmin = !!openid && adminOpenids.indexOf(openid) >= 0;

  if (!isTimer && !isAdmin) {
    return { ok: false, code: 'ot_forbidden', msg: '无权限, 仅定时器或管理员可调用' };
  }

  // ── 0. dev 环境到期自动回写 prod(批4.1, 每轮先做, 避免后续步骤在过期 dev 下运行) ──
  let devRevert = null;
  try { devRevert = await revertExpiredDev(Date.now(), cfg); }
  catch (e) { log.d(`revertExpiredDev fail: ${e.message}`); }
  if (devRevert && devRevert.reverted) cfg.env = 'prod'; // 本轮后续步骤按 prod 口径

  // ── 0b. admin_web_sessions 过期清理(批4.2) ──
  let sessionsPruned = null;
  try { sessionsPruned = await pruneSessions(Date.now()); }
  catch (e) { log.d(`pruneSessions fail: ${e.message}`); }

  // 管理员手动触发时可传 action=run 表明意图(默认也放行, 但拒绝其他 action)
  if (event.action && event.action !== 'run') {
    return { ok: false, code: 'ot_unknown_action', msg: '未知动作, 定时器或传 action=run' };
  }

  // 阈值一律只读 admin_config, 拒绝 event 覆盖(防恶意篡改超时窗口)
  const now = Date.now();
  // 2026-12-20 配额治理第三步②(用户批准): 快慢层分频 —— 慢层段(业务窗口 ≥1h: S3.5 24h/S5 48h/S8 15d/S4 7d/
  //   争议 30d/停用恢复/S2 催办 T+1h/爽约提醒与举证/激励补偿/audit 清理)每 2 轮跑一次(20 分钟粒度);
  //   快层段(窗口 ≤30 分钟: S1/S0/S2_6/S3_6/改期/加时/取消窗口/里程碑确认/抢单通知)与心跳每轮必跑。
  //   回退: 各调用点删「isSlowTurn &&」即恢复每轮全扫; 段函数本体零改动, 幂等靠既有 CAS/标记位。
  //   测试钩子: event._force_slow_turn 显式传入时覆盖奇偶判定(仅管理员/测试通道可达, 非资金/状态参数),
  //   入口测试统一注入 true = 保持改造前「每轮全扫」语义, 段逻辑测试意图不变。
  // 2026-12-20 慢层开关后台化(timer_slow_layer_enabled, 后台「调用与轮询」组可调): 缺键/1=分频开启(现状),
  // 0=恢复每轮全扫(改造前语义, 11 处慢层段全部参与); 下一轮定时器生效(每轮现读 admin_config)。
  // _force_slow_turn 测试钩子优先级不变(入口测试注入 true 不受开关影响)。
  const slowLayerOn = (cfg.timer_slow_layer_enabled === undefined) ? 1 : Number(cfg.timer_slow_layer_enabled);
  const isSlowTurn = (event && event._force_slow_turn !== undefined)
    ? !!event._force_slow_turn
    : (slowLayerOn === 1 ? Math.floor(now / 600000) % 2 === 0 : true);
  _backlog.length = 0; // 每次运行重置积压记录(模块级变量, 防热实例跨次累积)

  // 2026-11-15 D批: deadline 安全退出 —— 剩余时间 <5s 跳过后续扫描段, 防函数超时被杀截断写操作;
  // 心跳(error_scan)与游标(P3-28)不设闸, 每轮必跑(观测链不中断)
  const t0 = now;
  // 2026-11-15 评审修复(F-1): deadline 闸住时留痕——每轮首次跳段 log.w + out.skipped 记标记,
  // 防「哪轮哪些扫描段被闸掉」对调用方与排障不可见(评审代理A高置信, 2/2 确认; 原两分支表达式逐字未动)
  let deadlineLogged = false;
  const hasTime = () => {
    // 2026-12-06 修复: 部分 SCF 调用路径 context.getRemainingTimeInMillis 内部抛
    //   "client.ms_elapsed is not a function", 致 order-timer 每轮崩溃(心跳停更 21 天);
    //   异常时回退本地计时, 阈值与留痕语义不变
    let ok = false;
    try {
      ok = (context && typeof context.getRemainingTimeInMillis === 'function')
        ? context.getRemainingTimeInMillis() >= 5000
        : (Date.now() - t0) < 55000;
    } catch (e) {
      ok = (Date.now() - t0) < 55000;
    }
    if (!ok && !deadlineLogged) {
      deadlineLogged = true;
      log.w('deadline: time budget exhausted, skip remaining scan sections');
      out.skipped.push('deadline');
    }
    return ok;
  };

  // ── 注错演练(D7, 仅管理员): 写入一条 P1 演练事件 → 本次巡检立即捕获并推送, 验证巡检链路 ──
  if (event.drill && isAdmin) {
    try {
      await col('platform_event').add({ data: {
        level: 'P1', type: 'error_scan_drill', openid: openid || 'unknown',
        payload: { drill: true, at: now },
        created_at: now, updated_at: now, is_deleted: false
      }});
      log.d('error_scan drill event injected');
    } catch (e) { log.d(`drill inject fail: ${e.message}`); }
  }
  const s1Min = num(cfg.s1_timeout_min, 15);
  const interruptH = num(cfg.interrupt_timeout_h, 24);
  const evalH = num(cfg.eval_window_h, 48);
  const defaultStar = num(cfg.default_star, 4);
  const msConfirmMin = num(cfg.milestone_confirm_min, 15); // 里程碑提交后自动确认时限(分钟)
  const afterSaleDays = num(cfg.after_sale_days, 15);       // Wave2 止血: S8 售后窗口(天) → 届满归档 S10
  const partialJudgeDays = num(cfg.partial_judge_days, 7);  // Wave2 止血: S4 裁定期(天) → 届满转平台介入
  const disputeEscDays = num(cfg.dispute_escalate_d, 30);   // 争议单超期升级天数(留存负债闭环 2026-10-13)
  // 改期确认时限: 统一读 admin_config（2026-11-05 N-3: 默认值与解析统一由 _shared/config_defaults.js 副本提供）
  // 不再读独立键 modify_confirm_h(admin-action 白名单已移除, 存量历史无 expire_at 的订单仍走此兜底)
  // 2026-11-10: 改期对方确认窗口改「分钟制」（默认 10 分钟）；存量无 expire_at 的历史单仍走此兜底
  const modifyConfirmMin = resolveModify(cfg).confirmMinutes;
  // 加时确认窗口(2026-10-12 立键; 2026-10-13 改分钟制, 默认 20 分钟): 独立键 extend_confirm_min, 0 → 回退改期确认窗口(分钟, 同口径)
  const extendConfirmMin = num(cfg.extend_confirm_min, 20) > 0 ? num(cfg.extend_confirm_min, 20) : modifyConfirmMin;
  // 履约双确认超时(阶段G, 2026-10-15): 规范《线下陪伴履约流程规范》§C8 —— S2.6 开始履约申请 15min 未响应 / S3.6 完毕确认 30min 未响应 → 转 S10.5 争议
  const startApplyMin = num(cfg.start_apply_timeout_min, 15);
  const finishConfirmMin = num(cfg.finish_confirm_timeout_min, 30);
  // 批2(2026-11-01): 到点未履约提醒延迟(分钟), 默认 30; 与申诉窗口 no_show_report_window_h 无关
  const noShowGraceMin = num(cfg.no_show_grace_min, 30);
  // G3(2026-10-20) 超时前提醒: S2_6/S3_6 窗口内各 2 档(缺省 5/10 与 10/20, 后台可配)
  const remindMin = remindCfg(cfg);

  const out = { s1_cancel: [], change_auto_reject: [], s2_change_auto_reject: [], s0_close: [], interrupt_partial: [], modify_auto_reject: [], extend_auto_reject: [], account_restored: [], milestone_auto_confirm: [], auto_eval: [], s8_archive: [], s4_escalate: [], dispute_escalate: [], start_apply_timeout: [], finish_confirm_timeout: [], start_apply_remind: [], finish_confirm_remind: [], no_show_overdue: [], no_show_guide: [], select_stale: [], cancel_timeout: [], skipped: [] };
  log.d(`order-timer run: s1=${s1Min}min interrupt=${interruptH}h eval=${evalH}h star=${defaultStar} mode=${isTimer ? 'timer' : 'admin'}`);

  // 物理拆分(2026-10-13): 扫描段落经 sectionCtx 注入共享符号后执行(顺序与拆分前逐段一致)
  const sectionCtx = {
    event, now, cfg, out, _backlog, adminOpenids, isAdmin, isTimer,
    s1Min, interruptH, evalH, defaultStar, msConfirmMin, afterSaleDays, partialJudgeDays,
    disputeEscDays, modifyConfirmMin, extendConfirmMin, startApplyMin, finishConfirmMin, noShowGraceMin,
    cloud, db, _, col, log, BATCH, SCAN_PAGE, SCAN_MAX, DEFAULT_SCAN_EXEMPT, SCAN_REPUSH_MS,
    PRUNE_DAYS, PRUNE_CAP,
    trackBacklog, scanAll, getConfig, num, logStatus, casStatus, scanExemptList, isScanExemptEvent,
    errorScan, auditPrune, validLngLat, haversineKm, fmtDate, sendDemandSub, processDemandNotify,
    processUrgeReminder, revertExpiredDev, pruneSessions, starCreditDelta, casTransition, dueStages,
    dueRemindStages
  };

  // ───────── 1. S1 待确认超时(created_at 起 15 分钟未完成四确认) → S6 + 释放需求 ─────────
  if (hasTime()) await SECTIONS.processS1Timeout(sectionCtx);

  // ───────── 1.5 S1 四确认变更协商超时(2026-11-04): 对方逾时未反馈 → 自动拒绝(值不变/8位保留) ─────────
  if (hasTime()) await SECTIONS.processChangeTimeout(sectionCtx);

  // ───────── 1.6 S2 已支付待履约「地点/内容」变更超时(2026-11-05) → 自动拒绝(值不变/状态保持 S2) ─────────
  if (hasTime()) await SECTIONS.processS2ChangeTimeout(sectionCtx);

  // ───────── 2. S0 待支付超时(pay_expire_at 已过) → S6 + 释放需求(与 S1 对称, 修 D12) ─────────
  if (hasTime()) await SECTIONS.processS0Timeout(sectionCtx);

  // ───────── 2.5 选单模式确认后超时未建单(2026-11-15 选单立项) → 释放回可重新选择 + 通知双方 ─────────
  if (hasTime()) await SECTIONS.processSelectStale(sectionCtx);

  // ───────── 3. S3.5 中断超 24 小时 → S4(部分完成) ─────────
  if (isSlowTurn && hasTime()) await SECTIONS.processInterruptPartial(sectionCtx);

  // ───────── 3.6 S2.5 改期确认超时(默认2小时) → 自动拒绝, 回原状态, 不改服务时间 ─────────
  if (hasTime()) await SECTIONS.processModifyTimeout(sectionCtx);

  // ───────── 3.7 S3 加时申请 expire_at 到期 → 自动拒绝(不加时, 服务时长不变) ─────────
  if (hasTime()) await SECTIONS.processExtendTimeout(sectionCtx);

  // ───────── 3.9a S2.6 超时前提醒(G3, 2026-10-20): 须排在超时段之前(同轮内先提醒后超时) ─────────
  if (hasTime()) await SECTIONS.processStartApplyRemind(sectionCtx);

  // ───────── 3.9 S2.6 开始履约申请超时(15min) → S10.5 争议(阶段G, no.26) ─────────
  if (hasTime()) await SECTIONS.processStartApplyTimeout(sectionCtx);

  // ───────── 3.10a S3.6 超时前提醒(G3, 2026-10-20): 须排在超时段之前 ─────────
  if (hasTime()) await SECTIONS.processFinishConfirmRemind(sectionCtx);

  // ───────── 3.10 S3.6 履约完毕确认超时(30min) → S10.5 争议(阶段G, no.30) ─────────
  if (hasTime()) await SECTIONS.processFinishConfirmTimeout(sectionCtx);

  // ───────── 3.11 取消确认窗口超时(2026-11-24 W3, 方案 §3.1; D6 不自动同意) → S10.5 裁决(no.34) ─────────
  if (hasTime()) await SECTIONS.processCancelWindowTimeout(sectionCtx);

  // ───────── 3.8 账号停用到期恢复(2026-10-12 批1.2) ─────────
  if (isSlowTurn && hasTime()) await SECTIONS.processSuspendRestore(sectionCtx);

  // ───────── 3.5 里程碑自动确认:S3 状态提交超 15 分钟未确认 → 全部确认 ─────────
  if (hasTime()) await SECTIONS.processMilestoneConfirm(sectionCtx);

  // ───────── 4. S5 完成超 48 小时未评价 → 系统默认 4 星 → S9 ─────────
  if (isSlowTurn && hasTime()) await SECTIONS.processAutoEval(sectionCtx);

  // ───────── 4.5 S8 售后窗口届满 → S10 归档(Wave2 止血④): 给 S10 唯一合法生产方 ─────────
  if (isSlowTurn && hasTime()) await SECTIONS.processS8Archive(sectionCtx);

  // ───────── 4.6 S4 部分完成裁定期届满 → 平台介入工单(Wave2 止血③): 防双方僵持永久滞留 ─────────
  if (isSlowTurn && hasTime()) await SECTIONS.processS4Escalate(sectionCtx);

  // ───────── 4.7 S2 履约催办三段式(Wave2 止血⑥) ─────────
  let urgeRemind = null;
  if (isSlowTurn && hasTime()) {
    try { urgeRemind = await processUrgeReminder(now, cfg); }
    catch (e) { log.d(`urge remind fail: ${e.message}`); }
  }

  // ───────── 4.8 争议单超期升级(2026-10-13 留存负债闭环): 争议发起超 dispute_escalate_d 天未裁决 → P1 平台事件 ─────────
  if (isSlowTurn && hasTime()) await SECTIONS.processDisputeEscalate(sectionCtx);

  // ───────── 4.9 爽约申诉举证逾期(ISS-011, 2026-10-31): 标记逾期 + 升级管理员(不自动裁定) ─────────
  if (isSlowTurn && hasTime()) await SECTIONS.processNoShowDefenseOverdue(sectionCtx);

  // ───────── 4.10 到点未履约提醒(批2, 2026-11-01): S2 过约定开始 grace 分钟 → 双方各 1 条"可提交爽约申诉"(不判定) ─────────
  if (isSlowTurn && hasTime()) await SECTIONS.processNoShowGuide(sectionCtx);

  // ───────── 5. error_scan 巡检(D7) ─────────
  let errorScanResult = null;
  try { errorScanResult = await errorScan(now, cfg, adminOpenids); }
  catch (e) { log.d(`error_scan fail: ${e.message}`); }

  // ───────── 5.1 评价激励补偿重试(C-P2-5 层2): 扫描 audit_log fail 记录, 幂等补发评价激励 ─────────
  let rewardCompensateResult = null;
  try { if (isSlowTurn && hasTime()) rewardCompensateResult = await rewardCompensate(now, cfg); }
  catch (e) { log.d(`reward_compensate fail: ${e.message}`); }

  // ───────── 6. audit_log 留存清理(P2, 每日 UTC 19 点, 默认 dry-run) ─────────
  let auditPruneResult = null;
  try { if (isSlowTurn) auditPruneResult = await auditPrune(now, cfg); }
  catch (e) { log.d(`audit_prune fail: ${e.message}`); }

  // ───────── 7. 需求①站内抢单通知(demand.grab_notify_pending → 范围内耍伴 system_notice) ─────────
  let demandNotify = null;
  try { demandNotify = await processDemandNotify(now, cfg); }
  catch (e) { log.d(`demand notify fail: ${e.message}`); }

  return {
    ok: true,
    data: {
      ran_at: now,
      backlog: _backlog,
      dev_revert: devRevert,
      sessions_pruned: sessionsPruned,
      error_scan: errorScanResult,
      reward_compensate: rewardCompensateResult,
      audit_prune: auditPruneResult,
      demand_notify: demandNotify,
      urge_remind: urgeRemind,
      thresholds: { s1_timeout_min: s1Min, interrupt_timeout_h: interruptH, eval_window_h: evalH, default_star: defaultStar, milestone_confirm_min: msConfirmMin, modify_confirm_min: modifyConfirmMin, extend_confirm_min: extendConfirmMin, after_sale_days: afterSaleDays, partial_judge_days: partialJudgeDays, dispute_escalate_d: disputeEscDays, start_apply_timeout_min: startApplyMin, finish_confirm_timeout_min: finishConfirmMin, start_apply_remind1_min: remindMin.startApplyRemind1Min, start_apply_remind2_min: remindMin.startApplyRemind2Min, finish_confirm_remind1_min: remindMin.finishConfirmRemind1Min, finish_confirm_remind2_min: remindMin.finishConfirmRemind2Min, no_show_grace_min: noShowGraceMin },
      s1_cancel: out.s1_cancel,
      change_auto_reject: out.change_auto_reject,
      s2_change_auto_reject: out.s2_change_auto_reject,
      s0_close: out.s0_close,
      interrupt_partial: out.interrupt_partial,
      modify_auto_reject: out.modify_auto_reject,
      extend_auto_reject: out.extend_auto_reject,
      account_restored: out.account_restored,
      milestone_auto_confirm: out.milestone_auto_confirm,
      auto_eval: out.auto_eval,
      s8_archive: out.s8_archive,
      s4_escalate: out.s4_escalate,
      dispute_escalate: out.dispute_escalate,
      start_apply_timeout: out.start_apply_timeout,
      finish_confirm_timeout: out.finish_confirm_timeout,
      start_apply_remind: out.start_apply_remind,
      finish_confirm_remind: out.finish_confirm_remind,
      no_show_overdue: out.no_show_overdue,
      no_show_guide: out.no_show_guide,
      cancel_timeout: out.cancel_timeout,
      skipped: out.skipped,
      counts: {
        s1_cancel: out.s1_cancel.length,
        change_auto_reject: out.change_auto_reject.length,
        s0_close: out.s0_close.length,
        interrupt_partial: out.interrupt_partial.length,
        modify_auto_reject: out.modify_auto_reject.length,
        extend_auto_reject: out.extend_auto_reject.length,
        account_restored: out.account_restored.length,
        milestone_auto_confirm: out.milestone_auto_confirm.length,
        auto_eval: out.auto_eval.length,
        s8_archive: out.s8_archive.length,
        s4_escalate: out.s4_escalate.length,
        dispute_escalate: out.dispute_escalate.length,
        start_apply_timeout: out.start_apply_timeout.length,
        finish_confirm_timeout: out.finish_confirm_timeout.length,
        start_apply_remind: out.start_apply_remind.length,
        finish_confirm_remind: out.finish_confirm_remind.length,
        no_show_overdue: out.no_show_overdue.length,
        no_show_guide: out.no_show_guide.length,
        cancel_timeout: out.cancel_timeout.length
      }
    }
  };
};
