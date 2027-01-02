// region_ops_rules.js — 区域联营 TP-7 看板/导出/工单纯规则(规范源/单一实现, 零 DB 依赖)
// 依据: docs/specs/region-joint-operation-p0-detailed-design-v1.0.md §2.1(export_task/region_data_policy)/§5.2(数据策略与导出/看板/工单 action);
//       docs/specs/region-joint-operation-enhancement-spec.md §5.1/§11(区域看板)/§12.2(导出与工单/工单路由与 SLA);
//       docs/specs/region-joint-operation-final-execution-plan-v1.0.md TP-7 行;
//       docs/specs/region-joint-operation-g0-default-params-draft-v1.0.md §五(导出默认开关/审批链/保留期)、§SLA(首响2h/受理24h/升级48h/结单72h 占位可配).
// 铁律:
//   ①导出默认关(export_allowed=false, G0-3 签署前不开放区域导出; 区域角色须平台审批链通过才可下载):
//     task 创建即 pending_approval → 审批链逐级(默认 P_OPS→P_FINANCE, 超管可任级) → approved/running → 轮询完成 success 签发短期下载令牌;
//     未批不可下载(EXPORT_NOT_APPROVED); 过期链接 EXPORT_TASK_EXPIRED; 任务可取消(EXPORT_TASK_NOT_CANCELLABLE 终态拒绝).
//   ②红线七类字段恒禁止导出/写入白名单(EXPORT_FORBIDDEN_FIELD); 所有导出字段必须在类型白名单内; 导出带水印(EXPORT_WATERMARK)+保留期+签名链接.
//   ③频控(每账号每小时/每日次数+并发上限)超限 EXPORT_PENDING_LIMIT; 审批防自批/防同人多级连批(EXPORT_SELF_APPROVAL).
//   ④数据策略版本化(version 单调 + 快照; 回滚=追加新版本), 变更须原因+审计; 非法枚举 fail-closed 回默认安全档.
//   ⑤看板聚合指标纯计算(需求/订单/成单率/完成率/GMV/取消退款/投诉率/台账分账/供给饱和度/SLA), 比率统一 bp 整数.
//   ⑥工单区域路由: R_CS→R_ADMIN→P_OPS 单向升级(不可降级); SLA 默认 2h/24h/48h/72h 可配置(版本化+审计); 超时判定 on_track/overdue/met/breached;
//     输出层 openid 脱敏; 未路由工单区域角色不可见.
// ⚠️ 微信云开发按单函数目录打包, 不支持跨目录 require('../_shared/')。
// 本文件为「规范源」, 修改后需运行 sync-region_ops_rules.ps1 同步复制到:
//   cloudfunctions/admin-action/region_ops_rules.js
// 同步纪律: scripts/check-shared-sync.js SYNC_MAP['region_ops_rules.js'](漏同步即门禁拦截)。
// 单测: 同目录 region_ops_rules.test.js (node:test)

// ───────── 常量 ─────────
const DAY_MS = 86400000;
const HOUR_MS = 3600000;
const EXPORT_TYPES = ['statement', 'dashboard', 'ledger', 'qualification'];
const EXPORT_TASK_STATUSES = ['pending', 'running', 'success', 'failed', 'expired', 'cancelled'];
const EXPORT_APPROVE_STATUSES = ['pending', 'approved', 'rejected'];
const EXPORT_APPROVAL_ROLES = ['P_OPS', 'P_FINANCE', 'P_SUPER'];
const DEFAULT_APPROVAL_CHAIN = ['P_OPS', 'P_FINANCE'];
const DEFAULT_EXPORT_LIMITS = { max_concurrent: 2, max_per_hour: 3, max_per_day: 5 };
const DEFAULT_RETENTION_DAYS = 7;
const EXPORT_WATERMARK = '区域联营演练导出 · 内部验证 · 禁止外传';
const ORDER_COMPLETED = ['S5', 'S8', 'S9', 'S10'];
const ORDER_CANCELLED = ['S6', 'S7'];
const DEMAND_ACTIVE_EXCLUDE = ['taken', 'closed', 'expired', 'cancelled', 'offline'];
const TICKET_LEVELS = ['R_CS', 'R_ADMIN', 'P_OPS'];
const TICKET_OPS = ['route', 'assign', 'accept', 'respond', 'escalate', 'resolve'];
const DEFAULT_SLA_CONFIG = {
  first_response_h: 2, accept_h: 24, escalate_h: 48, close_h: 72,
  overdue_remind: true, penalty_score: 5
};
const POLICY_ENUMS = {
  order_detail_level: ['full', 'summary', 'masked'],
  user_info_level: ['masked_only', 'no_contact', 'deny'],
  complaint_visibility: ['own_region_masked', 'deny', 'read']
};
// 导出字段白名单(按类型; 不含任何用户 PII/原始证件/凭据/附件)
const EXPORT_FIELD_ALLOWLIST = {
  dashboard: ['metric', 'value', 'unit', 'region_id', 'org_id', 'window_start', 'window_end'],
  ledger: ['ledger_id', 'order_id', 'order_no', 'region_id', 'city_code', 'org_id', 'biz_type', 'direction',
    'amount_fen', 'currency', 'status', 'ref_type', 'ref_id', 'target_biz_type', 'occurred_at', 'created_at', 'rule_version'],
  statement: ['statement_id', 'statement_no', 'statement_type', 'region_id', 'org_id', 'period_start', 'period_end',
    'status', 'platform_fee_fen', 'partner_share_fen', 'refund_reverse_fen', 'penalty_fen', 'adjustment_fen',
    'payable_fen', 'simulate_flag', 'created_at', 'updated_at'],
  qualification: ['qual_id', 'org_id', 'region_id', 'type', 'issuing_authority', 'valid_from', 'valid_to',
    'status', 'reviewed_at', 'cert_no_mask']
};
// 红线七类字段(导出/白名单恒拒; _mask 脱敏后缀不属原文, 由白名单显式放行 cert_no_mask)
const REDLINE_FIELD_RULES = [
  /(^|_)(id_?card|idcard|identity|id_?number)($|_)/i,
  /(^|_)(cert(_?no|_?number|_?img|_?photo|_?pic|_?url|_?file)?)($|_)/i,
  /(^|_)(phone|mobile|tel|contact_?phone)($|_)/i,
  /(^|_)(voucher|pay_?(voucher|proof|credential|receipt|img|pic|photo|url|file|screenshot))($|_)/i,
  /(^|_)(health|medical|biometric|face_?(img|photo|data|print)|genome|dna|blood_type)($|_)/i,
  /(^|_)(attachment|raw_?file|file_?raw)($|_)/i
];

