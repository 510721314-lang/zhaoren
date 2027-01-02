// region_ops_rules.test.js — TP-7 看板/导出/工单纯规则单测(指标聚合/导出白名单红线/策略版本/审批链/频控/下载令牌/SLA 路由)
const test = require('node:test');
const assert = require('node:assert');
const R = require('./region_ops_rules');

const NOW = 1800000000000;
const HOUR = 3600000;
const DAY = 86400000;

test('validateDashboardFilters: 默认近 30 天/非法范围/超 366 天拒绝', () => {
  const v = R.validateDashboardFilters({}, NOW);
  assert.strictEqual(v.ok, true);
  assert.strictEqual(v.filters.start_at, NOW - 30 * DAY);
  assert.strictEqual(v.filters.end_at, NOW);
  const bad1 = R.validateDashboardFilters({ start_at: NOW, end_at: NOW - 1 }, NOW);
  assert.strictEqual(bad1.code, 'DASHBOARD_BAD_FILTER');
  const bad2 = R.validateDashboardFilters({ start_at: 0, end_at: 400 * DAY }, NOW);
  assert.strictEqual(bad2.code, 'DASHBOARD_BAD_FILTER');
  const bad3 = R.validateDashboardFilters({ start_at: 'x' }, NOW);
  assert.strictEqual(bad3.code, 'DASHBOARD_BAD_FILTER');
  const ok = R.validateDashboardFilters({ region_id: 'REG_A', org_id: 'ORG_1', start_at: 0, end_at: 100 * DAY }, NOW);
  assert.strictEqual(ok.filters.region_id, 'REG_A');
});

test('computeDashboardMetrics: 需求/订单/成单完成率/GMV/退款/台账/供给/SLA 聚合', () => {
  const m = R.computeDashboardMetrics({
    demands: [{ status: 'open' }, { status: 'taken' }, { status: 'published' }],
    orders: [
      { status: 'S9', total_fen: 10000, fund: { refunded_fen: 1000 } },
      { status: 'S5', total_fen: 5000 },
      { status: 'S6', total_fen: 8000 },
      { status: 'S2', total_fen: 2000, refund_fen: 500 }
    ],
    complaints: [
      { ticket_status: 'resolved', sla: { close_due_at: NOW + HOUR, first_response_due_at: NOW - HOUR, first_response_at: NOW - 2 * HOUR, resolved_at: NOW } },
      { ticket_status: 'assigned', sla: { first_response_due_at: NOW - HOUR, close_due_at: NOW + HOUR } }
    ],
    bindings: [
      { status: 'active', capacity_quota: 10, quota_used: 4 },
      { status: 'suspended', capacity_quota: 10, quota_used: 6 },
      { status: 'active', capacity_quota: 20, quota_used: 10, is_deleted: true }
    ],
    ledger: [
      { biz_type: 'platform_fee', amount_fen: 1000 },
      { biz_type: 'partner_share', amount_fen: 2000 },
      { biz_type: 'refund_reverse', amount_fen: 300, target_biz_type: 'partner_share' },
      { biz_type: 'penalty', amount_fen: 200 },
      { biz_type: 'subsidy', amount_fen: 500 },
      { biz_type: 'adjustment', amount_fen: 400 },
      { biz_type: 'platform_fee', amount_fen: 999, is_deleted: true }
    ],
    now: NOW
  });
  assert.strictEqual(m.demand_total, 3);
  assert.strictEqual(m.demand_active, 2);
  assert.strictEqual(m.order_total, 4);
  assert.strictEqual(m.order_completed, 2);
  assert.strictEqual(m.order_completed_rate_bp, 5000);
  assert.strictEqual(m.order_cancelled, 1);
  assert.strictEqual(m.deal_rate_bp, 13333);
  assert.strictEqual(m.gmv_fen, 17000);
  assert.strictEqual(m.refund_fen, 1500);
  assert.strictEqual(m.complaint_total, 2);
  assert.strictEqual(m.complaint_rate_bp, 5000);
  assert.strictEqual(m.ledger.rows, 6);
  assert.strictEqual(m.ledger.platform_fee_fen, 1000);
  assert.strictEqual(m.ledger.partner_share_fen, 2000);
  assert.strictEqual(m.ledger.refund_reverse_fen, 300);
  assert.strictEqual(m.ledger.penalty_fen, 200);
  assert.strictEqual(m.ledger.subsidy_fen, 500);
  assert.strictEqual(m.ledger.adjustment_fen, 400);
  assert.strictEqual(m.supply.active_bindings, 1);
  assert.strictEqual(m.supply.capacity_quota, 20);
  assert.strictEqual(m.supply.quota_used, 10);
  assert.strictEqual(m.supply.saturation_bp, 5000);
  assert.strictEqual(m.ticket.total, 2);
  assert.strictEqual(m.ticket.resolved, 1);
  assert.strictEqual(m.ticket.overdue, 1);
  assert.strictEqual(m.ticket.on_time_rate_bp, 5000);
});

