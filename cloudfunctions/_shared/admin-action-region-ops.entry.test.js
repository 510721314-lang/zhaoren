// admin-action 入口契约测试 · TP-7 区域联营看板/导出/工单(看板聚合/数据策略版本化/导出审批链+频控+下载令牌/工单路由+SLA)
// 只增不改：拦截 wx-server-sdk，断言「event 输入 → 返回 code / 存储写入」契约，零运行时改动。
const test = require('node:test');
const assert = require('node:assert');
const Module = require('module');
const { makeSdk } = require('./_mock_sdk');
const { resolveScope, canScopeAccess } = require('./admin_scope');

let activeSdk = null;
const origLoad = Module._load;
Module._load = function (request, parent, isMain) {
  if (request === 'wx-server-sdk') return activeSdk;
  return origLoad.apply(this, arguments);
};
function loadIndex(sdk) {
  activeSdk = sdk;
  for (const f of ['../admin-action/index.js', '../admin-action/openid.js', '../admin-action/logger.js']) {
    delete require.cache[require.resolve(f)];
  }
  return require('../admin-action/index.js');
}

const ADMIN = 'o_admin_1';
const REG_A = 'REGION_TEST_A';
const REG_B = 'REGION_TEST_B';
const HOUR = 3600000;
const DAY = 86400000;
const NOW = Date.now();

function acc(id, account, fields) {
  return Object.assign({ _id: id, account, status: 'active', is_deleted: false, role: '' }, fields);
}
function sess(id, account) { return { _id: id, account, expires_at: NOW + 3600e3, is_deleted: false }; }
function fixtureOrg(id, orgId, city) {
  return {
    _id: id, org_id: orgId, name: '测试合作方' + orgId, service_city_codes: [city],
    contract_no: 'FIX-' + orgId, contract_party: '测试主体', after_sales_party: '测试主体', compensation_party: '测试主体',
    unified_social_credit_code: 'TEST-FIXTURE-NO-REAL-ENTITY', legal_rep: '测试（夹具）', contact: 'TEST-FIXTURE',
    settlement_account: 'TEST-FIXTURE', invoice_profile: 'platform', dpa_signed: false, dpa_signed_at: null,
    deposit_required: false, deposit_fen: 0, insurance_required: false, qualification_required: [],
    training_cert_required: false, qualification_status: 'approved', status: 'active',
    started_at: NOW - 1000, ended_at: null, created_at: NOW - 1000, updated_at: NOW - 1000, is_test: true
  };
}
function makeStore() {
  return {
    admin_config: { global: { env: 'dev', admin_openids: [ADMIN], dev_until: NOW + 7200e3, phone_aes_key: 'a'.repeat(64) } },
    admin_accounts: {
      a_ops1: acc('a_ops1', 'ops1', { scope_role: 'P_OPS' }),
      a_ops2: acc('a_ops2', 'ops2', { scope_role: 'P_OPS' }),
      a_audit: acc('a_audit', 'audit1', { scope_role: 'P_AUDIT' }),
      a_fin: acc('a_fin', 'fin1', { scope_role: 'P_FINANCE' }),
      a_super: acc('a_super', 'super1', { scope_role: 'P_SUPER' }),
      a_radm: acc('a_radm', 'radm1', { scope_role: 'R_ADMIN', org_id: 'ORG_TEST_1', region_ids: [REG_A] }),
      a_radm2: acc('a_radm2', 'radm2', { scope_role: 'R_ADMIN', org_id: 'ORG_TEST_2', region_ids: [REG_B] }),
      a_rops: acc('a_rops', 'rops1', { scope_role: 'R_OPS', org_id: 'ORG_TEST_1', region_ids: [REG_A] }),
      a_rfin: acc('a_rfin', 'rfin1', { scope_role: 'R_FINANCE', org_id: 'ORG_TEST_1', region_ids: [REG_A] }),
      a_rrev: acc('a_rrev', 'rrev1', { scope_role: 'R_REVIEW', org_id: 'ORG_TEST_1', region_ids: [REG_A] }),
      a_rcs: acc('a_rcs', 'rcs1', { scope_role: 'R_CS', org_id: 'ORG_TEST_1', region_ids: [REG_A] }),
      a_rcs2: acc('a_rcs2', 'rcs2', { scope_role: 'R_CS', org_id: 'ORG_TEST_2', region_ids: [REG_B] })
    },
    admin_web_sessions: {
      tok_ops1: sess('tok_ops1', 'ops1'), tok_ops2: sess('tok_ops2', 'ops2'), tok_audit: sess('tok_audit', 'audit1'),
      tok_fin: sess('tok_fin', 'fin1'), tok_super: sess('tok_super', 'super1'),
      tok_radm: sess('tok_radm', 'radm1'), tok_radm2: sess('tok_radm2', 'radm2'), tok_rops: sess('tok_rops', 'rops1'),
      tok_rfin: sess('tok_rfin', 'rfin1'), tok_rrev: sess('tok_rrev', 'rrev1'),
      tok_rcs: sess('tok_rcs', 'rcs1'), tok_rcs2: sess('tok_rcs2', 'rcs2')
    },
    partner_org: {
      fx_org_1: fixtureOrg('fx_org_1', 'ORG_TEST_1', REG_A),
      fx_org_2: fixtureOrg('fx_org_2', 'ORG_TEST_2', REG_B)
    },
    partner_qualification: {
      q1: { _id: 'q1', qual_id: 'q1', org_id: 'ORG_TEST_1', region_id: REG_A, type: 'license', cert_no_enc: 'deadbeef', cert_no_mask: 'LIC****0001', valid_from: NOW - 1000, valid_to: NOW + 30 * DAY, status: 'approved', is_deleted: false }
    },
    region_org_binding: {
      fx_binding_a: { _id: 'fx_binding_a', binding_id: 'BIND_TEST_A', region_id: REG_A, org_id: 'ORG_TEST_1', status: 'active', priority: 1, weight: 1, capacity_quota: 10, quota_used: 4, created_at: NOW - 1000, is_deleted: false },
      fx_binding_b: { _id: 'fx_binding_b', binding_id: 'BIND_TEST_B', region_id: REG_B, org_id: 'ORG_TEST_2', status: 'active', priority: 1, weight: 1, capacity_quota: 20, quota_used: 5, created_at: NOW - 1000, is_deleted: false }
    },
    demand: {
      d1: { _id: 'd1', region_id: REG_A, org_id: 'ORG_TEST_1', status: 'open', created_at: NOW - 1000, is_deleted: false },
      d2: { _id: 'd2', region_id: REG_A, status: 'taken', created_at: NOW - 2000, is_deleted: false },
      d3: { _id: 'd3', region_id: REG_B, org_id: 'ORG_TEST_2', status: 'open', created_at: NOW - 3000, is_deleted: false }
    },
    order_main: {
      o1: { _id: 'o1', order_no: 'ORD-1', region_id: REG_A, org_id: 'ORG_TEST_1', status: 'S9', total_fen: 10000, city_code: REG_A, created_at: NOW - 1000, is_deleted: false },
      o2: { _id: 'o2', order_no: 'ORD-2', region_id: REG_A, org_id: 'ORG_TEST_1', status: 'S6', total_fen: 5000, city_code: REG_A, created_at: NOW - 2000, is_deleted: false },
      o3: { _id: 'o3', order_no: 'ORD-3', region_id: REG_B, org_id: 'ORG_TEST_2', status: 'S9', total_fen: 7000, city_code: REG_B, created_at: NOW - 3000, is_deleted: false }
    },
    settlement_ledger: {
      l1: { _id: 'l1', ledger_id: 'l1', order_id: 'o1', order_no: 'ORD-1', region_id: REG_A, org_id: 'ORG_TEST_1', biz_type: 'platform_fee', direction: 'credit', amount_fen: 1000, occurred_at: NOW - 1000, created_at: NOW - 1000, status: 'settled_mock', is_deleted: false },
      l2: { _id: 'l2', ledger_id: 'l2', order_id: 'o1', order_no: 'ORD-1', region_id: REG_A, org_id: 'ORG_TEST_1', biz_type: 'partner_share', direction: 'credit', amount_fen: 2000, occurred_at: NOW - 1000, created_at: NOW - 1000, status: 'settled_mock', is_deleted: false },
      l3: { _id: 'l3', ledger_id: 'l3', order_id: 'o2', order_no: 'ORD-2', region_id: REG_A, org_id: 'ORG_TEST_1', biz_type: 'penalty', direction: 'debit', amount_fen: 300, occurred_at: NOW - 2000, created_at: NOW - 2000, status: 'settled_mock', is_deleted: false },
      l4: { _id: 'l4', ledger_id: 'l4', order_id: 'o3', order_no: 'ORD-3', region_id: REG_B, org_id: 'ORG_TEST_2', biz_type: 'platform_fee', direction: 'credit', amount_fen: 500, occurred_at: NOW - 3000, created_at: NOW - 3000, status: 'settled_mock', is_deleted: false }
    },
    settlement_statement: {
      st1: { _id: 'st1', statement_id: 'st1', statement_no: 'ST-1', statement_type: 'partner', region_id: REG_A, org_id: 'ORG_TEST_1', status: 'draft', period_start: 0, period_end: NOW, platform_fee_fen: 100, partner_share_fen: 200, payable_fen: 200, created_at: NOW - 1000, updated_at: NOW - 1000, is_deleted: false },
      st2: { _id: 'st2', statement_id: 'st2', statement_no: 'ST-2', statement_type: 'partner', region_id: REG_B, org_id: 'ORG_TEST_2', status: 'draft', platform_fee_fen: 50, partner_share_fen: 60, payable_fen: 60, created_at: NOW - 2000, updated_at: NOW - 2000, is_deleted: false }
    },
    complaint: {
      c1: {
        _id: 'c1', order_id: 'o1', order_no: 'ORD-1', initiator_openid: 'openid_user_123456', target_openid: 'openid_prov_987654',
        reason: '服务态度问题', status: 'pending', created_at: NOW - 10 * HOUR, updated_at: NOW - 10 * HOUR, is_deleted: false
      },
      c2: {
        _id: 'c2', order_id: 'o3', order_no: 'ORD-3', initiator_openid: 'openid_user_223344', target_openid: 'openid_prov_887766',
        reason: '其他区域投诉', status: 'pending', region_id: REG_B, assigned_org_id: 'ORG_TEST_2', routing_level: 'R_CS',
        ticket_status: 'assigned', created_at: NOW - 1000, updated_at: NOW - 1000, is_deleted: false
      },
      c3: {
        _id: 'c3', order_id: 'o2', order_no: 'ORD-2', initiator_openid: 'openid_c3_user', target_openid: 'openid_c3_prov',
        reason: '本区待处理', status: 'pending', region_id: REG_A, assigned_org_id: 'ORG_TEST_1', routing_level: 'R_CS',
        ticket_status: 'assigned', created_at: NOW - 1000, updated_at: NOW - 1000,
        sla: { first_response_due_at: NOW + HOUR, accept_due_at: NOW + 20 * HOUR, close_due_at: NOW + 60 * HOUR, first_response_at: null, accepted_at: null }, is_deleted: false
      }
    },
    region_data_policy: {}, export_task: {}
  };
}
function boot(store, opts) {
  const sdk = makeSdk(Object.assign({ openid: '', store, addWritesBack: true, docUpdateWritesBack: true, countFromStore: true }, opts || {}));
  const { main } = loadIndex(sdk);
  return { sdk, main };
}
function call(main, token, action, payload) {
  return main(Object.assign({ action, mock_openid: ADMIN, __admin_token: token }, payload || {}), {});
}
async function enableRegionExport(main, token, orgId, roleScope) {
  const r = await call(main, token, 'data_policy_set', { org_id: orgId, role_scope: roleScope, policy: { export_allowed: true }, reason: '开通区域导出(演练)' });
  assert.strictEqual(r.ok, true, 'enable policy: ' + r.msg);
  return r;
}
async function signDpa(main, token, orgId) {
  const r = await call(main, token, 'partner_contract_set', { org_id: orgId, dpa_signed: true, reason: '完成 DPA 签署' });
  assert.strictEqual(r.ok, true, 'sign dpa: ' + r.msg);
  return r;
}