// ───────── 基础工具 ─────────
function str(v) { return typeof v === 'string' ? v.trim() : ''; }
function isInt(n) { return typeof n === 'number' && Number.isInteger(n); }
function arr(v) { return Array.isArray(v) ? v : []; }
function parseBool(v, def) {
  if (v === undefined || v === null) return def;
  if (v === true || v === false) return v;
  return undefined;
}
function rateBp(num, den) {
  const n = Number(num) || 0;
  const d = Number(den) || 0;
  return d > 0 ? Math.round(n * 10000 / d) : 0;
}

// ───────── 看板(§11, 聚合指标纯计算) ─────────
function validateDashboardFilters(input, now) {
  const inp = input || {};
  const t = Number(now) || 0;
  const bad = (msg) => ({ ok: false, code: 'DASHBOARD_BAD_FILTER', msg });
  const regionId = inp.region_id == null ? '' : String(inp.region_id).trim();
  const orgId = inp.org_id == null ? '' : String(inp.org_id).trim();
  const city = inp.city_code == null ? '' : String(inp.city_code).trim();
  if (regionId.length > 64 || orgId.length > 64 || city.length > 64) return bad('region_id/org_id/city_code 超长(≤64)');
  let startAt = inp.start_at === undefined || inp.start_at === null || inp.start_at === '' ? t - 30 * DAY_MS : inp.start_at;
  let endAt = inp.end_at === undefined || inp.end_at === null || inp.end_at === '' ? t : inp.end_at;
  if (!isInt(startAt) || !isInt(endAt) || startAt < 0 || endAt < 0) return bad('start_at/end_at 须为毫秒时间戳');
  if (endAt < startAt) return bad('end_at 不得早于 start_at');
  if (endAt - startAt > 366 * DAY_MS) return bad('同步看板窗口 ≤366 天, 更大范围请走异步导出(dashboard_export_async)');
  return { ok: true, filters: { region_id: regionId, org_id: orgId, city_code: city, start_at: startAt, end_at: endAt } };
}
function computeDashboardMetrics(input) {
  const inp = input || {};
  const demands = arr(inp.demands);
  const orders = arr(inp.orders);
  const complaints = arr(inp.complaints);
  const bindings = arr(inp.bindings);
  const ledger = arr(inp.ledger);
  const now = Number(inp.now) || 0;
  const orderTotal = orders.length;
  let orderCompleted = 0;
  let orderCancelled = 0;
  let gmv = 0;
  let refund = 0;
  for (const o of orders) {
    if (!o || typeof o !== 'object') continue;
    const st = String(o.status || '');
    if (ORDER_COMPLETED.indexOf(st) >= 0) orderCompleted++;
    if (ORDER_CANCELLED.indexOf(st) >= 0) orderCancelled++;
    if (ORDER_CANCELLED.indexOf(st) < 0) gmv += Number(o.total_fen != null ? o.total_fen : (o.pay_amount_fen || 0)) || 0;
    const fund = (o.fund && typeof o.fund === 'object') ? o.fund : {};
    refund += Number(fund.refunded_fen != null ? fund.refunded_fen : (o.refund_fen != null ? o.refund_fen : 0)) || 0;
  }
  let demandActive = 0;
  for (const d of demands) {
    if (!d || typeof d !== 'object') continue;
    const st = String(d.status || '');
    if (DEMAND_ACTIVE_EXCLUDE.indexOf(st) < 0) demandActive++;
  }
  const lg = { rows: 0, platform_fee_fen: 0, partner_share_fen: 0, subsidy_fen: 0, penalty_fen: 0, refund_reverse_fen: 0, adjustment_fen: 0 };
  for (const r of ledger) {
    if (!r || typeof r !== 'object' || r.is_deleted === true) continue;
    lg.rows++;
    const amt = Math.abs(Number(r.amount_fen) || 0);
    const bt = String(r.biz_type || '');
    if (bt === 'platform_fee') lg.platform_fee_fen += amt;
    else if (bt === 'partner_share') lg.partner_share_fen += amt;
    else if (bt === 'subsidy') lg.subsidy_fen += amt;
    else if (bt === 'penalty') lg.penalty_fen += amt;
    else if (bt === 'refund_reverse') lg.refund_reverse_fen += amt;
    else if (bt === 'adjustment') lg.adjustment_fen += amt;
  }
  let capTotal = 0;
  let usedTotal = 0;
  let activeBindings = 0;
  for (const b of bindings) {
    if (!b || typeof b !== 'object' || b.is_deleted === true) continue;
    if (b.status === 'active') activeBindings++;
    capTotal += Number(b.capacity_quota) || 0;
    usedTotal += Number(b.quota_used) || 0;
  }
  let ticketResolved = 0;
  let ticketOverdue = 0;
  for (const c of complaints) {
    if (!c || typeof c !== 'object' || c.is_deleted === true) continue;
    const ts = String(c.ticket_status || '');
    if (ts === 'resolved' || ts === 'closed' || c.status === 'resolved') ticketResolved++;
    const st = ticketSlaState(c, now);
    if (st.overdue) ticketOverdue++;
  }
  return {
    demand_total: demands.length, demand_active: demandActive,
    order_total: orderTotal, order_completed: orderCompleted,
    order_completed_rate_bp: rateBp(orderCompleted, orderTotal),
    order_cancelled: orderCancelled, deal_rate_bp: rateBp(orderTotal, demands.length),
    gmv_fen: gmv, refund_fen: refund,
    complaint_total: complaints.length, complaint_rate_bp: rateBp(complaints.length, orderTotal),
    ledger: lg,
    supply: {
      active_bindings: activeBindings, capacity_quota: capTotal, quota_used: usedTotal,
      saturation_bp: rateBp(usedTotal, capTotal)
    },
    ticket: {
      total: complaints.length, resolved: ticketResolved, overdue: ticketOverdue,
      on_time_rate_bp: rateBp(Math.max(0, complaints.length - ticketOverdue), complaints.length)
    },
    generated_at: now
  };
}
// 扁平化指标行(供 dashboard 异步导出 result rows: metric/value/unit)
function dashboardMetricRows(metrics, ctxMeta) {
  const m = metrics || {};
  const meta = ctxMeta || {};
  const out = [];
  const push = (metric, value, unit) => {
    out.push({ metric, value, unit, region_id: meta.region_id || '', org_id: meta.org_id || '', window_start: meta.window_start || 0, window_end: meta.window_end || 0 });
  };
  push('demand_total', m.demand_total || 0, 'count');
  push('demand_active', m.demand_active || 0, 'count');
  push('order_total', m.order_total || 0, 'count');
  push('order_completed', m.order_completed || 0, 'count');
  push('order_completed_rate_bp', m.order_completed_rate_bp || 0, 'bp');
  push('order_cancelled', m.order_cancelled || 0, 'count');
  push('deal_rate_bp', m.deal_rate_bp || 0, 'bp');
  push('gmv_fen', m.gmv_fen || 0, 'fen');
  push('refund_fen', m.refund_fen || 0, 'fen');
  push('complaint_total', m.complaint_total || 0, 'count');
  push('complaint_rate_bp', m.complaint_rate_bp || 0, 'bp');
  const lg = m.ledger || {};
  push('ledger_rows', lg.rows || 0, 'count');
  push('ledger_platform_fee_fen', lg.platform_fee_fen || 0, 'fen');
  push('ledger_partner_share_fen', lg.partner_share_fen || 0, 'fen');
  push('ledger_subsidy_fen', lg.subsidy_fen || 0, 'fen');
  push('ledger_penalty_fen', lg.penalty_fen || 0, 'fen');
  push('ledger_refund_reverse_fen', lg.refund_reverse_fen || 0, 'fen');
  push('ledger_adjustment_fen', lg.adjustment_fen || 0, 'fen');
  const sp = m.supply || {};
  push('supply_active_bindings', sp.active_bindings || 0, 'count');
  push('supply_capacity_quota', sp.capacity_quota || 0, 'count');
  push('supply_quota_used', sp.quota_used || 0, 'count');
  push('supply_saturation_bp', sp.saturation_bp || 0, 'bp');
  const tk = m.ticket || {};
  push('ticket_total', tk.total || 0, 'count');
  push('ticket_resolved', tk.resolved || 0, 'count');
  push('ticket_overdue', tk.overdue || 0, 'count');
  push('ticket_on_time_rate_bp', tk.on_time_rate_bp || 0, 'bp');
  return out;
}