test('dashboardMetricRows: 指标扁平化为 metric/value/unit 行并带窗口归属', () => {
  const m = R.computeDashboardMetrics({ demands: [{ status: 'open' }], now: NOW });
  const rows = R.dashboardMetricRows(m, { region_id: 'REG_A', org_id: 'ORG_1', window_start: 0, window_end: NOW });
  assert.strictEqual(rows.length, 26);
  const demand = rows.find((r) => r.metric === 'demand_total');
  assert.strictEqual(demand.value, 1);
  assert.strictEqual(demand.unit, 'count');
  assert.strictEqual(demand.region_id, 'REG_A');
  assert.strictEqual(rows.find((r) => r.metric === 'ledger_partner_share_fen').unit, 'fen');
  assert.strictEqual(rows.find((r) => r.metric === 'supply_saturation_bp').unit, 'bp');
});

test('红线字段判定与导出字段白名单: phone/id_card/cert_no/voucher/health/attachment 恒拒绝, 白名单内通过', () => {
  for (const f of ['phone', 'user_phone', 'id_card', 'idcard_no', 'cert_no', 'cert_img', 'payment_voucher', 'voucher_url', 'health_note', 'medical_record', 'face_img', 'attachment_url', 'raw_file']) {
    assert.strictEqual(R.isRedlineExportField(f), true, f);
  }
  assert.strictEqual(R.isRedlineExportField('cert_no_mask'), false);
  assert.strictEqual(R.isRedlineExportField('order_id'), false);
  const d = R.validateExportFields('ledger', undefined);
  assert.strictEqual(d.ok, true);
  assert.ok(d.fields.indexOf('amount_fen') >= 0);
  const custom = R.validateExportFields('ledger', ['ledger_id', 'amount_fen', 'ledger_id']);
  assert.deepStrictEqual(custom.fields, ['ledger_id', 'amount_fen']);
  const badType = R.validateExportFields('user', ['x']);
  assert.strictEqual(badType.code, 'EXPORT_BAD_TYPE');
  const red = R.validateExportFields('ledger', ['ledger_id', 'phone']);
  assert.strictEqual(red.code, 'EXPORT_FORBIDDEN_FIELD');
  assert.strictEqual(red.field, 'phone');
  const notAllow = R.validateExportFields('ledger', ['order_id', 'settlement_account']);
  assert.strictEqual(notAllow.code, 'EXPORT_FORBIDDEN_FIELD');
  assert.strictEqual(R.validateExportFields('qualification', ['qual_id', 'cert_no_mask']).ok, true);
  assert.strictEqual(R.validateExportFields('qualification', ['cert_no']).code, 'EXPORT_FORBIDDEN_FIELD');
  assert.strictEqual(R.validateExportFields('dashboard', []).code, 'EXPORT_BAD_FIELD');
  assert.strictEqual(R.validateExportFields('dashboard', 'metric').code, 'EXPORT_BAD_FIELD');
});

test('projectExportRows: 仅投影请求字段且对象值序列化, 缺字段跳过', () => {
  const rows = R.projectExportRows([{ ledger_id: 'l1', amount_fen: 100, secret: 'x', extra: { a: 1 } }, null], ['ledger_id', 'amount_fen', 'missing', 'extra']);
  assert.strictEqual(rows.length, 1);
  assert.deepStrictEqual(Object.keys(rows[0]).sort(), ['amount_fen', 'extra', 'ledger_id']);
  assert.strictEqual(rows[0].amount_fen, 100);
  assert.strictEqual(rows[0].extra, '{"a":1}');
  assert.strictEqual(rows[0].secret, undefined);
});

