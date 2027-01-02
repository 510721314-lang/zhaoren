// admin-action 入口契约测试 · TP-5 区域联营虚拟台账/结算规则配置中心/对账单/调整单(演练口径)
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
const DAY = 86400000;
const P_START = 1796083200000; // 2026-12-01T00:00:00Z
const P_END = P_START + 31 * DAY;
const SETTLE_T = P_START + 10 * DAY;
const REG = 'region_default';
const ORG = 'ORG_PLATFORM_SELF';

function baseRule(over) {
  return Object.assign({
    _id: 'rule_region_default_v1', rule_id: 'RULE_REGION_DEFAULT', region_id: REG, org_id: ORG, version: 1,
    rule_name: '成都默认区域规则v1', platform_fee_rate_bp: 1000, partner_share_rate_bp: 0,
    provider_share_mode: 'remainder', provider_rate_bp: 0, share_base: 'gmv', rounding_mode: 'provider',
    settlement_cycle_type: 'month', cycle_day: 1, fee_base: 'gmv', tax_rate_bp: 0,
    tax_bearer: 'platform', invoice_issuer: 'platform', invoice_type: 'none',
    refund_offset_policy: 'proportional', cancel_penalty_policy: 'none', penalty_allocation: 'platform',
    effective_from: null, effective_to: null, status: 'active', is_deleted: false
  }, over || {});
}
function orderDoc(id, total, fee, income, over) {
  return Object.assign({
    _id: id, order_no: 'ORD-' + id, demand_id: 'dem_' + id, partner_openid: 'o_partner_1',
    status: 'S10', total_fen: total, fee_fen: fee, partner_income_fen: income,
    region_id: REG, org_id: ORG, city_code: '成都', settlement_rule_version: 1,
    fund: { paid_fen: total, refunded_fen: 0, settle_state: 'done', settled_at: SETTLE_T },
    created_at: SETTLE_T - 3600e3, updated_at: SETTLE_T, is_deleted: false
  }, over || {});
}

function makeStore(extra) {
  const now = Date.now();
  const acc = (id, account, fields) => Object.assign({ _id: id, account, status: 'active', is_deleted: false, role: '' }, fields);
  const sess = (id, account) => ({ _id: id, account, expires_at: now + 3600e3, is_deleted: false });
  const store = {
    admin_config: { global: { env: 'dev', admin_openids: [ADMIN], dev_until: now + 7200e3, platform_fee_rate_fen: 1000 } },
    admin_accounts: {
      a_fin1: acc('a_fin1', 'fin1', { scope_role: 'P_FINANCE' }),
      a_fin2: acc('a_fin2', 'fin2', { scope_role: 'P_FINANCE' }),
      a_ops: acc('a_ops', 'ops1', { scope_role: 'P_OPS' }),
      a_rfin: acc('a_rfin', 'rfin1', { scope_role: 'R_FINANCE', org_id: ORG, region_ids: [REG] }),
      a_other: acc('a_other', 'rfin2', { scope_role: 'R_FINANCE', org_id: 'ORG_X', region_ids: ['region_x'] }),
      a_radm: acc('a_radm', 'radm1', { scope_role: 'R_ADMIN', org_id: ORG, region_ids: [REG] })
    },
    admin_web_sessions: {
      tok_fin1: sess('tok_fin1', 'fin1'), tok_fin2: sess('tok_fin2', 'fin2'), tok_ops: sess('tok_ops', 'ops1'),
      tok_rfin: sess('tok_rfin', 'rfin1'), tok_other: sess('tok_other', 'rfin2'), tok_radm: sess('tok_radm', 'radm1')
    },
    region_settlement_rule: { rule_region_default_v1: baseRule() },
    order_main: {
      o_a: orderDoc('o_a', 8000, 800, 7200),
      o_b: orderDoc('o_b', 9000, 900, 8100)
    },
    pay_transaction: {},
    withdraw_record: {},
    settlement_ledger: {},
    settlement_statement: {},
    settlement_adjustment: {}
  };
  return Object.assign(store, extra || {});
}
function boot(store) {
  const sdk = makeSdk({ openid: '', store, addWritesBack: true, docUpdateWritesBack: true, countFromStore: true });
  const { main } = loadIndex(sdk);
  return { sdk, main };
}
function call(main, token, action, payload) {
  return main(Object.assign({ action, mock_openid: ADMIN, __admin_token: token }, payload || {}), {});
}
const GEN = { statement_type: 'platform', region_id: REG, org_id: ORG, period_type: 'month', period_start: P_START, period_end: P_END };