// ───────── 导出(§12.2: 字段白名单/红线/策略/审批/频控/下载/取消) ─────────
function isRedlineExportField(name) {
  const s = String(name == null ? '' : name).trim();
  if (!s) return false;
  if (/_mask$/i.test(s)) return false; // 脱敏掩码字段非原文, 由白名单显式放行
  for (const re of REDLINE_FIELD_RULES) if (re.test(s)) return true;
  return false;
}
function unionExportFields() {
  const out = [];
  for (const t of EXPORT_TYPES) {
    for (const f of EXPORT_FIELD_ALLOWLIST[t]) if (out.indexOf(f) < 0) out.push(f);
  }
  return out;
}
function validateExportFields(type, fields) {
  const t = str(type);
  if (EXPORT_TYPES.indexOf(t) < 0) return { ok: false, code: 'EXPORT_BAD_TYPE', msg: 'type 仅支持 statement/dashboard/ledger/qualification' };
  const allow = EXPORT_FIELD_ALLOWLIST[t];
  let list = fields;
  if (list === undefined || list === null) list = allow.slice();
  if (!Array.isArray(list) || list.length === 0) return { ok: false, code: 'EXPORT_BAD_FIELD', msg: 'fields 须为非空字段数组' };
  if (list.length > 40) return { ok: false, code: 'EXPORT_BAD_FIELD', msg: 'fields 过多(≤40)' };
  const out = [];
  for (const raw of list) {
    const f = str(raw);
    if (!f) return { ok: false, code: 'EXPORT_BAD_FIELD', msg: 'fields 含非法字段名' };
    if (isRedlineExportField(f)) return { ok: false, code: 'EXPORT_FORBIDDEN_FIELD', msg: '红线字段禁止导出: ' + f, field: f };
    if (allow.indexOf(f) < 0) return { ok: false, code: 'EXPORT_FORBIDDEN_FIELD', msg: '字段不在导出白名单: ' + f, field: f };
    if (out.indexOf(f) < 0) out.push(f);
  }
  return { ok: true, fields: out };
}
function projectExportRows(rows, fields) {
  const list = arr(fields);
  const out = [];
  for (const row of arr(rows)) {
    if (!row || typeof row !== 'object') continue;
    const r = {};
    for (const f of list) {
      if (Object.prototype.hasOwnProperty.call(row, f)) {
        const v = row[f];
        if (v === undefined) continue;
        r[f] = (v !== null && typeof v === 'object') ? JSON.stringify(v) : v;
      }
    }
    out.push(r);
  }
  return out;
}
function defaultDataPolicy() {
  return {
    order_detail_level: 'summary', user_info_level: 'masked_only', complaint_visibility: 'own_region_masked',
    export_allowed: false, export_fields: [], export_approval_chain: DEFAULT_APPROVAL_CHAIN.slice(),
    retention_days: DEFAULT_RETENTION_DAYS
  };
}
function mergePolicy(base, patch) {
  const out = Object.assign({}, defaultDataPolicy(), base || {});
  const p = patch || {};
  for (const k of Object.keys(out)) {
    if (p[k] !== undefined) out[k] = p[k];
  }
  return out;
}
function validatePolicyConfig(input) {
  const src = Object.assign({}, defaultDataPolicy(), input || {});
  const bad = (msg, code) => ({ ok: false, code: code || 'DATA_POLICY_BAD_FIELD', msg });
  for (const k of Object.keys(POLICY_ENUMS)) {
    if (POLICY_ENUMS[k].indexOf(src[k]) < 0) return bad(k + ' 仅支持 ' + POLICY_ENUMS[k].join('/'));
  }
  const ea = parseBool(src.export_allowed, false);
  if (ea === undefined) return bad('export_allowed 须为布尔');
  const union = unionExportFields();
  let ef = [];
  if (src.export_fields !== undefined) {
    if (!Array.isArray(src.export_fields)) return bad('export_fields 须为数组');
    for (const raw of src.export_fields) {
      const f = str(raw);
      if (!f) return bad('export_fields 含空字段');
      if (isRedlineExportField(f)) return bad('红线字段禁止写入导出白名单: ' + f, 'EXPORT_FORBIDDEN_FIELD');
      if (union.indexOf(f) < 0) return bad('导出白名单字段不在允许集合: ' + f, 'EXPORT_FORBIDDEN_FIELD');
      if (ef.indexOf(f) < 0) ef.push(f);
    }
    if (ef.length > 60) return bad('export_fields 过多(≤60)');
  }
  const chainRaw = src.export_approval_chain;
  if (!Array.isArray(chainRaw) || chainRaw.length < 1 || chainRaw.length > 3) return bad('export_approval_chain 须为 1..3 级角色数组');
  const chain = [];
  for (const r of chainRaw) {
    const s = str(r);
    if (EXPORT_APPROVAL_ROLES.indexOf(s) < 0) return bad('export_approval_chain 含非法角色: ' + r);
    if (chain.indexOf(s) >= 0) return bad('export_approval_chain 角色重复: ' + s);
    chain.push(s);
  }
  const rd = src.retention_days === undefined ? DEFAULT_RETENTION_DAYS : src.retention_days;
  if (!isInt(rd) || rd < 1 || rd > 90) return bad('retention_days 须为 1..90 整数(天)');
  return {
    ok: true,
    fields: {
      order_detail_level: src.order_detail_level, user_info_level: src.user_info_level,
      complaint_visibility: src.complaint_visibility, export_allowed: ea,
      export_fields: ef, export_approval_chain: chain, retention_days: rd
    }
  };
}
// 策略优先级: (org_id, role_scope) → (org_id, 默认'') → (全局'', role_scope) → (全局'', ''); 无配置 → 默认安全档(export_allowed=false)
function pickPolicy(docs, orgId, roleScope) {
  const act = arr(docs).filter((d) => d && d.status !== 'archived' && d.is_deleted !== true);
  const oid = str(orgId);
  const rs = str(roleScope);
  const find = (o, r) => act.find((d) => str(d.org_id) === o && str(d.role_scope) === r);
  const doc = (oid && find(oid, rs)) || (oid && find(oid, '')) || find('', rs) || find('', '');
  if (!doc) return { policy: defaultDataPolicy(), source: 'default', version: 0, policy_doc_id: '' };
  const v = validatePolicyConfig(doc);
  return {
    policy: v.ok ? v.fields : defaultDataPolicy(), source: 'configured',
    version: Number(doc.version) || 1, policy_doc_id: doc._id || doc.policy_doc_id || ''
  };
}
function approvalChainOf(policy) {
  const p = policy || {};
  const c = Array.isArray(p.export_approval_chain) && p.export_approval_chain.length ? p.export_approval_chain : DEFAULT_APPROVAL_CHAIN;
  return c.slice();
}
function checkExportQuota(input) {
  const inp = input || {};
  const limits = Object.assign({}, DEFAULT_EXPORT_LIMITS, inp.limits || {});
  const t = Number(inp.now) || 0;
  const req = str(inp.requester);
  const mine = arr(inp.tasks).filter((x) => x && x.requester === req && x.is_deleted !== true);
  const hour = mine.filter((x) => Number(x.created_at) >= t - HOUR_MS).length;
  const day = mine.filter((x) => Number(x.created_at) >= t - DAY_MS).length;
  const concurrent = mine.filter((x) => ['pending', 'running'].indexOf(x.status) >= 0 && x.approve_status !== 'rejected').length;
  const detail = { hour, day, concurrent, limits };
  if (day >= limits.max_per_day) return { ok: false, code: 'EXPORT_PENDING_LIMIT', msg: '导出频控: 每账号每日上限 ' + limits.max_per_day + ' 次', detail };
  if (hour >= limits.max_per_hour) return { ok: false, code: 'EXPORT_PENDING_LIMIT', msg: '导出频控: 每账号每小时上限 ' + limits.max_per_hour + ' 次', detail };
  if (concurrent >= limits.max_concurrent) return { ok: false, code: 'EXPORT_PENDING_LIMIT', msg: '导出频控: 并发任务上限 ' + limits.max_concurrent + ' 个', detail };
  return { ok: true, detail };
}
function validateExportApproval(input) {
  const inp = input || {};
  const task = inp.task || {};
  const decision = str(inp.decision);
  const role = str(inp.scope_role);
  const operator = str(inp.operator);
  const reason = str(inp.reason);
  const at = Number(inp.now) || 0;
  if (['approve', 'reject'].indexOf(decision) < 0) return { ok: false, code: 'EXPORT_APPROVE_BAD_DECISION', msg: 'decision 仅支持 approve/reject' };
  if (task.approve_status !== 'pending' || task.status !== 'pending') {
    return { ok: false, code: 'EXPORT_TASK_NOT_APPROVABLE', msg: '任务当前状态不可审批(status=' + task.status + ', approve_status=' + task.approve_status + ')' };
  }
  if (decision === 'reject' && (reason.length < 2 || reason.length > 200)) {
    return { ok: false, code: 'EXPORT_REJECT_REASON_REQUIRED', msg: '驳回须填写原因(2~200 字)' };
  }
  const chain = Array.isArray(task.approval_chain) && task.approval_chain.length ? task.approval_chain.slice() : DEFAULT_APPROVAL_CHAIN.slice();
  const approvals = arr(task.approvals).slice();
  const stage = approvals.length;
  const requiredRole = chain[stage];
  if (!requiredRole) return { ok: false, code: 'EXPORT_TASK_NOT_APPROVABLE', msg: '审批链已走完' };
  if (!operator) return { ok: false, code: 'EXPORT_APPROVE_FORBIDDEN', msg: '审批人身份缺失' };
  if (role !== 'P_SUPER' && role !== requiredRole) {
    return { ok: false, code: 'EXPORT_APPROVE_FORBIDDEN', msg: '当前审批节点须由 ' + requiredRole + ' 审批(当前角色 ' + role + ')' };
  }
  if (operator === str(task.requester)) return { ok: false, code: 'EXPORT_SELF_APPROVAL', msg: '申请人不得自批导出任务' };
  const last = approvals.length ? str(approvals[approvals.length - 1].by) : '';
  if (last && operator === last) return { ok: false, code: 'EXPORT_SELF_APPROVAL', msg: '多级审批不得由同一人连续审批' };
  if (decision === 'reject') {
    return {
      ok: true, decision,
      patch: {
        approve_status: 'rejected', status: 'failed', fail_code: 'EXPORT_REJECTED', fail_reason: reason,
        rejected_by: operator, rejected_by_role: role, rejected_at: at, updated_at: at
      }
    };
  }
  const nextApprovals = approvals.concat([{ by: operator, role, at, note: str(inp.note) }]);
  const done = nextApprovals.length >= chain.length;
  const patch = { approvals: nextApprovals, approver: operator, approved_by: operator, approved_at: at, updated_at: at };
  if (done) { patch.approve_status = 'approved'; patch.status = 'running'; }
  return { ok: true, decision, done, patch, stage: stage + 1, total_stage: chain.length };
}
function canCancelTask(task) {
  const t = task || {};
  if (['pending', 'running'].indexOf(t.status) < 0) {
    return { ok: false, code: 'EXPORT_TASK_NOT_CANCELLABLE', msg: '任务当前状态不可取消(status=' + t.status + ')' };
  }
  return { ok: true };
}
function isTaskExpired(task, now) {
  const t = task || {};
  return t.status === 'success' && t.expires_at != null && Number(t.expires_at) < (Number(now) || 0);
}
function makeFileRef(taskId, expiresAt, token) {
  const sig = String(token || '').slice(0, 16);
  return 'export://p0-sim/' + encodeURIComponent(String(taskId || '')) + '?exp=' + Number(expiresAt || 0) + '&sig=' + sig;
}
function verifyDownload(input) {
  const inp = input || {};
  const task = inp.task || {};
  const token = str(inp.token);
  const now = Number(inp.now) || 0;
  if (task.approve_status !== 'approved') return { ok: false, code: 'EXPORT_NOT_APPROVED', msg: '导出任务未获审批通过, 不可下载' };
  if (task.status === 'expired' || (task.expires_at != null && Number(task.expires_at) < now)) {
    return { ok: false, code: 'EXPORT_TASK_EXPIRED', msg: '导出链接已过期, 请重新发起申请' };
  }
  if (task.status !== 'success') return { ok: false, code: 'EXPORT_TASK_NOT_READY', msg: '导出任务尚未完成或已失败(status=' + task.status + ')' };
  if (!task.download_token || token !== String(task.download_token)) return { ok: false, code: 'EXPORT_TOKEN_INVALID', msg: '下载令牌无效' };
  return { ok: true, expires_in_s: Math.max(0, Math.floor((Number(task.expires_at || 0) - now) / 1000)) };
}