test('数据策略: 默认导出关/枚举非法拒绝/红线白名单拒绝/审批链与保留期校验', () => {
  const d = R.defaultDataPolicy();
  assert.strictEqual(d.export_allowed, false);
  assert.deepStrictEqual(d.export_approval_chain, ['P_OPS', 'P_FINANCE']);
  assert.strictEqual(d.retention_days, 7);
  const ok = R.validatePolicyConfig({ export_allowed: true, export_fields: ['order_id', 'amount_fen'], export_approval_chain: ['P_OPS'], retention_days: 3 });
  assert.strictEqual(ok.ok, true);
  assert.strictEqual(ok.fields.export_allowed, true);
  assert.strictEqual(R.validatePolicyConfig({ order_detail_level: 'all' }).code, 'DATA_POLICY_BAD_FIELD');
  assert.strictEqual(R.validatePolicyConfig({ user_info_level: 'raw' }).code, 'DATA_POLICY_BAD_FIELD');
  assert.strictEqual(R.validatePolicyConfig({ complaint_visibility: 'all' }).code, 'DATA_POLICY_BAD_FIELD');
  assert.strictEqual(R.validatePolicyConfig({ export_allowed: 'yes' }).code, 'DATA_POLICY_BAD_FIELD');
  assert.strictEqual(R.validatePolicyConfig({ export_fields: ['phone'] }).code, 'EXPORT_FORBIDDEN_FIELD');
  assert.strictEqual(R.validatePolicyConfig({ export_fields: ['unknown_field'] }).code, 'EXPORT_FORBIDDEN_FIELD');
  assert.strictEqual(R.validatePolicyConfig({ export_approval_chain: [] }).code, 'DATA_POLICY_BAD_FIELD');
  assert.strictEqual(R.validatePolicyConfig({ export_approval_chain: ['P_OPS', 'P_OPS'] }).code, 'DATA_POLICY_BAD_FIELD');
  assert.strictEqual(R.validatePolicyConfig({ export_approval_chain: ['R_ADMIN'] }).code, 'DATA_POLICY_BAD_FIELD');
  assert.strictEqual(R.validatePolicyConfig({ retention_days: 0 }).code, 'DATA_POLICY_BAD_FIELD');
  assert.strictEqual(R.validatePolicyConfig({ retention_days: 91 }).code, 'DATA_POLICY_BAD_FIELD');
  const merged = R.mergePolicy({ export_allowed: true }, { retention_days: 5 });
  assert.strictEqual(merged.export_allowed, true);
  assert.strictEqual(merged.retention_days, 5);
});

test('pickPolicy: (org,role)→(org,默认)→(全局,role)→(全局,默认) 优先级与默认安全档', () => {
  const mk = (org, role, extra) => Object.assign({ _id: 'p_' + org + '_' + role, org_id: org, role_scope: role, status: 'active', version: 2, export_allowed: true, export_approval_chain: ['P_OPS'], retention_days: 3, export_fields: [] }, extra || {});
  const docs = [
    mk('', '', { export_allowed: false, version: 1 }),
    mk('', 'R_ADMIN', { retention_days: 5 }),
    mk('ORG_1', '', { retention_days: 6 }),
    mk('ORG_1', 'R_ADMIN', { retention_days: 4 }),
    { _id: 'arch', org_id: 'ORG_1', role_scope: 'R_ADMIN', status: 'archived', version: 9, export_allowed: true }
  ];
  const p1 = R.pickPolicy(docs, 'ORG_1', 'R_ADMIN');
  assert.strictEqual(p1.version, 2);
  assert.strictEqual(p1.policy.retention_days, 4);
  assert.strictEqual(p1.source, 'configured');
  const p2 = R.pickPolicy(docs, 'ORG_1', 'R_OPS');
  assert.strictEqual(p2.policy.retention_days, 6);
  const p3 = R.pickPolicy(docs, 'ORG_2', 'R_ADMIN');
  assert.strictEqual(p3.policy.retention_days, 5);
  const p4 = R.pickPolicy(docs, 'ORG_2', 'R_CS');
  assert.strictEqual(p4.policy.export_allowed, false);
  const p5 = R.pickPolicy([], 'ORG_1', 'R_ADMIN');
  assert.strictEqual(p5.source, 'default');
  assert.strictEqual(p5.policy.export_allowed, false);
  assert.strictEqual(R.approvalChainOf(null)[0], 'P_OPS');
  assert.deepStrictEqual(R.approvalChainOf({ export_approval_chain: ['P_SUPER'] }), ['P_SUPER']);
});