// ───────── 1. 作用域门/放行表 ─────────
test('TP-5 放行表: 新 action 按矩阵登记(R_FINANCE/ R_ADMIN 只读, P_OPS 只读, P_FINANCE 写, R_FINANCE 调整单)', () => {
  const rfin = resolveScope({ scope_role: 'R_FINANCE', org_id: ORG, region_ids: [REG] });
  assert.strictEqual(canScopeAccess(rfin, 'ledger_list'), true);
  assert.strictEqual(canScopeAccess(rfin, 'statement_get'), true);
  assert.strictEqual(canScopeAccess(rfin, 'adjustment_request'), true);
  assert.strictEqual(canScopeAccess(rfin, 'statement_generate_async'), false);
  assert.strictEqual(canScopeAccess(rfin, 'settlement_rule_set'), false);
  const radm = resolveScope({ scope_role: 'R_ADMIN', org_id: ORG, region_ids: [REG] });
  assert.strictEqual(canScopeAccess(radm, 'ledger_list'), true);
  assert.strictEqual(canScopeAccess(radm, 'adjustment_request'), false);
  const ops = resolveScope({ scope_role: 'P_OPS' });
  assert.strictEqual(canScopeAccess(ops, 'ledger_list'), true);
  assert.strictEqual(canScopeAccess(ops, 'settlement_rule_set'), false);
  const fin = resolveScope({ scope_role: 'P_FINANCE' });
  assert.strictEqual(canScopeAccess(fin, 'settlement_rule_publish'), true);
  assert.strictEqual(canScopeAccess(fin, 'statement_simulate_pay'), true);
});

test('作用域门: 无 token(key 模式) → SCOPE_FAIL_CLOSED; R_FINANCE 跨区 → CROSS_REGION_FORBIDDEN; P_OPS 写 → scope_forbidden', async () => {
  const store = makeStore();
  const { main } = boot(store);
  const r0 = await main({ action: 'ledger_list', mock_openid: ADMIN }, {});
  assert.strictEqual(r0.ok, false);
  assert.strictEqual(r0.code, 'SCOPE_FAIL_CLOSED');
  const r1 = await call(main, 'tok_rfin', 'ledger_list', { region_id: 'region_x', org_id: 'ORG_X' });
  assert.strictEqual(r1.ok, false);
  assert.strictEqual(r1.code, 'CROSS_REGION_FORBIDDEN');
  const r2 = await call(main, 'tok_ops', 'settlement_rule_set', { region_id: REG, org_id: ORG, platform_fee_rate_bp: 1000 });
  assert.strictEqual(r2.ok, false);
  assert.strictEqual(r2.code, 'scope_forbidden');
  const r3 = await call(main, 'tok_rfin', 'statement_generate_async', GEN);
  assert.strictEqual(r3.ok, false);
  assert.strictEqual(r3.code, 'scope_forbidden');
});

// ───────── 2. 结算规则配置中心 ─────────
test('settlement_rule_set: 不平衡拒绝 SETTLEMENT_RULE_UNBALANCED(不落库)', async () => {
  const store = makeStore();
  const { main } = boot(store);
  const r = await call(main, 'tok_fin1', 'settlement_rule_set', {
    region_id: REG, org_id: ORG, platform_fee_rate_bp: 9000, partner_share_rate_bp: 2000, provider_share_mode: 'remainder'
  });
  assert.strictEqual(r.ok, false);
  assert.strictEqual(r.code, 'SETTLEMENT_RULE_UNBALANCED');
  assert.strictEqual(Object.keys(store.region_settlement_rule).length, 1);
});