// ───────── 工单区域路由与 SLA(§12.2/§11; 扩展既有 complaint 工单) ─────────
function defaultSlaConfig() {
  return Object.assign({}, DEFAULT_SLA_CONFIG);
}
function validateSlaConfig(input, current) {
  const base = Object.assign({}, DEFAULT_SLA_CONFIG, current || {});
  const p = input || {};
  const src = {};
  for (const k of Object.keys(base)) src[k] = p[k] !== undefined ? p[k] : base[k];
  const bad = (msg) => ({ ok: false, code: 'TICKET_SLA_BAD_FIELD', msg });
  for (const k of ['first_response_h', 'accept_h', 'escalate_h', 'close_h']) {
    if (!isInt(src[k]) || src[k] < 1 || src[k] > 720) return bad(k + ' 须为 1..720 整数(小时)');
  }
  if (!(src.first_response_h <= src.accept_h && src.accept_h <= src.escalate_h && src.escalate_h <= src.close_h)) {
    return bad('SLA 须满足 首响≤受理≤升级≤结单(小时)');
  }
  const or = parseBool(src.overdue_remind, true);
  if (or === undefined) return bad('overdue_remind 须为布尔');
  if (!isInt(src.penalty_score) || src.penalty_score < 0 || src.penalty_score > 100) return bad('penalty_score 须为 0..100 整数');
  return {
    ok: true,
    fields: {
      first_response_h: src.first_response_h, accept_h: src.accept_h,
      escalate_h: src.escalate_h, close_h: src.close_h,
      overdue_remind: or, penalty_score: src.penalty_score
    }
  };
}
function computeTicketSla(ticket, slaCfg, now) {
  const cfg = Object.assign({}, DEFAULT_SLA_CONFIG, slaCfg || {});
  const t = ticket || {};
  const base = Number(t.created_at) || Number(now) || 0;
  const prev = (t.sla && typeof t.sla === 'object') ? t.sla : {};
  return {
    template_version: Number((slaCfg && slaCfg.version) || 0),
    first_response_due_at: base + cfg.first_response_h * HOUR_MS,
    accept_due_at: base + cfg.accept_h * HOUR_MS,
    escalate_due_at: base + cfg.escalate_h * HOUR_MS,
    close_due_at: base + cfg.close_h * HOUR_MS,
    first_response_at: prev.first_response_at != null ? prev.first_response_at : null,
    accepted_at: prev.accepted_at != null ? prev.accepted_at : null,
    escalated_at: prev.escalated_at != null ? prev.escalated_at : null,
    resolved_at: prev.resolved_at != null ? prev.resolved_at : null
  };
}
function ticketSlaState(ticket, now) {
  const t = ticket || {};
  const sla = (t.sla && typeof t.sla === 'object') ? t.sla : {};
  const ts = String(t.ticket_status || '');
  const resolvedAt = sla.resolved_at != null ? Number(sla.resolved_at) : ((ts === 'resolved' || ts === 'closed') ? Number(t.ticket_resolved_at || t.updated_at || 0) : null);
  const breached = [];
  const fr = sla.first_response_at != null ? Number(sla.first_response_at) : null;
  if (resolvedAt != null) {
    if (sla.close_due_at != null && resolvedAt > Number(sla.close_due_at)) breached.push('close');
    if (sla.first_response_due_at != null) {
      if (fr == null && resolvedAt > Number(sla.first_response_due_at)) breached.push('first_response');
      else if (fr != null && fr > Number(sla.first_response_due_at)) breached.push('first_response');
    }
    return { sla_state: breached.length ? 'breached' : 'met', overdue: breached.length > 0, breached_fields: breached };
  }
  const n = Number(now) || 0;
  const ac = sla.accepted_at != null ? Number(sla.accepted_at) : null;
  if (sla.first_response_due_at != null && fr == null && n > Number(sla.first_response_due_at)) breached.push('first_response');
  if (sla.accept_due_at != null && ac == null && n > Number(sla.accept_due_at)) breached.push('accept');
  if (sla.close_due_at != null && n > Number(sla.close_due_at)) breached.push('close');
  return { sla_state: breached.length ? 'overdue' : 'on_track', overdue: breached.length > 0, breached_fields: breached };
}
function nextEscalationLevel(level) {
  const idx = TICKET_LEVELS.indexOf(str(level));
  if (idx < 0 || idx >= TICKET_LEVELS.length - 1) return '';
  return TICKET_LEVELS[idx + 1];
}
function routeTicket(input) {
  const inp = input || {};
  const ticket = inp.ticket || {};
  if (ticket.routing_level) return { ok: false, code: 'TICKET_ALREADY_ROUTED', msg: '工单已路由, 请使用 assign/escalate' };
  const regionId = str(inp.region_id);
  const orgId = str(inp.assigned_org_id);
  const cityCode = str(inp.city_code);
  const assignee = str(inp.assignee_account);
  const level = str(inp.routing_level) || 'R_CS';
  if (!regionId || !orgId) return { ok: false, code: 'TICKET_BAD_ROUTE', msg: 'region_id/assigned_org_id 必填' };
  if (level !== 'R_CS') return { ok: false, code: 'TICKET_BAD_ROUTE', msg: '初始路由须为区域客服 R_CS(升级走 escalate)' };
  const at = Number(inp.now) || 0;
  const sla = computeTicketSla(ticket, inp.sla_cfg, at);
  const patch = {
    region_id: regionId, city_code: cityCode, assigned_org_id: orgId,
    routing_level: level, assigned_account: assignee, ticket_status: 'assigned',
    sla, ticket_routed_at: at, ticket_routed_by: str(inp.operator), escalation_count: 0,
    updated_at: at
  };
  return {
    ok: true, patch,
    history: { op: 'route', by: str(inp.operator), role: str(inp.role), at, note: str(inp.note), level }
  };
}
function validateTicketOp(input) {
  const inp = input || {};
  const ticket = inp.ticket || {};
  const op = str(inp.op);
  const at = Number(inp.now) || 0;
  if (TICKET_OPS.indexOf(op) < 0) return { ok: false, code: 'TICKET_BAD_OP', msg: 'op 仅支持 route/assign/accept/respond/escalate/resolve' };
  if (ticket.ticket_status === 'resolved' || ticket.ticket_status === 'closed') {
    return { ok: false, code: 'TICKET_ALREADY_CLOSED', msg: '工单已结单/关闭, 不可再操作' };
  }
  if (!ticket.routing_level) return { ok: false, code: 'TICKET_NOT_ROUTED', msg: '工单未路由, 请先 route' };
  const sla = Object.assign({}, (ticket.sla && typeof ticket.sla === 'object') ? ticket.sla : {});
  const patch = { updated_at: at };
  let nextStatus = ticket.ticket_status || 'assigned';
  if (op === 'assign') {
    const assignee = str(inp.assignee_account);
    if (!assignee || assignee.length > 64) return { ok: false, code: 'TICKET_BAD_OP', msg: 'assignee_account 必填(≤64)' };
    patch.assigned_account = assignee;
    if (inp.routing_level !== undefined && inp.routing_level !== '') {
      const lv = str(inp.routing_level);
      if (TICKET_LEVELS.indexOf(lv) < 0) return { ok: false, code: 'TICKET_BAD_OP', msg: 'routing_level 非法' };
      if (TICKET_LEVELS.indexOf(lv) < TICKET_LEVELS.indexOf(ticket.routing_level)) {
        return { ok: false, code: 'TICKET_BAD_OP', msg: '不允许降级路由' };
      }
      patch.routing_level = lv;
    }
    nextStatus = ticket.ticket_status === 'in_progress' ? 'in_progress' : 'assigned';
  } else if (op === 'accept') {
    if (sla.accepted_at == null) sla.accepted_at = at;
    nextStatus = 'in_progress';
  } else if (op === 'respond') {
    if (sla.first_response_at == null) sla.first_response_at = at;
    if (sla.accepted_at == null) sla.accepted_at = at;
    nextStatus = 'in_progress';
  } else if (op === 'escalate') {
    const next = nextEscalationLevel(ticket.routing_level);
    if (!next) return { ok: false, code: 'TICKET_ESCALATE_MAX', msg: '已达最高升级层级(P_OPS)' };
    patch.routing_level = next;
    patch.escalation_count = (Number(ticket.escalation_count) || 0) + 1;
    if (sla.escalated_at == null) sla.escalated_at = at;
    nextStatus = 'escalated';
  } else if (op === 'resolve') {
    if (sla.resolved_at == null) sla.resolved_at = at;
    nextStatus = 'resolved';
  }
  patch.sla = sla;
  patch.ticket_status = nextStatus;
  const st = ticketSlaState(Object.assign({}, ticket, patch), at);
  patch.sla_state = st.sla_state;
  return {
    ok: true, patch,
    history: {
      op, by: str(inp.operator), role: str(inp.role), at, note: str(inp.note),
      level: patch.routing_level || ticket.routing_level
    },
    sla_state: st
  };
}
function maskOpenid(v) {
  const s = String(v == null ? '' : v);
  if (!s) return '';
  return s.length > 8 ? s.slice(0, 4) + '****' + s.slice(-4) : '****';
}
function projectTicketForView(ticket, opts) {
  const t = ticket || {};
  const now = Number(opts && opts.now) || 0;
  const st = ticketSlaState(t, now);
  return {
    ticket_id: t._id || t.ticket_id || '',
    order_id: t.order_id || '', order_no: t.order_no || '',
    complaint_status: t.status || '', ticket_status: t.ticket_status || 'new',
    region_id: t.region_id || '', city_code: t.city_code || '', assigned_org_id: t.assigned_org_id || '',
    routing_level: t.routing_level || '', assigned_account: t.assigned_account || '',
    initiator_openid_mask: maskOpenid(t.initiator_openid),
    target_openid_mask: maskOpenid(t.target_openid),
    reason: typeof t.reason === 'string' ? t.reason.slice(0, 500) : '',
    escalation_count: Number(t.escalation_count) || 0,
    created_at: t.created_at || null, updated_at: t.updated_at || null,
    sla: (t.sla && typeof t.sla === 'object') ? t.sla : null,
    sla_state: st.sla_state, overdue: st.overdue, breached_fields: st.breached_fields,
    ticket_history: Array.isArray(t.ticket_history) ? t.ticket_history.slice(-20) : []
  };
}