test('checkExportQuota: 每小时/每日/并发上限频控', () => {
  const tasks = [
    { requester: 'u1', status: 'success', approve_status: 'approved', created_at: NOW - 10 * 60000 },
    { requester: 'u1', status: 'pending', approve_status: 'pending', created_at: NOW - 20 * 60000 },
    { requester: 'u1', status: 'running', approve_status: 'approved', created_at: NOW - 30 * 60000 },
    { requester: 'u1', status: 'success', approve_status: 'approved', created_at: NOW - 2 * HOUR },
    { requester: 'u2', status: 'pending', approve_status: 'pending', created_at: NOW - 10 * 60000 }
  ];
  const q1 = R.checkExportQuota({ tasks: tasks.slice(0, 3), requester: 'u1', now: NOW });
  assert.strictEqual(q1.ok, false);
  assert.strictEqual(q1.code, 'EXPORT_PENDING_LIMIT');
  const q2 = R.checkExportQuota({ tasks, requester: 'u1', now: NOW });
  assert.strictEqual(q2.ok, false);
  assert.strictEqual(q2.detail.hour, 3);
  assert.strictEqual(q2.detail.day, 4);
  const q3 = R.checkExportQuota({ tasks, requester: 'u1', now: NOW, limits: { max_concurrent: 5, max_per_hour: 5, max_per_day: 5 } });
  assert.strictEqual(q3.ok, true);
  const q4 = R.checkExportQuota({ tasks, requester: 'u1', now: NOW, limits: { max_concurrent: 9, max_per_hour: 9, max_per_day: 4 } });
  assert.strictEqual(q4.ok, false);
  assert.strictEqual(q4.detail.day, 4);
});