test('settlement_rule_set → publish → rollback: 版本单调(draft v2→active 归档 v1→回滚生成 v3 克隆 v1)', async () => {
  const store = makeStore();
  const { main } = boot(store);
  const r1 = await call(main, 'tok_fin1', 'settlement_rule_set', {
    region_id: REG, org_id: ORG, rule_name: 'v2 900/100', platform_fee_rate_bp: 900, partner_share_rate_bp: 100,
    provider_share_mode: 'remainder', provider_rate_bp: 0, share_base: 'gmv'
  });
  assert.strictEqual(r1.ok, true, JSON.stringify(r1));
  assert.strictEqual(r1.data.rule.version, 2);
  assert.strictEqual(r1.data.rule.status, 'draft');
  assert.strictEqual(store.region_settlement_rule['rule_region_default_v2'].status, 'draft');
  const r2 = await call(main, 'tok_fin1', 'settlement_rule_publish', { region_id: REG, org_id: ORG, version: 2 });
  assert.strictEqual(r2.ok, true, JSON.stringify(r2));
  assert.strictEqual(r2.data.status, 'active');
  assert.deepStrictEqual(r2.data.archived_versions, [1]);
  assert.strictEqual(store.region_settlement_rule['rule_region_default_v2'].status, 'active');
  assert.strictEqual(store.region_settlement_rule['rule_region_default_v1'].status, 'archived');
  assert.strictEqual(store.region_settlement_rule['rule_region_default_v1'].platform_fee_rate_bp, 1000, '归档不改历史内容');
  // 回滚到 v1 → 生成新版本 v3(内容克隆 v1), v2 归档
  const r3 = await call(main, 'tok_fin1', 'settlement_rule_rollback', { region_id: REG, org_id: ORG, to_version: 1 });
  assert.strictEqual(r3.ok, true, JSON.stringify(r3));
  assert.strictEqual(r3.data.version, 3);
  assert.strictEqual(r3.data.rolled_back_from, 1);
  assert.strictEqual(store.region_settlement_rule['rule_region_default_v3'].platform_fee_rate_bp, 1000);
  assert.strictEqual(store.region_settlement_rule['rule_region_default_v3'].status, 'active');
  assert.strictEqual(store.region_settlement_rule['rule_region_default_v2'].status, 'archived');
  // 回滚不存在版本 → NOT_FOUND; 发布归档版本 → BAD_STATUS
  const r4 = await call(main, 'tok_fin1', 'settlement_rule_rollback', { region_id: REG, org_id: ORG, to_version: 99 });
  assert.strictEqual(r4.code, 'SETTLEMENT_RULE_NOT_FOUND');
  const r5 = await call(main, 'tok_fin1', 'settlement_rule_publish', { region_id: REG, org_id: ORG, version: 1 });
  assert.strictEqual(r5.code, 'SETTLEMENT_RULE_BAD_STATUS');
});

test('settlement_rule_publish: 跨 rule_id 生效窗重叠 → SETTLEMENT_RULE_OVERLAP; set 亦提前拒绝', async () => {
  const store = makeStore();
  store.region_settlement_rule.rule_other_v1 = baseRule({
    _id: 'rule_other_v1', rule_id: 'RULE_OTHER', version: 1, status: 'draft', platform_fee_rate_bp: 900, partner_share_rate_bp: 0
  });
  const { main } = boot(store);
  const r2 = await call(main, 'tok_fin1', 'settlement_rule_publish', { region_id: REG, org_id: ORG, version: 1, rule_id: 'RULE_OTHER' });
  assert.strictEqual(r2.ok, false);
  assert.strictEqual(r2.code, 'SETTLEMENT_RULE_OVERLAP');
  const r1 = await call(main, 'tok_fin1', 'settlement_rule_set', {
    region_id: REG, org_id: ORG, rule_id: 'RULE_OTHER2', platform_fee_rate_bp: 900, partner_share_rate_bp: 0
  });
  assert.strictEqual(r1.ok, false);
  assert.strictEqual(r1.code, 'SETTLEMENT_RULE_OVERLAP');
});