// ───────── 导出文件(CSV) 生成与对象存储路径(2027-01-02 P0-L7) ─────────
// 水印/模拟标记写入文件首两行注释, 不可通过 fields 关闭; Excel 兼容 UTF-8 BOM + CRLF。
function csvCell(v) {
  if (v === null || v === undefined) return '';
  let s = typeof v === 'object' ? JSON.stringify(v) : String(v);
  if (/[",\r\n]/.test(s)) s = '"' + s.replace(/"/g, '""') + '"';
  return s;
}
function buildExportCsv(opts) {
  const inp = opts || {};
  const rows = Array.isArray(inp.rows) ? inp.rows : [];
  let cols = Array.isArray(inp.fields) && inp.fields.length > 0 ? inp.fields.slice() : [];
  if (cols.length === 0) {
    const seen = [];
    for (const r of rows.slice(0, 50)) {
      for (const k of Object.keys(r || {})) if (seen.indexOf(k) < 0) seen.push(k);
    }
    cols = seen;
  }
  const watermark = String(inp.watermark || EXPORT_WATERMARK);
  const taskId = String(inp.taskId || '');
  const lines = [];
  lines.push('# ' + watermark);
  lines.push('# task_id=' + taskId + '; simulate_flag=' + (inp.simulateFlag === false ? 'false' : 'true'));
  lines.push(cols.map(csvCell).join(','));
  for (const r of rows) lines.push(cols.map((c) => csvCell(r ? r[c] : '')).join(','));
  return '\uFEFF' + lines.join('\r\n') + '\r\n';
}
function exportObjectPath(taskId, now) {
  const t = Number.isFinite(Number(now)) ? Number(now) : Date.now();
  const day = new Date(t + 8 * HOUR_MS).toISOString().slice(0, 10).replace(/-/g, '');
  const safe = String(taskId || 'task').replace(/[^A-Za-z0-9_\-]/g, '_');
  return 'region_exports/' + day + '/' + safe + '.csv';
}

module.exports = {
  DAY_MS, HOUR_MS, EXPORT_TYPES, EXPORT_TASK_STATUSES, EXPORT_APPROVE_STATUSES, EXPORT_APPROVAL_ROLES,
  DEFAULT_APPROVAL_CHAIN, DEFAULT_EXPORT_LIMITS, DEFAULT_RETENTION_DAYS, EXPORT_WATERMARK,
  ORDER_COMPLETED, ORDER_CANCELLED, DEMAND_ACTIVE_EXCLUDE, TICKET_LEVELS, TICKET_OPS,
  DEFAULT_SLA_CONFIG, POLICY_ENUMS, EXPORT_FIELD_ALLOWLIST,
  isInt, rateBp,
  validateDashboardFilters, computeDashboardMetrics, dashboardMetricRows,
  isRedlineExportField, unionExportFields, validateExportFields, projectExportRows,
  defaultDataPolicy, mergePolicy, validatePolicyConfig, pickPolicy, approvalChainOf,
  checkExportQuota, validateExportApproval, canCancelTask, isTaskExpired, makeFileRef, verifyDownload,
  defaultSlaConfig, validateSlaConfig, computeTicketSla, ticketSlaState, nextEscalationLevel,
  routeTicket, validateTicketOp, maskOpenid, projectTicketForView,
  csvCell, buildExportCsv, exportObjectPath
};