test('validateExportApproval: 逐级审批/超管可任级/角色不匹配/防自批/防同人连批/驳回', () => {
  const task = { requester: 'radm1', approve_status: 'pending', status: 'pending', approval_chain: ['P_OPS', 'P_FINANCE'], approvals: [], sim: true };
  const base = { task, now: NOW };
  assert.strictEqual(R.validateExportApproval(Object.assign({}, base, { decision: 'pass', scope_role: 'P_OPS', operator: 'ops1' })).code, 'EXPORT_APPROVE_BAD_DECISION');
  assert.strictEqual(R.validateExportApproval(Object.assign({}, base, { decision: 'approve', scope_role: 'P_FINANCE', operator: 'fin1' })).code, 'EXPORT_APPROVE_FORBIDDEN');
  assert.strictEqual(R.validateExportApproval(Object.assign({}, base, { decision: 'approve', scope_role: 'P_OPS', operator: 'radm1' })).code, 'EXPORT_SELF_APPROVAL');
  const s1 = R.validateExportApproval(Object.assign({}, base, { decision: 'approve', scope_role: 'P_OPS', operator: 'ops1' }));
  assert.strictEqual(s1.ok, true);
  assert.strictEqual(s1.done, false);
  assert.strictEqual(s1.patch.approve_status, undefined);
  assert.strictEqual(s1.patch.status, undefined);
  assert.strictEqual(s1.patch.approvals.length, 1);
  assert.strictEqual(s1.stage, 1);
  const task2 = Object.assign({}, task, { approvals: s1.patch.approvals });
  assert.strictEqual(R.validateExportApproval(Object.assign({}, base, { task: task2, decision: 'approve', scope_role: 'P_OPS', operator: 'ops1' })).code, 'EXPORT_APPROVE_FORBIDDEN');
  assert.strictEqual(R.validateExportApproval(Object.assign({}, base, { task: task2, decision: 'approve', scope_role: 'P_OPS', operator: 'ops2' })).code, 'EXPORT_APPROVE_FORBIDDEN');
  const taskSuper = Object.assign({}, task, { approvals: [{ by: 'super1', role: 'P_SUPER', at: NOW }] });
  assert.strictEqual(R.validateExportApproval(Object.assign({}, base, { task: taskSuper, decision: 'approve', scope_role: 'P_SUPER', operator: 'super1' })).code, 'EXPORT_SELF_APPROVAL');
  const s2 = R.validateExportApproval(Object.assign({}, base, { task: task2, decision: 'approve', scope_role: 'P_FINANCE', operator: 'fin1' }));
  assert.strictEqual(s2.ok, true);
  assert.strictEqual(s2.done, true);
  assert.strictEqual(s2.patch.approve_status, 'approved');
  assert.strictEqual(s2.patch.status, 'running');
  const sup = R.validateExportApproval(Object.assign({}, base, { decision: 'approve', scope_role: 'P_SUPER', operator: 'super1' }));
  assert.strictEqual(sup.ok, true);
  assert.strictEqual(sup.done, false);
  const rj = R.validateExportApproval(Object.assign({}, base, { decision: 'reject', scope_role: 'P_OPS', operator: 'ops1' }));
  assert.strictEqual(rj.code, 'EXPORT_REJECT_REASON_REQUIRED');
  const rj2 = R.validateExportApproval(Object.assign({}, base, { decision: 'reject', reason: '范围过宽', scope_role: 'P_OPS', operator: 'ops1' }));
  assert.strictEqual(rj2.ok, true);
  assert.strictEqual(rj2.patch.approve_status, 'rejected');
  assert.strictEqual(rj2.patch.status, 'failed');
  assert.strictEqual(rj2.patch.fail_code, 'EXPORT_REJECTED');
  const notApp = R.validateExportApproval(Object.assign({}, base, { task: Object.assign({}, task, { approve_status: 'approved', status: 'running' }), decision: 'approve', scope_role: 'P_OPS', operator: 'ops1' }));
  assert.strictEqual(notApp.code, 'EXPORT_TASK_NOT_APPROVABLE');
});

test('下载校验与取消: 未批/过期/未完成/令牌错误/成功剩余秒数; 终态不可取消', () => {
  const okTask = { approve_status: 'approved', status: 'success', expires_at: NOW + 600000, download_token: 'tok123' };
  const ok = R.verifyDownload({ task: okTask, token: 'tok123', now: NOW });
  assert.strictEqual(ok.ok, true);
  assert.strictEqual(ok.expires_in_s, 600);
  assert.strictEqual(R.verifyDownload({ task: { approve_status: 'pending', status: 'pending' }, token: 'x', now: NOW }).code, 'EXPORT_NOT_APPROVED');
  assert.strictEqual(R.verifyDownload({ task: okTask, token: 'tok123', now: NOW + 700000 }).code, 'EXPORT_TASK_EXPIRED');
  assert.strictEqual(R.verifyDownload({ task: { approve_status: 'approved', status: 'running' }, token: 'x', now: NOW }).code, 'EXPORT_TASK_NOT_READY');
  assert.strictEqual(R.verifyDownload({ task: okTask, token: 'wrong', now: NOW }).code, 'EXPORT_TOKEN_INVALID');
  assert.strictEqual(R.makeFileRef('EXP_1', NOW + 1000, 'abcdef1234567890zz').indexOf('export://p0-sim/EXP_1?exp=') === 0, true);
  assert.strictEqual(R.isTaskExpired(okTask, NOW + 700000), true);
  assert.strictEqual(R.isTaskExpired(okTask, NOW), false);
  assert.strictEqual(R.canCancelTask({ status: 'pending' }).ok, true);
  assert.strictEqual(R.canCancelTask({ status: 'running' }).ok, true);
  assert.strictEqual(R.canCancelTask({ status: 'success' }).code, 'EXPORT_TASK_NOT_CANCELLABLE');
  assert.strictEqual(R.canCancelTask({ status: 'cancelled' }).code, 'EXPORT_TASK_NOT_CANCELLABLE');
});