// ───────── 1. 放行表 ─────────
test('TP-7 放行表: 看板/策略/导出/工单按矩阵登记(区域导出受能力+策略+审批链约束)', () => {
  const ops = resolveScope({ scope_role: 'P_OPS' });
  assert.strictEqual(canScopeAccess(ops, 'region_dashboard'), true);
  assert.strictEqual(canScopeAccess(ops, 'region_timer_status'), true);
  assert.strictEqual(canScopeAccess(ops, 'data_policy_set'), true);
  assert.strictEqual(canScopeAccess(ops, 'export_approve'), true);
  assert.strictEqual(canScopeAccess(ops, 'ticket_sla_set'), true);
  const fin = resolveScope({ scope_role: 'P_FINANCE' });
  assert.strictEqual(canScopeAccess(fin, 'export_approve'), true);
  assert.strictEqual(canScopeAccess(fin, 'data_policy_set'), false);
  assert.strictEqual(canScopeAccess(fin, 'region_dashboard'), false);
  const audit = resolveScope({ scope_role: 'P_AUDIT' });
  assert.strictEqual(canScopeAccess(audit, 'export_task_download'), true);
  assert.strictEqual(canScopeAccess(audit, 'export_approve'), false);
  const radm = resolveScope({ scope_role: 'R_ADMIN', org_id: 'ORG_TEST_1', region_ids: [REG_A] });
  assert.strictEqual(canScopeAccess(radm, 'region_dashboard'), true);
  assert.strictEqual(canScopeAccess(radm, 'export_task_create'), true);
  assert.strictEqual(canScopeAccess(radm, 'export_approve'), false);
  assert.strictEqual(canScopeAccess(radm, 'data_policy_set'), false);
  assert.strictEqual(canScopeAccess(radm, 'ticket_route'), true);
  const rcs = resolveScope({ scope_role: 'R_CS', org_id: 'ORG_TEST_1', region_ids: [REG_A] });
  assert.strictEqual(canScopeAccess(rcs, 'ticket_route'), true);
  assert.strictEqual(canScopeAccess(rcs, 'ticket_list'), true);
  assert.strictEqual(canScopeAccess(rcs, 'export_task_create'), false);
  assert.strictEqual(canScopeAccess(rcs, 'region_timer_status'), false);
  const rrev = resolveScope({ scope_role: 'R_REVIEW', org_id: 'ORG_TEST_1', region_ids: [REG_A] });
  assert.strictEqual(canScopeAccess(rrev, 'region_dashboard'), true);
  assert.strictEqual(canScopeAccess(rrev, 'export_task_create'), false);
  assert.strictEqual(canScopeAccess(rrev, 'ticket_route'), false);
});