test('settlement_rule_get: 平台按区域/org 返回版本降序; R_FINANCE 仅本区可读', async () => {
  const store = makeStore();
  const { main } = boot(store);
  const r1 = await call(main, 'tok_fin1', 'settlement_rule_get', { region_id: REG, org_id: ORG });
  assert.strictEqual(r1.ok, true);
  assert.strictEqual(r1.data.list.length, 1);
  assert.strictEqual(r1.data.simulate_flag, true);
  const r2 = await call(main, 'tok_rfin', 'settlement_rule_get', { region_id: REG, org_id: ORG });
  assert.strictEqual(r2.ok, true);
  const r3 = await call(main, 'tok_other', 'settlement_rule_get', { region_id: REG, org_id: ORG });
  assert.strictEqual(r3.code, 'CROSS_REGION_FORBIDDEN');
});

// ───────── 3. 台账生成/对账单状态机/平衡校验 ─────────
test('statement_generate_async: 订单完成入账(platform_fee)+幂等重放不双记+对账清单平衡', async () => {
  const store = makeStore();
  const { main } = boot(store);
  const r1 = await call(main, 'tok_fin1', 'statement_generate_async', GEN);
  assert.strictEqual(r1.ok, true, JSON.stringify(r1));
  const st = r1.data.statement;
  assert.strictEqual(st.status, 'draft');
  assert.strictEqual(st.simulate_flag, true);
  assert.strictEqual(st.gmv_fen, 17000);
  assert.strictEqual(st.platform_fee_fen, 1700);
  assert.strictEqual(st.partner_share_fen, 0);
  assert.strictEqual(st.payable_fen, 1700);
  assert.strictEqual(r1.data.posted, 2);
  const ledgers = Object.values(store.settlement_ledger);
  assert.strictEqual(ledgers.length, 2);
  assert.ok(ledgers.every((l) => l.status === 'settled_mock' && l.simulate_flag === true));
  assert.ok(ledgers.some((l) => l.idempotency_key === 'o_a|platform_fee|o_a' && l.amount_fen === 800));
  const checks = {};
  st.reconcile.checks.forEach((c) => { checks[c.key] = c; });
  assert.strictEqual(checks.order_amount.ok, true);
  assert.strictEqual(checks.ledger_vs_statement.ok, true);
  // 幂等重放: 不双记
  const r2 = await call(main, 'tok_fin1', 'statement_generate_async', GEN);
  assert.strictEqual(r2.ok, true, JSON.stringify(r2));
  assert.strictEqual(r2.data.posted, 0);
  assert.strictEqual(r2.data.skipped, 2);
  assert.strictEqual(Object.values(store.settlement_ledger).length, 2, '幂等重放不双记');
  assert.strictEqual(r2.data.statement.platform_fee_fen, 1700);
});