test('SLA 配置: 默认 2/24/48/72/5 分; 递增约束/范围/布尔/扣分校验', () => {
  const d = R.defaultSlaConfig();
  assert.strictEqual(d.first_response_h, 2);
  assert.strictEqual(d.accept_h, 24);
  assert.strictEqual(d.escalate_h, 48);
  assert.strictEqual(d.close_h, 72);
  assert.strictEqual(d.overdue_remind, true);
  assert.strictEqual(d.penalty_score, 5);
  assert.strictEqual(R.validateSlaConfig({ accept_h: 12 }, d).ok, true);
  assert.strictEqual(R.validateSlaConfig({ first_response_h: 30 }, d).code, 'TICKET_SLA_BAD_FIELD');
  assert.strictEqual(R.validateSlaConfig({ close_h: 721 }, d).code, 'TICKET_SLA_BAD_FIELD');
  assert.strictEqual(R.validateSlaConfig({ accept_h: 0 }, d).code, 'TICKET_SLA_BAD_FIELD');
  assert.strictEqual(R.validateSlaConfig({ overdue_remind: 'yes' }, d).code, 'TICKET_SLA_BAD_FIELD');
  assert.strictEqual(R.validateSlaConfig({ penalty_score: 101 }, d).code, 'TICKET_SLA_BAD_FIELD');
  const v = R.validateSlaConfig({ accept_h: 12, escalate_h: 36, close_h: 60, penalty_score: 8 }, d);
  assert.strictEqual(v.fields.accept_h, 12);
  assert.strictEqual(v.fields.first_response_h, 2);
  assert.strictEqual(v.fields.penalty_score, 8);
});

test('computeTicketSla/ticketSlaState: 截止时间计算与 on_track/overdue/met/breached', () => {
  const created = NOW - 10 * HOUR;
  const sla = R.computeTicketSla({ created_at: created }, { version: 3 }, NOW);
  assert.strictEqual(sla.template_version, 3);
  assert.strictEqual(sla.first_response_due_at, created + 2 * HOUR);
  assert.strictEqual(sla.close_due_at, created + 72 * HOUR);
  assert.strictEqual(R.ticketSlaState({}, NOW).sla_state, 'on_track');
  const overdue = R.ticketSlaState({ ticket_status: 'assigned', sla }, NOW);
  assert.strictEqual(overdue.sla_state, 'overdue');
  assert.ok(overdue.breached_fields.indexOf('first_response') >= 0);
  const responded = R.ticketSlaState({ ticket_status: 'in_progress', sla: Object.assign({}, sla, { first_response_at: NOW, accepted_at: NOW }) }, NOW);
  assert.strictEqual(responded.sla_state, 'on_track');
  const met = R.ticketSlaState({ ticket_status: 'resolved', sla: Object.assign({}, sla, { first_response_at: created + HOUR, resolved_at: created + 5 * HOUR }) }, NOW);
  assert.strictEqual(met.sla_state, 'met');
  assert.strictEqual(met.overdue, false);
  const breached = R.ticketSlaState({ ticket_status: 'resolved', sla: Object.assign({}, sla, { first_response_at: created + 3 * HOUR, resolved_at: created + 5 * HOUR }) }, NOW);
  assert.strictEqual(breached.sla_state, 'breached');
  assert.ok(breached.breached_fields.indexOf('first_response') >= 0);
});