// ───────── 2. 看板 ─────────
test('区域看板: 平台全量/区域按 scope 隔离/跨区拒绝/窗口约束', async () => {
  const store = makeStore();
  const { main } = boot(store);
  const d0 = await call(main, null, 'region_dashboard', {});
  assert.strictEqual(d0.ok, false);
  assert.strictEqual(d0.code, 'scope_fail_closed');
  const WIN = { start_at: NOW - 30 * DAY, end_at: NOW + DAY };
  const r1 = await call(main, 'tok_radm', 'region_dashboard', WIN);
  assert.strictEqual(r1.ok, true, r1.msg);
  assert.strictEqual(r1.data.scope, 'region');
  const m1 = r1.data.metrics;
  assert.strictEqual(m1.demand_total, 2);
  assert.strictEqual(m1.demand_active, 1);
  assert.strictEqual(m1.order_total, 2);
  assert.strictEqual(m1.order_completed, 1);
  assert.strictEqual(m1.order_completed_rate_bp, 5000);
  assert.strictEqual(m1.order_cancelled, 1);
  assert.strictEqual(m1.gmv_fen, 10000);
  assert.strictEqual(m1.deal_rate_bp, 10000);
  assert.strictEqual(m1.ledger.rows, 3);
  assert.strictEqual(m1.ledger.platform_fee_fen, 1000);
  assert.strictEqual(m1.ledger.partner_share_fen, 2000);
  assert.strictEqual(m1.ledger.penalty_fen, 300);
  assert.strictEqual(m1.supply.capacity_quota, 10);
  assert.strictEqual(m1.supply.quota_used, 4);
  assert.strictEqual(m1.supply.saturation_bp, 4000);
  assert.strictEqual(m1.ticket.total, 1);
  assert.strictEqual(m1.ticket.overdue, 0);
  const r2 = await call(main, 'tok_radm2', 'region_dashboard', WIN);
  assert.strictEqual(r2.data.metrics.demand_total, 1);
  assert.strictEqual(r2.data.metrics.gmv_fen, 7000);
  assert.strictEqual(r2.data.metrics.ledger.rows, 1);
  const r3 = await call(main, 'tok_radm', 'region_dashboard', Object.assign({ region_id: REG_B }, WIN));
  assert.strictEqual(r3.ok, false);
  assert.strictEqual(r3.code, 'CROSS_REGION_FORBIDDEN');
  const r4 = await call(main, 'tok_ops1', 'region_dashboard', WIN);
  assert.strictEqual(r4.ok, true, r4.msg);
  assert.strictEqual(r4.data.scope, 'platform');
  const m4 = r4.data.metrics;
  assert.strictEqual(m4.demand_total, 3);
  assert.strictEqual(m4.order_total, 3);
  assert.strictEqual(m4.order_completed, 2);
  assert.strictEqual(m4.gmv_fen, 17000);
  assert.strictEqual(m4.ledger.rows, 4);
  assert.strictEqual(m4.ledger.platform_fee_fen, 1500);
  assert.strictEqual(m4.supply.capacity_quota, 30);
  assert.strictEqual(m4.ticket.total, 3);
  const r5 = await call(main, 'tok_ops1', 'region_dashboard', { start_at: 0, end_at: NOW });
  assert.strictEqual(r5.ok, false);
  assert.strictEqual(r5.code, 'DASHBOARD_BAD_FILTER');
});

// ───────── 2b. P0-L9 区域定时器只读健康巡检（admin-web 健康卡） ─────────
test('region_timer_status: 只读返回配置/心跳状态(无 PII)、无作用域 fail-closed、非看板角色拒绝且零写库', async () => {
  const store = makeStore();
  store.admin_config.region_timer = {
    _id: 'region_timer', version: 11, is_deleted: false,
    config: {
      enabled: true, dry_run: false,
      regions: { REGION_TEST_A: { enabled: true }, REGION_TEST_B: { enabled: true }, region_default: { enabled: true } },
      tasks: { reconcile: true, expire_remind: true, cleanup: true, quota_alert: true }
    }
  };
  store.admin_config.region_timer_state = {
    _id: 'region_timer_state', heartbeat_at: NOW - 60000, last_run_at: NOW - 60000, last_status: 'ok',
    last_summary: { regions_processed: 3, alerts: 0, errors: 0, retries: { processed: 0, recovered: 0, requeued: 0, dead: 0, dropped: 0 } },
    retry_queue: [], is_deleted: false
  };
  const { sdk, main } = boot(store);
  const d0 = await call(main, null, 'region_timer_status', {});
  assert.strictEqual(d0.ok, false);
  assert.strictEqual(d0.code, 'scope_fail_closed');
  const r = await call(main, 'tok_radm', 'region_timer_status', {});
  assert.strictEqual(r.ok, true, r.msg);
  assert.strictEqual(r.data.config.version, 11);
  assert.strictEqual(r.data.config.enabled, true);
  assert.strictEqual(r.data.config.dry_run, false);
  // 作用域隔离：R_ADMIN 仅见自身 REG_A，不暴露其他灰度区
  assert.deepStrictEqual(r.data.config.gray_regions, ['REGION_TEST_A']);
  assert.strictEqual(r.data.config.scope_limited, true);
  const rB = await call(main, 'tok_radm2', 'region_timer_status', {});
  assert.strictEqual(rB.ok, true, rB.msg);
  assert.deepStrictEqual(rB.data.config.gray_regions, ['REGION_TEST_B']);
  // 平台看板角色 P_OPS 可见全部启用区域
  const rp = await call(main, 'tok_ops1', 'region_timer_status', {});
  assert.strictEqual(rp.ok, true, rp.msg);
  assert.deepStrictEqual(rp.data.config.gray_regions, ['REGION_TEST_A', 'REGION_TEST_B', 'region_default']);
  assert.strictEqual(rp.data.config.scope_limited, false);
  assert.strictEqual(r.data.config.tasks.quota_alert, true);
  assert.strictEqual(r.data.health.ok, true);
  assert.deepStrictEqual(r.data.health.warnings, []);
  assert.strictEqual(r.data.health.checks.heartbeat_fresh, true);
  assert.strictEqual(r.data.health.checks.no_run_drift, true);
  assert.ok(r.data.health.heartbeat_age_ms >= 0);
  assert.strictEqual(r.data.state.last_status, 'ok');
  assert.strictEqual(r.data.state.retry_queue_len, 0);
  assert.strictEqual(r.data.state.last_summary.errors, 0);
  assert.strictEqual((sdk.writes.admin_config || []).length, 0);
  assert.strictEqual((sdk.writes.platform_event || []).length, 0);
  const rForbid = await call(main, 'tok_rcs', 'region_timer_status', {});
  assert.strictEqual(rForbid.ok, false);
  assert.strictEqual(rForbid.code, 'scope_forbidden');
});