test('statement 状态机: draft→confirmed→paid_simulated→closed; closed 不可重算/确认; 已确认不可重算', async () => {
  const store = makeStore();
  const { main } = boot(store);
  const g = await call(main, 'tok_fin1', 'statement_generate_async', GEN);
  assert.strictEqual(g.ok, true, JSON.stringify(g));
  const stId = g.data.statement.statement_id;
  const c = await call(main, 'tok_fin1', 'statement_confirm', { statement_id: stId });
  assert.strictEqual(c.ok, true, JSON.stringify(c));
  assert.strictEqual(c.data.status, 'confirmed');
  assert.strictEqual(c.data.balanced, true);
  assert.strictEqual(store.settlement_statement[stId].status, 'confirmed');
  const g2 = await call(main, 'tok_fin1', 'statement_generate_async', GEN);
  assert.strictEqual(g2.code, 'STATEMENT_LOCKED');
  const p = await call(main, 'tok_fin1', 'statement_simulate_pay', { statement_id: stId });
  assert.strictEqual(p.ok, true, JSON.stringify(p));
  assert.strictEqual(p.data.status, 'paid_simulated');
  assert.ok(/^SIM/.test(p.data.paid_ref));
  assert.strictEqual(p.data.simulate_flag, true);
  const cl = await call(main, 'tok_fin1', 'statement_close', { statement_id: stId });
  assert.strictEqual(cl.ok, true, JSON.stringify(cl));
  assert.strictEqual(cl.data.status, 'closed');
  const g3 = await call(main, 'tok_fin1', 'statement_generate_async', GEN);
  assert.strictEqual(g3.code, 'STATEMENT_CLOSED');
  const c2 = await call(main, 'tok_fin1', 'statement_confirm', { statement_id: stId });
  assert.strictEqual(c2.code, 'STATEMENT_CLOSED');
  const gg = await call(main, 'tok_fin1', 'statement_get', { statement_id: stId });
  assert.strictEqual(gg.ok, true);
  assert.strictEqual(gg.data.statement.status, 'closed');
  assert.strictEqual(gg.data.statement.simulate_flag, true);
  // 演练标识不可关闭
  const bad = await call(main, 'tok_fin1', 'statement_generate_async', Object.assign({}, GEN, { simulate_flag: false }));
  assert.strictEqual(bad.code, 'SIMULATE_FLAG_IMMUTABLE');
});

test('statement_confirm: 对账单与台账不平衡 → STATEMENT_NOT_BALANCED(拒绝确认)', async () => {
  const store = makeStore();
  const { main } = boot(store);
  const g = await call(main, 'tok_fin1', 'statement_generate_async', GEN);
  const stId = g.data.statement.statement_id;
  store.settlement_statement[stId].platform_fee_fen = 9999; // 篡改账面
  const c = await call(main, 'tok_fin1', 'statement_confirm', { statement_id: stId });
  assert.strictEqual(c.ok, false);
  assert.strictEqual(c.code, 'STATEMENT_NOT_BALANCED');
  assert.strictEqual(store.settlement_statement[stId].status, 'draft');
});

test('statement 迁移: draft 不可直接 paid_simulated; disputed → confirm → paid_simulated', async () => {
  const store = makeStore();
  const { main } = boot(store);
  const g = await call(main, 'tok_fin1', 'statement_generate_async', GEN);
  const stId = g.data.statement.statement_id;
  const p0 = await call(main, 'tok_fin1', 'statement_simulate_pay', { statement_id: stId });
  assert.strictEqual(p0.code, 'STATEMENT_BAD_TRANSITION');
  const d = await call(main, 'tok_fin1', 'statement_dispute', { statement_id: stId, reason: '金额疑问' });
  assert.strictEqual(d.ok, true, JSON.stringify(d));
  assert.strictEqual(d.data.status, 'disputed');
  const p1 = await call(main, 'tok_fin1', 'statement_simulate_pay', { statement_id: stId });
  assert.strictEqual(p1.code, 'STATEMENT_BAD_TRANSITION');
  const c = await call(main, 'tok_fin1', 'statement_confirm', { statement_id: stId });
  assert.strictEqual(c.ok, true, JSON.stringify(c));
  const p2 = await call(main, 'tok_fin1', 'statement_simulate_pay', { statement_id: stId });
  assert.strictEqual(p2.ok, true, JSON.stringify(p2));
  assert.strictEqual(p2.data.status, 'paid_simulated');
});