test('routeTicket/nextEscalationLevel: 初始路由 R_CS 校验与 SLA 挂载/单向升级序列', () => {
  const t = { _id: 'c1', created_at: NOW - HOUR };
  const bad = R.routeTicket({ ticket: t, region_id: '', assigned_org_id: 'ORG_1', now: NOW });
  assert.strictEqual(bad.code, 'TICKET_BAD_ROUTE');
  const badLv = R.routeTicket({ ticket: t, region_id: 'REG_A', assigned_org_id: 'ORG_1', routing_level: 'P_OPS', now: NOW });
  assert.strictEqual(badLv.code, 'TICKET_BAD_ROUTE');
  const ok = R.routeTicket({ ticket: t, region_id: 'REG_A', assigned_org_id: 'ORG_1', city_code: 'REG_A', assignee_account: 'cs_a', sla_cfg: { version: 2 }, now: NOW, operator: 'ops1', role: 'P_OPS', note: '按区域路由' });
  assert.strictEqual(ok.ok, true);
  assert.strictEqual(ok.patch.routing_level, 'R_CS');
  assert.strictEqual(ok.patch.ticket_status, 'assigned');
  assert.strictEqual(ok.patch.sla.first_response_due_at, t.created_at + 2 * HOUR);
  assert.strictEqual(ok.history.op, 'route');
  assert.strictEqual(R.routeTicket({ ticket: Object.assign({}, t, { routing_level: 'R_CS' }), region_id: 'REG_A', assigned_org_id: 'ORG_1', now: NOW }).code, 'TICKET_ALREADY_ROUTED');
  assert.strictEqual(R.nextEscalationLevel('R_CS'), 'R_ADMIN');
  assert.strictEqual(R.nextEscalationLevel('R_ADMIN'), 'P_OPS');
  assert.strictEqual(R.nextEscalationLevel('P_OPS'), '');
  assert.strictEqual(R.nextEscalationLevel('bogus'), '');
});

test('validateTicketOp: assign/accept/respond/escalate/resolve 全路径与拒绝分支', () => {
  const routed = { _id: 'c1', routing_level: 'R_CS', ticket_status: 'assigned', created_at: NOW - HOUR, sla: { first_response_due_at: NOW - HOUR, close_due_at: NOW + 70 * HOUR, first_response_at: null, accepted_at: null } };
  assert.strictEqual(R.validateTicketOp({ ticket: { _id: 'u' }, op: 'assign', now: NOW }).code, 'TICKET_NOT_ROUTED');
  assert.strictEqual(R.validateTicketOp({ ticket: routed, op: 'bogus', now: NOW }).code, 'TICKET_BAD_OP');
  assert.strictEqual(R.validateTicketOp({ ticket: routed, op: 'assign', assignee_account: '', now: NOW }).code, 'TICKET_BAD_OP');
  assert.strictEqual(R.validateTicketOp({ ticket: routed, op: 'assign', assignee_account: 'cs_b', routing_level: 'P_OPS', now: NOW }).ok, true);
  const lvBad = R.validateTicketOp({ ticket: Object.assign({}, routed, { routing_level: 'R_ADMIN' }), op: 'assign', assignee_account: 'cs_b', routing_level: 'R_CS', now: NOW });
  assert.strictEqual(lvBad.code, 'TICKET_BAD_OP');
  const resp = R.validateTicketOp({ ticket: routed, op: 'respond', now: NOW, operator: 'cs_a' });
  assert.strictEqual(resp.ok, true);
  assert.strictEqual(resp.patch.ticket_status, 'in_progress');
  assert.strictEqual(resp.patch.sla.first_response_at, NOW);
  assert.strictEqual(resp.patch.sla.accepted_at, NOW);
  const esc = R.validateTicketOp({ ticket: routed, op: 'escalate', now: NOW });
  assert.strictEqual(esc.patch.routing_level, 'R_ADMIN');
  assert.strictEqual(esc.patch.ticket_status, 'escalated');
  assert.strictEqual(esc.patch.escalation_count, 1);
  assert.strictEqual(R.validateTicketOp({ ticket: Object.assign({}, routed, { routing_level: 'P_OPS' }), op: 'escalate', now: NOW }).code, 'TICKET_ESCALATE_MAX');
  const resolved = R.validateTicketOp({ ticket: routed, op: 'resolve', now: NOW });
  assert.strictEqual(resolved.patch.ticket_status, 'resolved');
  assert.strictEqual(resolved.patch.sla.resolved_at, NOW);
  assert.strictEqual(R.validateTicketOp({ ticket: Object.assign({}, routed, { ticket_status: 'resolved' }), op: 'accept', now: NOW }).code, 'TICKET_ALREADY_CLOSED');
  const acc = R.validateTicketOp({ ticket: routed, op: 'accept', now: NOW });
  assert.strictEqual(acc.patch.sla.accepted_at, NOW);
  assert.strictEqual(acc.patch.ticket_status, 'in_progress');
});