test('region_timer_status: 服务端健康判定——心跳超时/状态失败/错误/死信/重试队列均标记异常', async () => {
  const store = makeStore();
  store.admin_config.region_timer = {
    _id: 'region_timer', version: 11, is_deleted: false,
    config: { enabled: true, dry_run: false, regions: { REGION_TEST_A: { enabled: true } }, tasks: {} }
  };
  store.admin_config.region_timer_state = {
    _id: 'region_timer_state', heartbeat_at: NOW - 2 * HOUR, last_run_at: NOW - 2 * HOUR - 1, last_status: 'failed',
    last_summary: { regions_processed: 1, alerts: 1, errors: 2, retries: { processed: 1, recovered: 0, requeued: 1, dead: 1, dropped: 1 } },
    retry_queue: [{ region_id: 'REGION_TEST_A' }], is_deleted: false
  };
  const { main } = boot(store);
  const r = await call(main, 'tok_ops1', 'region_timer_status', {});
  assert.strictEqual(r.ok, true, r.msg);
  assert.strictEqual(r.data.health.ok, false);
  assert.ok(r.data.health.warnings.includes('retries_requeued:1'));
  assert.ok(r.data.health.heartbeat_age_ms >= 2 * HOUR && r.data.health.heartbeat_age_ms < 2 * HOUR + 60000);
  assert.strictEqual(r.data.health.checks.heartbeat_fresh, false);
  assert.strictEqual(r.data.health.checks.no_run_drift, false);
  assert.strictEqual(r.data.health.checks.last_status_ok, false);
  assert.strictEqual(r.data.health.checks.no_errors, false);
  assert.strictEqual(r.data.health.checks.no_retry_queue, false);
  assert.strictEqual(r.data.health.checks.retries_no_dead, false);
  assert.strictEqual(r.data.health.checks.retries_no_dropped, false);
});

// ───────── 3. 工单路由/SLA/升级/作用域 ─────────
test('工单路由与 SLA: 路由→首响→升级 R_CS→R_ADMIN→P_OPS→结单(超时判定)+跨区/降级/越权拒绝+脱敏', async () => {
  const store = makeStore();
  const { sdk, main } = boot(store);
  const r1 = await call(main, 'tok_ops1', 'ticket_route', { ticket_id: 'c1', op: 'route', region_id: REG_A, assigned_org_id: 'ORG_TEST_1', city_code: REG_A, assignee_account: 'cs_a', note: '按区域路由' });
  assert.strictEqual(r1.ok, true, r1.msg);
  assert.strictEqual(r1.data.ticket.routing_level, 'R_CS');
  assert.strictEqual(r1.data.ticket.ticket_status, 'assigned');
  assert.strictEqual(r1.data.ticket.assigned_org_id, 'ORG_TEST_1');
  assert.strictEqual(r1.data.ticket.initiator_openid_mask, 'open****3456');
  assert.strictEqual(r1.data.ticket.initiator_openid, undefined);
  assert.strictEqual(r1.data.ticket.overdue, true);
  assert.strictEqual(r1.data.sla_state, 'overdue');
  const sl = store.complaint.c1.sla;
  assert.strictEqual(sl.first_response_due_at, (NOW - 10 * HOUR) + 2 * HOUR);
  assert.strictEqual(sl.close_due_at, (NOW - 10 * HOUR) + 72 * HOUR);
  assert.strictEqual(store.complaint.c1.routing_level, 'R_CS');
  const rr = await call(main, 'tok_ops1', 'ticket_route', { ticket_id: 'c1', op: 'route', region_id: REG_A, assigned_org_id: 'ORG_TEST_1' });
  assert.strictEqual(rr.code, 'TICKET_ALREADY_ROUTED');
  const nf = await call(main, 'tok_ops1', 'ticket_route', { ticket_id: 'nope', op: 'route', region_id: REG_A, assigned_org_id: 'ORG_TEST_1' });
  assert.strictEqual(nf.code, 'TICKET_NOT_FOUND');
  const resp = await call(main, 'tok_radm', 'ticket_route', { ticket_id: 'c1', op: 'respond', note: '已首响' });
  assert.strictEqual(resp.ok, true, resp.msg);
  assert.strictEqual(resp.data.ticket.ticket_status, 'in_progress');
  assert.strictEqual(resp.data.ticket.sla_state, 'on_track');
  assert.ok(resp.data.ticket.sla.first_response_at > 0);
  const esc1 = await call(main, 'tok_rcs', 'ticket_route', { ticket_id: 'c1', op: 'escalate', note: '客服升级' });
  assert.strictEqual(esc1.ok, true, esc1.msg);
  assert.strictEqual(esc1.data.ticket.routing_level, 'R_ADMIN');
  assert.strictEqual(esc1.data.ticket.ticket_status, 'escalated');
  assert.strictEqual(esc1.data.ticket.escalation_count, 1);
  const esc2 = await call(main, 'tok_radm', 'ticket_route', { ticket_id: 'c1', op: 'escalate', note: '区域管理员升级平台' });
  assert.strictEqual(esc2.ok, true, esc2.msg);
  assert.strictEqual(esc2.data.ticket.routing_level, 'P_OPS');
  assert.strictEqual(esc2.data.ticket.escalation_count, 2);
  const esc3 = await call(main, 'tok_ops1', 'ticket_route', { ticket_id: 'c1', op: 'escalate' });
  assert.strictEqual(esc3.code, 'TICKET_ESCALATE_MAX');
  const down = await call(main, 'tok_ops1', 'ticket_route', { ticket_id: 'c1', op: 'assign', assignee_account: 'cs_b', routing_level: 'R_CS' });
  assert.strictEqual(down.code, 'TICKET_BAD_OP');
  const rsv = await call(main, 'tok_ops1', 'ticket_route', { ticket_id: 'c1', op: 'resolve', note: '已结单' });
  assert.strictEqual(rsv.ok, true, rsv.msg);
  assert.strictEqual(rsv.data.ticket.ticket_status, 'resolved');
  assert.strictEqual(rsv.data.ticket.sla_state, 'breached');
  assert.ok(rsv.data.ticket.breached_fields.indexOf('first_response') >= 0);
  const closed = await call(main, 'tok_ops1', 'ticket_route', { ticket_id: 'c1', op: 'accept' });
  assert.strictEqual(closed.code, 'TICKET_ALREADY_CLOSED');
  const cross = await call(main, 'tok_radm', 'ticket_route', { ticket_id: 'c2', op: 'assign', assignee_account: 'x' });
  assert.strictEqual(cross.code, 'CROSS_REGION_FORBIDDEN');
  const rev = await call(main, 'tok_rrev', 'ticket_route', { ticket_id: 'c1', op: 'respond' });
  assert.strictEqual(rev.code, 'scope_forbidden');

  const l1 = await call(main, 'tok_rcs', 'ticket_list', {});
  assert.strictEqual(l1.ok, true, l1.msg);
  assert.deepStrictEqual(l1.data.list.map((t) => t.ticket_id).sort(), ['c1', 'c3']);
  assert.strictEqual(l1.data.summary.total, 2);
  assert.strictEqual(l1.data.summary.by_level.R_CS, 1);
  const l2 = await call(main, 'tok_radm2', 'ticket_list', {});
  assert.deepStrictEqual(l2.data.list.map((t) => t.ticket_id), ['c2']);
  const l3 = await call(main, 'tok_ops1', 'ticket_list', { overdue_only: true });
  assert.strictEqual(l3.ok, true);
  assert.strictEqual(l3.data.total, 1);
  assert.strictEqual(l3.data.list[0].ticket_id, 'c1');
  const l4 = await call(main, 'tok_ops1', 'ticket_list', { routing_level: 'R_CS' });
  assert.strictEqual(l4.data.total, 2);
  const evts = (sdk.writes.platform_event || []).filter((e) => e.data && e.data.type === 'region_ticket_route');
  assert.strictEqual(evts.length, 5);
  assert.strictEqual(evts[0].data.payload.op, 'route');
  assert.strictEqual(evts[0].data.payload.change_before.ticket_status, 'new');
  assert.strictEqual(evts[0].data.payload.change_after.ticket_status, 'assigned');
});