// ───────── 4. 退款反向分录(不改原分录, 幂等) ─────────
test('退款反向分录: 部分退款生成 refund_reverse 借方(target=platform_fee)冲减台账, 重放不双记', async () => {
  const store = makeStore({
    pay_transaction: {
      rf1: { _id: 'rf1', order_id: 'o_a', type: 'refund', status: 'success', amount_fen: 4000, refund_fen: 4000, paid_at: SETTLE_T + 1000, created_at: SETTLE_T + 1000, is_deleted: false }
    }
  });
  const { main } = boot(store);
  const r = await call(main, 'tok_fin1', 'statement_generate_async', GEN);
  assert.strictEqual(r.ok, true, JSON.stringify(r));
  assert.strictEqual(r.data.statement.platform_fee_fen, 1300, '1700 - 400 反向冲回');
  assert.strictEqual(r.data.statement.refund_fen, 4000);
  const rev = Object.values(store.settlement_ledger).filter((l) => l.biz_type === 'refund_reverse');
  assert.strictEqual(rev.length, 1);
  assert.strictEqual(rev[0].direction, 'debit');
  assert.strictEqual(rev[0].target_biz_type, 'platform_fee');
  assert.strictEqual(rev[0].amount_fen, 400);
  assert.strictEqual(rev[0].idempotency_key, 'o_a|refund_reverse|rf1:platform_fee');
  assert.ok(Object.values(store.settlement_ledger).some((l) => l.biz_type === 'platform_fee' && l.order_id === 'o_a' && l.amount_fen === 800), '原分录未被修改');
  const r2 = await call(main, 'tok_fin1', 'statement_generate_async', GEN);
  assert.strictEqual(r2.ok, true);
  assert.strictEqual(Object.values(store.settlement_ledger).filter((l) => l.biz_type === 'refund_reverse').length, 1, '重放不双记');
  assert.strictEqual(r2.data.statement.platform_fee_fen, 1300);
});

// ───────── 5. 差异入队 ─────────
test('差异入队: 订单实付≠总额 → reconcile 差异 + settlement_adjustment pending(system_reconcile), 重放幂等', async () => {
  const store = makeStore({
    order_main: { o_c: orderDoc('o_c', 10000, 1000, 9000, { fund: { paid_fen: 9500, refunded_fen: 0, settle_state: 'done', settled_at: SETTLE_T } }) }
  });
  const { main } = boot(store);
  const r = await call(main, 'tok_fin1', 'statement_generate_async', GEN);
  assert.strictEqual(r.ok, true, JSON.stringify(r));
  assert.strictEqual(r.data.queued_diffs, 1);
  const checks = {};
  r.data.statement.reconcile.checks.forEach((c) => { checks[c.key] = c; });
  assert.strictEqual(checks.order_amount.ok, false);
  assert.strictEqual(r.data.statement.reconcile.diffs[0].type, 'ORDER_PAID_MISMATCH');
  const adjs = Object.values(store.settlement_adjustment);
  assert.strictEqual(adjs.length, 1);
  assert.strictEqual(adjs[0].status, 'pending');
  assert.strictEqual(adjs[0].maker, 'system_reconcile');
  assert.strictEqual(adjs[0].source, 'reconcile_auto');
  assert.strictEqual(adjs[0].amount_fen, -500);
  const r2 = await call(main, 'tok_fin1', 'statement_generate_async', GEN);
  assert.strictEqual(r2.ok, true, JSON.stringify(r2));
  assert.strictEqual(r2.data.queued_diffs, 0, '差异队列幂等');
  assert.strictEqual(Object.values(store.settlement_adjustment).length, 1);
});