test('projectTicketForView/maskOpenid: openid 脱敏与 SLA 超时投影', () => {
  assert.strictEqual(R.maskOpenid('oABCDEFGH1234567890'), 'oABC****7890');
  assert.strictEqual(R.maskOpenid('short'), '****');
  assert.strictEqual(R.maskOpenid(''), '');
  const v = R.projectTicketForView({
    _id: 'c1', order_id: 'o1', order_no: 'ORD-1', status: 'pending', ticket_status: 'assigned',
    region_id: 'REG_A', assigned_org_id: 'ORG_1', routing_level: 'R_CS', assigned_account: 'cs_a',
    initiator_openid: 'openid_user_123456', target_openid: 'openid_prov_987654', reason: '服务态度',
    created_at: NOW - 10 * HOUR, sla: { first_response_due_at: NOW - 8 * HOUR, close_due_at: NOW + 62 * HOUR, first_response_at: null, accepted_at: null },
    ticket_history: [{ op: 'route' }]
  }, { now: NOW });
  assert.strictEqual(v.initiator_openid_mask, 'open****3456');
  assert.strictEqual(v.target_openid_mask, 'open****7654');
  assert.strictEqual(v.overdue, true);
  assert.strictEqual(v.sla_state, 'overdue');
  assert.strictEqual(v.initiator_openid, undefined);
  assert.strictEqual(v.ticket_history.length, 1);
});

test('导出 CSV/对象路径: BOM+水印/模拟标记注释行/字段转义/对象序列化/缺列空值/UTC+8 日期分桶', () => {
  assert.strictEqual(R.csvCell(null), '');
  assert.strictEqual(R.csvCell(undefined), '');
  assert.strictEqual(R.csvCell(12), '12');
  assert.strictEqual(R.csvCell('a,b'), '"a,b"');
  assert.strictEqual(R.csvCell('he said "hi"'), '"he said ""hi"""');
  assert.strictEqual(R.csvCell('line1\nline2'), '"line1\nline2"');
  assert.strictEqual(R.csvCell({ a: 1 }), '"{""a"":1}"');

  const csv = R.buildExportCsv({
    rows: [{ ledger_id: 'l1', amount_fen: 100, note: 'a,b' }, { ledger_id: 'l2', extra: { x: 2 } }],
    fields: ['ledger_id', 'amount_fen', 'note', 'extra'],
    watermark: '区域联营演练导出 水印-1',
    taskId: 'EXP_TEST_1',
    simulateFlag: true
  });
  assert.strictEqual(csv.charCodeAt(0), 0xFEFF);
  assert.ok(csv.indexOf('\r\n') > 0);
  const lines = csv.slice(1).split('\r\n');
  assert.strictEqual(lines[0], '# 区域联营演练导出 水印-1');
  assert.strictEqual(lines[1], '# task_id=EXP_TEST_1; simulate_flag=true');
  assert.strictEqual(lines[2], 'ledger_id,amount_fen,note,extra');
  assert.strictEqual(lines[3], 'l1,100,"a,b",');
  assert.strictEqual(lines[4], 'l2,,,"{""x"":2}"');
  assert.strictEqual(lines[5], '');

  const inferred = R.buildExportCsv({ rows: [{ b: 2 }, { a: 1 }], fields: [], taskId: 'T', simulateFlag: false });
  const infLines = inferred.slice(1).split('\r\n');
  assert.strictEqual(infLines[0], '# ' + R.EXPORT_WATERMARK);
  assert.strictEqual(infLines[1], '# task_id=T; simulate_flag=false');
  assert.strictEqual(infLines[2], 'b,a');
  assert.strictEqual(infLines[3], '2,');
  assert.strictEqual(infLines[4], ',1');

  // UTC+8 日期分桶: 2027-01-01 16:30Z = 2027-01-02 00:30 +08
  const boundary = Date.UTC(2027, 0, 1, 16, 30, 0);
  assert.strictEqual(R.exportObjectPath('EXP/A B', boundary), 'region_exports/20270102/EXP_A_B.csv');
  assert.strictEqual(R.exportObjectPath('', boundary), 'region_exports/20270102/task.csv');
  assert.strictEqual(R.exportObjectPath('EXP_1', Date.UTC(2027, 0, 1, 15, 59, 59)), 'region_exports/20270101/EXP_1.csv');
});