// ───────── 4. SLA 模板配置 ─────────
test('工单 SLA 配置: 默认模板可读/平台可配版本化+审计/非法顺序拒绝/路由按新模板挂载', async () => {
  const store = makeStore();
  store.complaint.c_fresh = { _id: 'c_fresh', order_id: 'o9', order_no: 'ORD-9', initiator_openid: 'openid_fresh_123', status: 'pending', created_at: NOW, updated_at: NOW, is_deleted: false };
  const { sdk, main } = boot(store);
  const g0 = await call(main, 'tok_radm', 'ticket_sla_get', {});
  assert.strictEqual(g0.ok, true, g0.msg);
  assert.strictEqual(g0.data.version, 0);
  assert.strictEqual(g0.data.is_default, true);
  assert.strictEqual(g0.data.config.accept_h, 24);
  const bad = await call(main, 'tok_ops1', 'ticket_sla_set', { config: { first_response_h: 30 }, reason: '非法顺序' });
  assert.strictEqual(bad.ok, false);
  assert.strictEqual(bad.code, 'TICKET_SLA_BAD_FIELD');
  const noReason = await call(main, 'tok_ops1', 'ticket_sla_set', { config: { accept_h: 12 } });
  assert.strictEqual(noReason.code, 'TICKET_SLA_REASON_REQUIRED');
  const s1 = await call(main, 'tok_ops1', 'ticket_sla_set', { config: { accept_h: 12, escalate_h: 36, close_h: 60, penalty_score: 8 }, reason: '运营压缩 SLA' });
  assert.strictEqual(s1.ok, true, s1.msg);
  assert.strictEqual(s1.data.version, 1);
  assert.strictEqual(s1.data.config.accept_h, 12);
  assert.strictEqual(s1.data.config.first_response_h, 2);
  assert.strictEqual(s1.data.config.penalty_score, 8);
  const denied = await call(main, 'tok_radm', 'ticket_sla_set', { config: { accept_h: 12 }, reason: '越权' });
  assert.strictEqual(denied.code, 'scope_forbidden');
  const s2 = await call(main, 'tok_ops1', 'ticket_sla_set', { config: { close_h: 50 }, reason: '结单时限压缩' });
  assert.strictEqual(s2.ok, true, s2.msg);
  assert.strictEqual(s2.data.version, 2);
  assert.strictEqual(s2.data.history_count, 2);
  const g1 = await call(main, 'tok_ops1', 'ticket_sla_get', {});
  assert.strictEqual(g1.data.version, 2);
  assert.strictEqual(g1.data.is_default, false);
  assert.strictEqual(g1.data.config.close_h, 50);
  const rt = await call(main, 'tok_ops1', 'ticket_route', { ticket_id: 'c_fresh', op: 'route', region_id: REG_A, assigned_org_id: 'ORG_TEST_1', assignee_account: 'cs_a' });
  assert.strictEqual(rt.ok, true, rt.msg);
  assert.strictEqual(rt.data.ticket.sla.template_version, 2);
  assert.strictEqual(rt.data.ticket.sla.accept_due_at, NOW + 12 * HOUR);
  assert.strictEqual(rt.data.ticket.sla.close_due_at, NOW + 50 * HOUR);
  const evts = (sdk.writes.platform_event || []).filter((e) => e.data && e.data.type === 'region_ticket_sla_set');
  assert.strictEqual(evts.length, 2);
  assert.strictEqual(evts[0].data.payload.change_before, null);
  assert.strictEqual(evts[0].data.payload.change_after.version, 1);
  assert.strictEqual(evts[1].data.payload.change_before.version, 1);
  assert.strictEqual(evts[1].data.payload.change_after.version, 2);
});