// ───────── 6. 调整单双人复核 ─────────
test('adjustment: maker≠checker(同人拒绝)→另一账号复核通过 → adjustment_fen/payable 更新 → disputed 可再确认', async () => {
  const store = makeStore();
  const { main } = boot(store);
  const g = await call(main, 'tok_fin1', 'statement_generate_async', GEN);
  const stId = g.data.statement.statement_id;
  const req = await call(main, 'tok_fin1', 'adjustment_request', { statement_id: stId, amount_fen: 100, reason: '人工调增 1 元' });
  assert.strictEqual(req.ok, true, JSON.stringify(req));
  const adjId = req.data.adj_id;
  assert.strictEqual(req.data.status, 'pending');
  assert.strictEqual(store.settlement_statement[stId].status, 'disputed');
  const self = await call(main, 'tok_fin1', 'adjustment_approve', { adj_id: adjId, decision: 'approve' });
  assert.strictEqual(self.ok, false);
  assert.strictEqual(self.code, 'ADJUSTMENT_SELF_REVIEW');
  const app = await call(main, 'tok_fin2', 'adjustment_approve', { adj_id: adjId, decision: 'approve' });
  assert.strictEqual(app.ok, true, JSON.stringify(app));
  assert.strictEqual(app.data.status, 'approved');
  assert.strictEqual(app.data.adjustment_fen, 100);
  assert.strictEqual(app.data.payable_fen, 1800);
  assert.strictEqual(store.settlement_statement[stId].adjustment_fen, 100);
  assert.strictEqual(store.settlement_statement[stId].payable_fen, 1800);
  const c = await call(main, 'tok_fin2', 'statement_confirm', { statement_id: stId });
  assert.strictEqual(c.ok, true, JSON.stringify(c));
  assert.strictEqual(c.data.status, 'confirmed');
  // 关闭后不可新增调整单
  await call(main, 'tok_fin1', 'statement_simulate_pay', { statement_id: stId });
  await call(main, 'tok_fin1', 'statement_close', { statement_id: stId });
  const late = await call(main, 'tok_fin1', 'adjustment_request', { statement_id: stId, amount_fen: 50, reason: '迟到的调整' });
  assert.strictEqual(late.code, 'STATEMENT_CLOSED');
});

// ───────── 7. 查询/越权/水印 ─────────
test('ledger_list/statement_list/statement_get: 区域角色仅本区可见 + 水印 simulate_flag 恒 true; 跨区拒绝', async () => {
  const store = makeStore();
  const { main } = boot(store);
  const g = await call(main, 'tok_fin1', 'statement_generate_async', GEN);
  const stId = g.data.statement.statement_id;
  const l1 = await call(main, 'tok_rfin', 'ledger_list', {});
  assert.strictEqual(l1.ok, true, JSON.stringify(l1));
  assert.strictEqual(l1.data.total, 2);
  assert.strictEqual(l1.data.simulate_flag, true);
  assert.ok(l1.data.list.every((x) => x.region_id === REG && x.org_id === ORG && x.simulate_flag === true));
  const l2 = await call(main, 'tok_rfin', 'statement_list', {});
  assert.strictEqual(l2.ok, true);
  assert.strictEqual(l2.data.total, 1);
  assert.strictEqual(l2.data.list[0].simulate_flag, true);
  const g1 = await call(main, 'tok_rfin', 'statement_get', { statement_id: stId });
  assert.strictEqual(g1.ok, true, JSON.stringify(g1));
  assert.strictEqual(g1.data.simulate_flag, true);
  const g2 = await call(main, 'tok_other', 'statement_get', { statement_id: stId });
  assert.strictEqual(g2.code, 'CROSS_REGION_FORBIDDEN');
  const g3 = await call(main, 'tok_radm', 'ledger_list', {});
  assert.strictEqual(g3.ok, true);
  const g4 = await call(main, 'tok_radm', 'adjustment_request', { statement_id: stId, amount_fen: 10, reason: '越权' });
  assert.strictEqual(g4.code, 'scope_forbidden');
  const p1 = await call(main, 'tok_rfin', 'statement_poll', { statement_id: stId });
  assert.strictEqual(p1.ok, true);
  assert.strictEqual(p1.data.status, 'draft');
  assert.strictEqual(p1.data.simulate_flag, true);
});