// ───────── 5. 数据策略版本化与回滚 ─────────
test('数据策略: 默认导出关可读/平台配置枚举与红线校验/版本单调+回滚追加+原因必填/区域越权拒绝', async () => {
  const store = makeStore();
  const { sdk, main } = boot(store);
  const g0 = await call(main, 'tok_radm', 'data_policy_get', { role_scope: 'R_ADMIN' });
  assert.strictEqual(g0.ok, true, g0.msg);
  assert.strictEqual(g0.data.source, 'default');
  assert.strictEqual(g0.data.policy.export_allowed, false);
  assert.strictEqual(g0.data.version, 0);
  const cross = await call(main, 'tok_radm', 'data_policy_get', { org_id: 'ORG_TEST_2', role_scope: 'R_ADMIN' });
  assert.strictEqual(cross.code, 'SCOPE_FORBIDDEN');
  const badEnum = await call(main, 'tok_ops1', 'data_policy_set', { org_id: 'ORG_TEST_1', role_scope: 'R_ADMIN', policy: { order_detail_level: 'all' }, reason: '非法枚举' });
  assert.strictEqual(badEnum.code, 'DATA_POLICY_BAD_FIELD');
  const red = await call(main, 'tok_ops1', 'data_policy_set', { org_id: 'ORG_TEST_1', role_scope: 'R_ADMIN', policy: { export_fields: ['phone'] }, reason: '红线字段' });
  assert.strictEqual(red.code, 'EXPORT_FORBIDDEN_FIELD');
  const noReason = await call(main, 'tok_ops1', 'data_policy_set', { org_id: 'ORG_TEST_1', role_scope: 'R_ADMIN', policy: { export_allowed: true } });
  assert.strictEqual(noReason.code, 'DATA_POLICY_REASON_REQUIRED');
  const denied = await call(main, 'tok_radm', 'data_policy_set', { role_scope: 'R_ADMIN', policy: { export_allowed: true }, reason: '区域越权写' });
  assert.strictEqual(denied.code, 'scope_forbidden');
  const v1 = await call(main, 'tok_ops1', 'data_policy_set', { org_id: 'ORG_TEST_1', role_scope: 'R_ADMIN', policy: { export_allowed: true }, reason: '区域管理员导出开启(演练)' });
  assert.strictEqual(v1.ok, true, v1.msg);
  assert.strictEqual(v1.data.version, 1);
  assert.strictEqual(v1.data.policy.export_allowed, true);
  assert.deepStrictEqual(v1.data.policy.export_approval_chain, ['P_OPS', 'P_FINANCE']);
  assert.strictEqual(store.region_data_policy.dp_ORG_TEST_1_R_ADMIN_v1.status, 'active');
  const v2 = await call(main, 'tok_ops1', 'data_policy_set', { org_id: 'ORG_TEST_1', role_scope: 'R_ADMIN', policy: { retention_days: 3 }, reason: '缩短保留期' });
  assert.strictEqual(v2.ok, true, v2.msg);
  assert.strictEqual(v2.data.version, 2);
  assert.strictEqual(v2.data.policy.retention_days, 3);
  assert.strictEqual(v2.data.policy.export_allowed, true);
  assert.strictEqual(store.region_data_policy.dp_ORG_TEST_1_R_ADMIN_v1.status, 'archived');
  const g1 = await call(main, 'tok_radm', 'data_policy_get', { role_scope: 'R_ADMIN' });
  assert.strictEqual(g1.data.source, 'configured');
  assert.strictEqual(g1.data.version, 2);
  assert.strictEqual(g1.data.policy.retention_days, 3);
  const rb = await call(main, 'tok_ops1', 'data_policy_rollback', { org_id: 'ORG_TEST_1', role_scope: 'R_ADMIN', to_version: 1, reason: '回滚保留期' });
  assert.strictEqual(rb.ok, true, rb.msg);
  assert.strictEqual(rb.data.version, 3);
  assert.strictEqual(rb.data.rolled_back_from, 1);
  assert.strictEqual(rb.data.policy.retention_days, 7);
  assert.strictEqual(rb.data.policy.export_allowed, true);
  const rbBad = await call(main, 'tok_ops1', 'data_policy_rollback', { org_id: 'ORG_TEST_1', role_scope: 'R_ADMIN', to_version: 99, reason: '不存在' });
  assert.strictEqual(rbBad.code, 'DATA_POLICY_VERSION_NOT_FOUND');
  const evts = (sdk.writes.platform_event || []).filter((e) => e.data && e.data.type === 'region_data_policy_set');
  assert.strictEqual(evts.length, 2);
  assert.strictEqual(evts[0].data.payload.change_before, null);
  assert.strictEqual(evts[0].data.payload.change_after.version, 1);
  assert.strictEqual(evts[1].data.payload.change_before.version, 1);
  assert.strictEqual(evts[1].data.payload.change_after.version, 2);
});

// ───────── 6. 导出全链路(门禁/红线/审批链/轮询/下载/自批/驳回/取消/过期) ─────────
test('导出全链路: 默认关→DPA 门→红线拒绝→创建(同步 task_id)→逐级审批→轮询完成→令牌下载→过期/取消/驳回/自批', async () => {
  const store = makeStore();
  const { sdk, main } = boot(store);
  const f1 = await call(main, 'tok_radm', 'export_task_create', { type: 'ledger', fields: ['ledger_id', 'amount_fen'] });
  assert.strictEqual(f1.ok, false);
  assert.strictEqual(f1.code, 'EXPORT_FORBIDDEN');
  await enableRegionExport(main, 'tok_ops1', 'ORG_TEST_1', 'R_ADMIN');
  const f2 = await call(main, 'tok_radm', 'export_task_create', { type: 'ledger', fields: ['ledger_id', 'amount_fen'] });
  assert.strictEqual(f2.ok, false);
  assert.strictEqual(f2.code, 'EXPORT_DPA_REQUIRED');
  await signDpa(main, 'tok_ops1', 'ORG_TEST_1');
  const f3 = await call(main, 'tok_radm', 'export_task_create', { type: 'ledger', fields: ['ledger_id', 'phone'] });
  assert.strictEqual(f3.ok, false);
  assert.strictEqual(f3.code, 'EXPORT_FORBIDDEN_FIELD');
  const cr = await call(main, 'tok_radm', 'export_task_create', { type: 'ledger', fields: ['ledger_id', 'order_id', 'amount_fen', 'biz_type'] });
  assert.strictEqual(cr.ok, true, cr.msg);
  const taskId = cr.data.task_id;
  assert.ok(/^EXP_/.test(taskId));
  assert.strictEqual(cr.data.status, 'pending');
  assert.strictEqual(cr.data.approve_status, 'pending');
  assert.deepStrictEqual(cr.data.approval_chain, ['P_OPS', 'P_FINANCE']);
  assert.ok(store.export_task[taskId].region_id === REG_A && store.export_task[taskId].org_id === 'ORG_TEST_1');
  const poll0 = await call(main, 'tok_radm', 'export_task_poll', { task_id: taskId });
  assert.strictEqual(poll0.ok, true, poll0.msg);
  assert.strictEqual(poll0.data.task.status, 'pending');
  assert.strictEqual(poll0.data.task.download_token, undefined);
  const dl0 = await call(main, 'tok_radm', 'export_task_download', { task_id: taskId, download_token: 'x' });
  assert.strictEqual(dl0.code, 'EXPORT_NOT_APPROVED');
  const apDenied = await call(main, 'tok_radm', 'export_approve', { task_id: taskId, decision: 'approve' });
  assert.strictEqual(apDenied.code, 'scope_forbidden');
  const ap1 = await call(main, 'tok_ops1', 'export_approve', { task_id: taskId, decision: 'approve' });
  assert.strictEqual(ap1.ok, true, ap1.msg);
  assert.strictEqual(ap1.data.done, false);
  assert.strictEqual(ap1.data.approve_status, 'pending');
  assert.strictEqual(ap1.data.status, 'pending');
  assert.strictEqual(ap1.data.approvals.length, 1);
  const ap2 = await call(main, 'tok_ops2', 'export_approve', { task_id: taskId, decision: 'approve' });
  assert.strictEqual(ap2.ok, false);
  assert.strictEqual(ap2.code, 'EXPORT_APPROVE_FORBIDDEN');
  const ap3 = await call(main, 'tok_fin', 'export_approve', { task_id: taskId, decision: 'approve' });
  assert.strictEqual(ap3.ok, true, ap3.msg);
  assert.strictEqual(ap3.data.done, true);
  assert.strictEqual(ap3.data.approve_status, 'approved');
  assert.strictEqual(ap3.data.status, 'running');
  assert.strictEqual(ap3.data.approvals.length, 2);
  const poll1 = await call(main, 'tok_radm', 'export_task_poll', { task_id: taskId });
  assert.strictEqual(poll1.ok, true, poll1.msg);
  const t1 = poll1.data.task;
  assert.strictEqual(t1.status, 'success');
  assert.strictEqual(t1.row_count, 3);
  assert.strictEqual(t1.result_preview.length, 3);
  assert.deepStrictEqual(Object.keys(t1.result_preview[0]).sort(), ['amount_fen', 'biz_type', 'ledger_id', 'order_id']);
  assert.ok(/^export:\/\/p0-sim\//.test(t1.file_ref));
  assert.ok(t1.expires_at > Date.now());
  assert.ok(t1.download_token && t1.download_token.length === 32);
  assert.ok(t1.watermark.indexOf('区域联营演练导出') === 0);
  const dlBad = await call(main, 'tok_radm', 'export_task_download', { task_id: taskId, download_token: 'wrong' });
  assert.strictEqual(dlBad.code, 'EXPORT_TOKEN_INVALID');
  const dl = await call(main, 'tok_radm', 'export_task_download', { task_id: taskId, download_token: t1.download_token });
  assert.strictEqual(dl.ok, true, dl.msg);
  assert.strictEqual(dl.data.file_url, t1.file_ref);
  assert.strictEqual(dl.data.row_count, 3);
  assert.strictEqual(dl.data.result_preview.length, 3);
  assert.ok(dl.data.expires_in_s > 0);
  assert.strictEqual(store.export_task[taskId].result_preview[0].ledger_id !== undefined, true);

  // 自批拒绝(平台申请人) + 取消
  const ps = await call(main, 'tok_ops1', 'export_task_create', { type: 'statement', fields: ['statement_id', 'status'] });
  assert.strictEqual(ps.ok, true, ps.msg);
  const selfAp = await call(main, 'tok_ops1', 'export_approve', { task_id: ps.data.task_id, decision: 'approve' });
  assert.strictEqual(selfAp.ok, false);
  assert.strictEqual(selfAp.code, 'EXPORT_SELF_APPROVAL');
  const cancel1 = await call(main, 'tok_ops1', 'export_task_cancel', { task_id: ps.data.task_id, reason: '取消申请' });
  assert.strictEqual(cancel1.ok, true, cancel1.msg);
  assert.strictEqual(cancel1.data.status, 'cancelled');
  const cancel2 = await call(main, 'tok_ops1', 'export_task_cancel', { task_id: ps.data.task_id });
  assert.strictEqual(cancel2.code, 'EXPORT_TASK_NOT_CANCELLABLE');

  // 驳回流程
  const ps2 = await call(main, 'tok_ops2', 'export_task_create', { type: 'statement', fields: ['statement_id', 'status'] });
  assert.strictEqual(ps2.ok, true, ps2.msg);
  const a1 = await call(main, 'tok_ops1', 'export_approve', { task_id: ps2.data.task_id, decision: 'approve' });
  assert.strictEqual(a1.ok, true, a1.msg);
  const rjNo = await call(main, 'tok_fin', 'export_approve', { task_id: ps2.data.task_id, decision: 'reject' });
  assert.strictEqual(rjNo.code, 'EXPORT_REJECT_REASON_REQUIRED');
  const rj = await call(main, 'tok_fin', 'export_approve', { task_id: ps2.data.task_id, decision: 'reject', reason: '范围过宽' });
  assert.strictEqual(rj.ok, true, rj.msg);
  assert.strictEqual(rj.data.approve_status, 'rejected');
  assert.strictEqual(rj.data.status, 'failed');
  const pollR = await call(main, 'tok_ops2', 'export_task_poll', { task_id: ps2.data.task_id });
  assert.strictEqual(pollR.data.task.fail_code, 'EXPORT_REJECTED');
  const dlR = await call(main, 'tok_ops2', 'export_task_download', { task_id: ps2.data.task_id, download_token: 'x' });
  assert.strictEqual(dlR.code, 'EXPORT_NOT_APPROVED');

  // 区域取消自己的任务 + 跨区不可见/不可取消
  const tA = await call(main, 'tok_radm', 'export_task_create', { type: 'ledger', fields: ['ledger_id'] });
  assert.strictEqual(tA.ok, true, tA.msg);
  const crossCancel = await call(main, 'tok_radm2', 'export_task_cancel', { task_id: tA.data.task_id });
  assert.strictEqual(crossCancel.code, 'CROSS_REGION_FORBIDDEN');
  const cancelA = await call(main, 'tok_radm', 'export_task_cancel', { task_id: tA.data.task_id, reason: '不再需要' });
  assert.strictEqual(cancelA.ok, true, cancelA.msg);
  assert.strictEqual(cancelA.data.status, 'cancelled');

  // 过期链接
  store.export_task[taskId].expires_at = NOW - 1;
  const dlExp = await call(main, 'tok_radm', 'export_task_download', { task_id: taskId, download_token: t1.download_token });
  assert.strictEqual(dlExp.code, 'EXPORT_TASK_EXPIRED');
  assert.strictEqual(store.export_task[taskId].status, 'expired');

  const list = await call(main, 'tok_radm', 'export_task_list', {});
  assert.strictEqual(list.ok, true, list.msg);
  assert.strictEqual(list.data.total, 2);
  const evts = sdk.writes.platform_event || [];
  const types = evts.map((e) => e.data && e.data.type);
  for (const t of ['region_export_task_create', 'region_export_approve', 'region_export_task_completed', 'region_export_download', 'region_export_task_cancel']) {
    assert.ok(types.indexOf(t) >= 0, 'missing event ' + t);
  }
  const apEvt = evts.find((e) => e.data && e.data.type === 'region_export_approve' && e.data.payload.decision === 'approve' && e.data.payload.stage === 2);
  assert.ok(apEvt && apEvt.data.payload.change_before.status === 'pending' && apEvt.data.payload.change_after.status === 'running');
});

// ───────── 7. 导出频控 ─────────
test('导出频控: 并发/每小时/每日上限 EXPORT_PENDING_LIMIT, 取消释放并发', async () => {
  const store = makeStore();
  const { main } = boot(store);
  await enableRegionExport(main, 'tok_ops1', 'ORG_TEST_1', 'R_ADMIN');
  await signDpa(main, 'tok_ops1', 'ORG_TEST_1');
  const a = await call(main, 'tok_radm', 'export_task_create', { type: 'ledger', fields: ['ledger_id'] });
  assert.strictEqual(a.ok, true, a.msg);
  const b = await call(main, 'tok_radm', 'export_task_create', { type: 'ledger', fields: ['ledger_id'] });
  assert.strictEqual(b.ok, true, b.msg);
  const c = await call(main, 'tok_radm', 'export_task_create', { type: 'ledger', fields: ['ledger_id'] });
  assert.strictEqual(c.ok, false);
  assert.strictEqual(c.code, 'EXPORT_PENDING_LIMIT');
  assert.ok(c.msg.indexOf('并发') >= 0);
  const d = await call(main, 'tok_radm', 'export_task_create', { type: 'ledger', fields: ['ledger_id'], limits: { max_concurrent: 9, max_per_hour: 9, max_per_day: 1 } });
  assert.strictEqual(d.code, 'EXPORT_PENDING_LIMIT');
  assert.ok(d.msg.indexOf('每日') >= 0);
  const e = await call(main, 'tok_radm', 'export_task_create', { type: 'ledger', fields: ['ledger_id'], limits: { max_concurrent: 9, max_per_hour: 1, max_per_day: 9 } });
  assert.strictEqual(e.code, 'EXPORT_PENDING_LIMIT');
  assert.ok(e.msg.indexOf('每小时') >= 0);
  const cancelA = await call(main, 'tok_radm', 'export_task_cancel', { task_id: a.data.task_id });
  assert.strictEqual(cancelA.ok, true, cancelA.msg);
  const f = await call(main, 'tok_radm', 'export_task_create', { type: 'ledger', fields: ['ledger_id'] });
  assert.strictEqual(f.ok, true, f.msg);
});

// ───────── 8. 看板异步导出 ─────────
test('看板异步导出: dashboard_export_async 返回 task_id+审批链→轮询产出指标行(带水印), 字段按请求投影', async () => {
  const store = makeStore();
  const { main } = boot(store);
  await enableRegionExport(main, 'tok_ops1', 'ORG_TEST_1', 'R_ADMIN');
  await signDpa(main, 'tok_ops1', 'ORG_TEST_1');
  const de = await call(main, 'tok_radm', 'dashboard_export_async', { start_at: NOW - 30 * DAY, end_at: NOW + DAY, fields: ['metric', 'value', 'unit'] });
  assert.strictEqual(de.ok, true, de.msg);
  assert.strictEqual(de.data.status, 'pending');
  const taskId = de.data.task_id;
  assert.strictEqual(store.export_task[taskId].type, 'dashboard');
  assert.deepStrictEqual(store.export_task[taskId].fields, ['metric', 'value', 'unit']);
  const ap1 = await call(main, 'tok_ops1', 'export_approve', { task_id: taskId, decision: 'approve' });
  assert.strictEqual(ap1.ok, true, ap1.msg);
  const ap2 = await call(main, 'tok_fin', 'export_approve', { task_id: taskId, decision: 'approve' });
  assert.strictEqual(ap2.ok, true, ap2.msg);
  const poll = await call(main, 'tok_radm', 'export_task_poll', { task_id: taskId });
  assert.strictEqual(poll.ok, true, poll.msg);
  assert.strictEqual(poll.data.task.status, 'success');
  assert.strictEqual(poll.data.task.row_count, 26);
  const rows = poll.data.task.result_preview;
  assert.strictEqual(rows.length, 26);
  assert.deepStrictEqual(Object.keys(rows[0]).sort(), ['metric', 'unit', 'value']);
  const gmv = rows.find((r) => r.metric === 'gmv_fen');
  assert.strictEqual(gmv.value, 10000);
  assert.strictEqual(gmv.unit, 'fen');
  assert.strictEqual(rows.find((r) => r.metric === 'order_total').value, 2);
  assert.strictEqual(poll.data.watermark.indexOf('区域联营演练导出') === 0, true);
});

// ───────── 9. 真实导出文件存储适配器(云存储上传/签名 URL/失败降级 sim) ─────────
test('导出云存储适配器: 有 cloud 时上传含水印 CSV 并持久化 fileID/storage=cloud, 下载换签名 URL; 上传失败自动降级 sim', async () => {
  const store = makeStore();
  const { sdk, main } = boot(store);
  await enableRegionExport(main, 'tok_ops1', 'ORG_TEST_1', 'R_ADMIN');
  await signDpa(main, 'tok_ops1', 'ORG_TEST_1');
  const uploads = [];
  sdk.uploadFile = async (p) => {
    uploads.push(p);
    return { fileID: 'cloud://test-env.7465/region_exports/' + p.cloudPath };
  };
  sdk.getTempFileURL = async (p) => ({ fileList: [{ fileID: p.fileList[0], tempFileURL: 'https://signed.example/export.csv?sign=1' }] });
  const cr = await call(main, 'tok_radm', 'export_task_create', { type: 'ledger', fields: ['ledger_id', 'order_id', 'amount_fen', 'biz_type'] });
  assert.strictEqual(cr.ok, true, cr.msg);
  const taskId = cr.data.task_id;
  const ap1 = await call(main, 'tok_ops1', 'export_approve', { task_id: taskId, decision: 'approve' });
  const ap2 = await call(main, 'tok_fin', 'export_approve', { task_id: taskId, decision: 'approve' });
  assert.strictEqual(ap1.ok && ap2.ok, true, 'approve failed');
  const poll = await call(main, 'tok_radm', 'export_task_poll', { task_id: taskId });
  assert.strictEqual(poll.ok, true, poll.msg);
  const t = poll.data.task;
  assert.strictEqual(t.status, 'success');
  assert.strictEqual(t.storage, 'cloud');
  assert.ok(/^cloud:\/\//.test(t.file_ref), t.file_ref);
  assert.strictEqual(uploads.length, 1);
  assert.ok(/^region_exports\/\d{8}\/EXP_.*\.csv$/.test(uploads[0].cloudPath), uploads[0].cloudPath);
  const csv = uploads[0].fileContent.toString('utf8');
  assert.strictEqual(csv.charCodeAt(0), 0xFEFF);
  assert.ok(csv.slice(1).indexOf('# 区域联营演练导出') === 0);
  assert.ok(csv.indexOf('# task_id=' + taskId + '; simulate_flag=true') > 0);
  assert.ok(csv.indexOf('ledger_id,order_id,amount_fen,biz_type') > 0);
  assert.ok(/\r\nl1,o1,1000,platform_fee\r\n/.test(csv));
  assert.strictEqual(store.export_task[taskId].storage, 'cloud');
  assert.strictEqual(store.export_task[taskId].file_ref, t.file_ref);

  const dl = await call(main, 'tok_radm', 'export_task_download', { task_id: taskId, download_token: t.download_token });
  assert.strictEqual(dl.ok, true, dl.msg);
  assert.strictEqual(dl.data.storage, 'cloud');
  assert.strictEqual(dl.data.file_url, 'https://signed.example/export.csv?sign=1');
  assert.strictEqual(t.file_ref, 'cloud://test-env.7465/region_exports/' + uploads[0].cloudPath);

  // 上传失败 → 自动降级 sim, 任务仍成功且下载返回模拟引用
  const store2 = makeStore();
  const b2 = boot(store2);
  await enableRegionExport(b2.main, 'tok_ops1', 'ORG_TEST_1', 'R_ADMIN');
  await signDpa(b2.main, 'tok_ops1', 'ORG_TEST_1');
  b2.sdk.uploadFile = async () => { throw new Error('mock upload fail'); };
  b2.sdk.getTempFileURL = async () => ({ fileList: [] });
  const cr2 = await call(b2.main, 'tok_radm', 'export_task_create', { type: 'ledger', fields: ['ledger_id', 'amount_fen'] });
  const id2 = cr2.data.task_id;
  await call(b2.main, 'tok_ops1', 'export_approve', { task_id: id2, decision: 'approve' });
  await call(b2.main, 'tok_fin', 'export_approve', { task_id: id2, decision: 'approve' });
  const p2 = await call(b2.main, 'tok_radm', 'export_task_poll', { task_id: id2 });
  assert.strictEqual(p2.ok, true, p2.msg);
  assert.strictEqual(p2.data.task.status, 'success');
  assert.strictEqual(p2.data.task.storage, 'sim');
  assert.ok(/^export:\/\/p0-sim\//.test(p2.data.task.file_ref));
  const d2 = await call(b2.main, 'tok_radm', 'export_task_download', { task_id: id2, download_token: p2.data.task.download_token });
  assert.strictEqual(d2.ok, true, d2.msg);
  assert.strictEqual(d2.data.storage, 'sim');
  assert.strictEqual(d2.data.file_url, p2.data.task.file_ref);
});
