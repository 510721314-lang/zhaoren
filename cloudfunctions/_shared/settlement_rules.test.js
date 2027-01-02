// settlement_rules.test.js — TP-5 虚拟台账纯规则单测(规则平衡/分摊舍入/幂等键/反向分录/状态机/对账)
const test = require('node:test');
const assert = require('node:assert');
const R = require('./settlement_rules');
const { splitOrderAmount } = require('./money_rules');

const DEFAULT_RULE = {
  platform_fee_rate_bp: 1000, partner_share_rate_bp: 0, provider_share_mode: 'remainder',
  provider_rate_bp: 0, share_base: 'gmv', rounding_mode: 'provider',
  tax_rate_bp: 0, tax_bearer: 'platform', invoice_issuer: 'platform', invoice_type: 'none',
  settlement_cycle_type: 'month', cycle_day: 1,
  refund_offset_policy: 'proportional', cancel_penalty_policy: 'none', penalty_allocation: 'platform',
  effective_from: null, effective_to: null
};
function ruleOf(over) { return Object.assign({}, DEFAULT_RULE, over || {}); }

test('validateRuleBalance: 默认模板(1000/0/remainder/gmv)通过', () => {
  const v = R.validateRuleBalance(DEFAULT_RULE);
  assert.strictEqual(v.ok, true);
});

test('validateRuleBalance: gmv+rate_bp 份额之和须为 10000bp, 否则 SETTLEMENT_RULE_UNBALANCED', () => {
  const v = R.validateRuleBalance(ruleOf({ provider_share_mode: 'rate_bp', provider_rate_bp: 8000 }));
  assert.strictEqual(v.ok, false);
  assert.strictEqual(v.code, 'SETTLEMENT_RULE_UNBALANCED');
  const ok = R.validateRuleBalance(ruleOf({ platform_fee_rate_bp: 1000, partner_share_rate_bp: 3000, provider_share_mode: 'rate_bp', provider_rate_bp: 6000 }));
  assert.strictEqual(ok.ok, true);
});

test('validateRuleBalance: remainder 平台+合作方超 10000bp/负数/非整数 → UNBALANCED', () => {
  assert.strictEqual(R.validateRuleBalance(ruleOf({ platform_fee_rate_bp: 9000, partner_share_rate_bp: 2000 })).code, 'SETTLEMENT_RULE_UNBALANCED');
  assert.strictEqual(R.validateRuleBalance(ruleOf({ platform_fee_rate_bp: -1 })).code, 'SETTLEMENT_RULE_UNBALANCED');
  assert.strictEqual(R.validateRuleBalance(ruleOf({ platform_fee_rate_bp: 1000.5 })).code, 'SETTLEMENT_RULE_UNBALANCED');
  assert.strictEqual(R.validateRuleBalance(ruleOf({ partner_share_rate_bp: 10001, provider_share_mode: 'remainder', platform_fee_rate_bp: 0 })).code, 'SETTLEMENT_RULE_UNBALANCED');
});

test('validateRuleBalance: platform_fee 基数按 share_base 公式校验(platform+provider=10000, partner 为佣金内分润)', () => {
  const okRem = R.validateRuleBalance(ruleOf({ share_base: 'platform_fee', platform_fee_rate_bp: 1000, partner_share_rate_bp: 3000, provider_share_mode: 'remainder' }));
  assert.strictEqual(okRem.ok, true);
  const badRate = R.validateRuleBalance(ruleOf({ share_base: 'platform_fee', platform_fee_rate_bp: 1000, partner_share_rate_bp: 3000, provider_share_mode: 'rate_bp', provider_rate_bp: 8000 }));
  assert.strictEqual(badRate.code, 'SETTLEMENT_RULE_UNBALANCED');
  const okRate = R.validateRuleBalance(ruleOf({ share_base: 'platform_fee', platform_fee_rate_bp: 1000, partner_share_rate_bp: 3000, provider_share_mode: 'rate_bp', provider_rate_bp: 9000 }));
  assert.strictEqual(okRate.ok, true);
});

test('validateRuleBalance: 非法枚举/生效窗/税费字段 → SETTLEMENT_RULE_BAD_FIELD', () => {
  assert.strictEqual(R.validateRuleBalance(ruleOf({ share_base: 'weird' })).code, 'SETTLEMENT_RULE_BAD_FIELD');
  assert.strictEqual(R.validateRuleBalance(ruleOf({ provider_share_mode: 'weird' })).code, 'SETTLEMENT_RULE_BAD_FIELD');
  assert.strictEqual(R.validateRuleBalance(ruleOf({ rounding_mode: 'weird' })).code, 'SETTLEMENT_RULE_BAD_FIELD');
  assert.strictEqual(R.validateRuleBalance(ruleOf({ refund_offset_policy: 'weird' })).code, 'SETTLEMENT_RULE_BAD_FIELD');
  assert.strictEqual(R.validateRuleBalance(ruleOf({ effective_from: 2000, effective_to: 1000 })).code, 'SETTLEMENT_RULE_BAD_FIELD');
  assert.strictEqual(R.validateRuleBalance(ruleOf({ effective_from: 1000, effective_to: 1000 })).code, 'SETTLEMENT_RULE_BAD_FIELD');
  assert.strictEqual(R.validateRuleBalance(ruleOf({ effective_from: 1000, effective_to: 2000 })).ok, true);
  assert.strictEqual(R.validateRuleBalance(ruleOf({ tax_rate_bp: 10001 })).code, 'SETTLEMENT_RULE_BAD_FIELD');
  assert.strictEqual(R.validateRuleBalance(ruleOf({ invoice_issuer: 'nobody' })).code, 'SETTLEMENT_RULE_BAD_FIELD');
  assert.strictEqual(R.validateRuleBalance(ruleOf({ cycle_day: 0 })).code, 'SETTLEMENT_RULE_BAD_FIELD');
});

test('validateRuleOverlap: 跨 rule_id 同区域/合作方 active 窗重叠拒绝; 同 rule_id 新版本/归档/别区不冲突', () => {
  const draft = { rule_id: 'RULE_A', region_id: 'r1', org_id: 'o1', version: 2, effective_from: null, effective_to: null };
  const activeOther = { rule_id: 'RULE_B', region_id: 'r1', org_id: 'o1', version: 1, status: 'active', effective_from: null, effective_to: null };
  const v = R.validateRuleOverlap(draft, [activeOther]);
  assert.strictEqual(v.ok, false);
  assert.strictEqual(v.code, 'SETTLEMENT_RULE_OVERLAP');
  const activeSame = { rule_id: 'RULE_A', region_id: 'r1', org_id: 'o1', version: 1, status: 'active', effective_from: null, effective_to: null };
  assert.strictEqual(R.validateRuleOverlap(draft, [activeSame]).ok, true, '同 rule_id 新版本可发布取代旧版');
  const archived = Object.assign({}, activeOther, { status: 'archived' });
  assert.strictEqual(R.validateRuleOverlap(draft, [archived]).ok, true);
  const otherRegion = Object.assign({}, activeOther, { region_id: 'r2' });
  assert.strictEqual(R.validateRuleOverlap(draft, [otherRegion]).ok, true);
  const otherOrg = Object.assign({}, activeOther, { org_id: 'o2' });
  assert.strictEqual(R.validateRuleOverlap(draft, [otherOrg]).ok, true);
  // 时间窗不重叠也不冲突
  const windowed = Object.assign({}, activeOther, { effective_from: 1000, effective_to: 2000 });
  const later = Object.assign({}, draft, { effective_from: 3000, effective_to: 4000 });
  assert.strictEqual(R.validateRuleOverlap(later, [windowed]).ok, true);
});

test('nextRuleVersion: 版本单调递增(空→1; 1/2→3)', () => {
  assert.strictEqual(R.nextRuleVersion([]), 1);
  assert.strictEqual(R.nextRuleVersion([{ version: 1 }, { version: 2 }]), 3);
  assert.strictEqual(R.nextRuleVersion([{ version: 5 }, { version: 2 }]), 6);
});

test('makeIdempotencyKey: order_id|biz_type|ref_id; 空段/含分隔符返回空串', () => {
  assert.strictEqual(R.makeIdempotencyKey('o1', 'platform_fee', 'o1'), 'o1|platform_fee|o1');
  assert.strictEqual(R.makeIdempotencyKey('o1', 'refund_reverse', 'tx1:platform_fee'), 'o1|refund_reverse|tx1:platform_fee');
  assert.strictEqual(R.makeIdempotencyKey('', 'x', 'y'), '');
  assert.strictEqual(R.makeIdempotencyKey('o1', '', 'y'), '');
  assert.strictEqual(R.makeIdempotencyKey('o1', 'x', 'y|z'), '');
});

test('computeRuleSplit: 默认规则(1000bp/partner 0)与 splitOrderAmount 逐分等价(边界覆盖)', () => {
  for (const total of [0, 1, 5, 9, 10, 99, 100, 101, 800, 8000, 8001, 9999, 10000, 123456]) {
    const a = R.computeRuleSplit(total, DEFAULT_RULE);
    const b = splitOrderAmount(total, 1000);
    assert.strictEqual(a.ok, true, 'total=' + total);
    assert.strictEqual(a.platform_fee_fen, b.feeFen, '平台费等价 total=' + total);
    assert.strictEqual(a.provider_income_fen, b.partnerIncomeFen, '服务者余数等价 total=' + total);
    assert.strictEqual(a.partner_share_fen, 0);
    assert.strictEqual(a.platform_fee_fen + a.partner_share_fen + a.provider_income_fen, total, '恒等和 total=' + total);
  }
});

test('computeRuleSplit: gmv+rate_bp 舍入余数归属 rounding_mode(平台/合作方/服务者), 三方和恒等于总额', () => {
  const base = ruleOf({ platform_fee_rate_bp: 3333, partner_share_rate_bp: 3333, provider_share_mode: 'rate_bp', provider_rate_bp: 3334 });
  for (const total of [1, 2, 3, 7, 100, 101, 999, 8001]) {
    for (const owner of ['platform', 'partner', 'provider']) {
      const s = R.computeRuleSplit(total, ruleOf(Object.assign({}, base, { rounding_mode: owner })));
      assert.strictEqual(s.ok, true);
      assert.strictEqual(s.platform_fee_fen + s.partner_share_fen + s.provider_income_fen, total, `total=${total} owner=${owner}`);
      assert.ok(s.platform_fee_fen >= 0 && s.partner_share_fen >= 0 && s.provider_income_fen >= 0);
    }
  }
  // total=100: round(33.33)=33, 33, 33 → 和 99, 余数 1 归 rounding_mode owner
  const sp = R.computeRuleSplit(100, ruleOf(Object.assign({}, base, { rounding_mode: 'partner' })));
  assert.strictEqual(sp.rounding_adjust_fen, 1);
  assert.strictEqual(sp.partner_share_fen, 34);
  const sf = R.computeRuleSplit(100, ruleOf(Object.assign({}, base, { rounding_mode: 'platform' })));
  assert.strictEqual(sf.platform_fee_fen, 34);
});

test('computeRuleSplit: platform_fee 基数 partner 从平台佣金内分润, provider 得 gmv 余数', () => {
  const r = ruleOf({ share_base: 'platform_fee', platform_fee_rate_bp: 1000, partner_share_rate_bp: 3000, provider_share_mode: 'remainder' });
  const s = R.computeRuleSplit(10000, r);
  assert.strictEqual(s.ok, true);
  assert.strictEqual(s.gross_platform_fee_fen, 1000);
  assert.strictEqual(s.partner_share_fen, 300);
  assert.strictEqual(s.platform_fee_fen, 700);
  assert.strictEqual(s.provider_income_fen, 9000);
  assert.strictEqual(s.platform_fee_fen + s.partner_share_fen + s.provider_income_fen, 10000);
});

test('computeRuleSplit: 不平衡规则拒绝(SETTLEMENT_RULE_UNBALANCED)与负总额拒绝', () => {
  const bad = R.computeRuleSplit(10000, ruleOf({ provider_share_mode: 'rate_bp', provider_rate_bp: 100 }));
  assert.strictEqual(bad.ok, false);
  assert.strictEqual(bad.code, 'SETTLEMENT_RULE_UNBALANCED');
  const neg = R.computeRuleSplit(-1, DEFAULT_RULE);
  assert.strictEqual(neg.ok, false);
  assert.strictEqual(neg.code, 'SETTLEMENT_RULE_BAD_FIELD');
});

test('refundReversal: proportional 部分退款累计不超原额; 全额退清空; 其他策略优先级', () => {
  const base = { originalPlatformFeeFen: 800, originalPartnerShareFen: 200, paidFen: 8000, refundFen: 4000, alreadyReversedPlatformFen: 0, alreadyReversedPartnerFen: 0 };
  const r1 = R.refundReversal(Object.assign({}, base, { policy: 'proportional' }));
  assert.strictEqual(r1.platform_fee_fen, 400);
  assert.strictEqual(r1.partner_share_fen, 100);
  // 第二次部分退款(先冲了 400/100), 剩余 400/100; 再退 4000 → 各冲 400/100 → 累计=原额
  const r2 = R.refundReversal(Object.assign({}, base, { alreadyReversedPlatformFen: 400, alreadyReversedPartnerFen: 100, policy: 'proportional' }));
  assert.strictEqual(r2.platform_fee_fen, 400);
  assert.strictEqual(r2.partner_share_fen, 100);
  // 已全额冲回后再退 → 0(不超原额)
  const r3 = R.refundReversal(Object.assign({}, base, { alreadyReversedPlatformFen: 800, alreadyReversedPartnerFen: 200, policy: 'proportional' }));
  assert.strictEqual(r3.platform_fee_fen, 0);
  assert.strictEqual(r3.partner_share_fen, 0);
  // platform_first: 平台费优先冲
  const pf = R.refundReversal(Object.assign({}, base, { refundFen: 1000, policy: 'platform_first' })); // 目标 (800+200)*1000/8000=125
  assert.strictEqual(pf.platform_fee_fen, 125);
  assert.strictEqual(pf.partner_share_fen, 0);
  // partner_first: 合作方优先冲
  const qf = R.refundReversal(Object.assign({}, base, { refundFen: 800, policy: 'partner_first' })); // 目标 100 → 全部合作方
  assert.strictEqual(qf.platform_fee_fen, 0);
  assert.strictEqual(qf.partner_share_fen, 100);
  // none / provider_first: 不冲平台/合作方台账
  assert.deepStrictEqual(R.refundReversal(Object.assign({}, base, { policy: 'none' })), { platform_fee_fen: 0, partner_share_fen: 0 });
  assert.deepStrictEqual(R.refundReversal(Object.assign({}, base, { policy: 'provider_first' })), { platform_fee_fen: 0, partner_share_fen: 0 });
  // paid=0 / refund=0 防御
  assert.deepStrictEqual(R.refundReversal(Object.assign({}, base, { paidFen: 0 })), { platform_fee_fen: 0, partner_share_fen: 0 });
});

test('summarizeLedger: credit/debit 按 target 归属净额; 排除 pending; 收集规则版本', () => {
  const rows = [
    { biz_type: 'platform_fee', direction: 'credit', amount_fen: 800, status: 'settled_mock', rule_version: 1 },
    { biz_type: 'platform_fee', direction: 'credit', amount_fen: 900, status: 'settled_mock', rule_version: null },
    { biz_type: 'partner_share', direction: 'credit', amount_fen: 200, status: 'settled_mock', rule_version: 1 },
    { biz_type: 'refund_reverse', direction: 'debit', amount_fen: 400, target_biz_type: 'platform_fee', status: 'settled_mock', rule_version: 1 },
    { biz_type: 'refund_reverse', direction: 'debit', amount_fen: 100, target_biz_type: 'partner_share', status: 'settled_mock', rule_version: 1 },
    { biz_type: 'penalty', direction: 'debit', amount_fen: 50, target_biz_type: 'platform_fee', status: 'settled_mock' },
    { biz_type: 'platform_fee', direction: 'credit', amount_fen: 999, status: 'pending' },
    { biz_type: 'platform_fee', direction: 'credit', amount_fen: 999, status: 'settled_mock', is_deleted: true }
  ];
  const s = R.summarizeLedger(rows);
  assert.strictEqual(s.platform_fee_fen, 800 + 900 - 400 - 50);
  assert.strictEqual(s.partner_share_fen, 200 - 100);
  assert.strictEqual(s.refund_reverse_fen, 500);
  assert.strictEqual(s.penalty_fen, 50);
  assert.deepStrictEqual(s.rule_versions, ['1']);
});

test('computePayable: partner 对账单=partner_share+adjustment; platform 对账单=platform_fee+adjustment', () => {
  const t = { platform_fee_fen: 1700, partner_share_fen: 300 };
  assert.strictEqual(R.computePayable('platform', t, 0), 1700);
  assert.strictEqual(R.computePayable('partner', t, 0), 300);
  assert.strictEqual(R.computePayable('platform', t, -100), 1600);
});

test('checkStatementBalance: 台账=对账单通过; 不一致 → STATEMENT_NOT_BALANCED(附 diffs)', () => {
  const st = { platform_fee_fen: 1700, partner_share_fen: 0 };
  const ok = R.checkStatementBalance(st, { platform_fee_fen: 1700, partner_share_fen: 0 });
  assert.strictEqual(ok.ok, true);
  const bad = R.checkStatementBalance(st, { platform_fee_fen: 1600, partner_share_fen: 100 });
  assert.strictEqual(bad.ok, false);
  assert.strictEqual(bad.code, 'STATEMENT_NOT_BALANCED');
  assert.strictEqual(bad.diffs.length, 2);
});

test('canTransitionStatement: 状态机 draft→confirmed→(disputed→confirmed)*→paid_simulated→closed; closed 终态; paid 禁止', () => {
  assert.strictEqual(R.canTransitionStatement('draft', 'confirmed').ok, true);
  assert.strictEqual(R.canTransitionStatement('draft', 'disputed').ok, true);
  assert.strictEqual(R.canTransitionStatement('draft', 'paid_simulated').code, 'STATEMENT_BAD_TRANSITION');
  assert.strictEqual(R.canTransitionStatement('confirmed', 'paid_simulated').ok, true);
  assert.strictEqual(R.canTransitionStatement('confirmed', 'disputed').ok, true);
  assert.strictEqual(R.canTransitionStatement('disputed', 'confirmed').ok, true);
  assert.strictEqual(R.canTransitionStatement('disputed', 'paid_simulated').code, 'STATEMENT_BAD_TRANSITION');
  assert.strictEqual(R.canTransitionStatement('paid_simulated', 'closed').ok, true);
  assert.strictEqual(R.canTransitionStatement('paid_simulated', 'confirmed').code, 'STATEMENT_BAD_TRANSITION');
  for (const to of ['draft', 'confirmed', 'disputed', 'paid_simulated', 'closed']) {
    assert.strictEqual(R.canTransitionStatement('closed', to).code, 'STATEMENT_CLOSED');
  }
  assert.strictEqual(R.canTransitionStatement('confirmed', 'paid').code, 'STATEMENT_PAID_FORBIDDEN');
});

test('validatePeriod: 合法区间通过; 反序/非整数/过早/超 400 天 → STATEMENT_BAD_PERIOD', () => {
  const ok = R.validatePeriod({ period_start: 1796083200000, period_end: 1798761600000 });
  assert.strictEqual(ok.ok, true);
  assert.strictEqual(R.validatePeriod({ period_start: 1798761600000, period_end: 1796083200000 }).code, 'STATEMENT_BAD_PERIOD');
  assert.strictEqual(R.validatePeriod({ period_start: 'x', period_end: 1798761600000 }).code, 'STATEMENT_BAD_PERIOD');
  assert.strictEqual(R.validatePeriod({ period_start: 1000, period_end: 2000 }).code, 'STATEMENT_BAD_PERIOD');
  assert.strictEqual(R.validatePeriod({ period_start: 1796083200000, period_end: 1796083200000 + 401 * 86400000 }).code, 'STATEMENT_BAD_PERIOD');
});

test('validateAdjustmentReview: maker≠checker 通过; 同人 ADJUSTMENT_SELF_REVIEW; 缺账号 ADJUSTMENT_NEED_ACCOUNT', () => {
  assert.strictEqual(R.validateAdjustmentReview({ maker: 'fin1', checker: 'fin2' }).ok, true);
  assert.strictEqual(R.validateAdjustmentReview({ maker: 'fin1', checker: 'fin1' }).code, 'ADJUSTMENT_SELF_REVIEW');
  assert.strictEqual(R.validateAdjustmentReview({ maker: 'fin1', checker: '' }).code, 'ADJUSTMENT_NEED_ACCOUNT');
  assert.strictEqual(R.validateAdjustmentReview({ maker: '', checker: 'fin2' }).code, 'ADJUSTMENT_NEED_ACCOUNT');
});

test('buildReconcile: 订单金额/台账=对账单 checks + paid 不等入差异队列 + 服务者应得提示项', () => {
  const orders = [
    { _id: 'o1', total_fen: 8000, partner_income_fen: 7200, tip_total_fen: 0, fund: { paid_fen: 8000, refunded_fen: 0 } },
    { _id: 'o2', total_fen: 10000, partner_income_fen: 9000, tip_total_fen: 500, fund: { paid_fen: 9500, refunded_fen: 0 } }
  ];
  const out = R.buildReconcile({
    orders,
    ledgerSummary: { platform_fee_fen: 1800, partner_share_fen: 0 },
    statement: { platform_fee_fen: 1800, partner_share_fen: 0 },
    withdrawFen: 10000
  });
  const checks = {};
  out.checks.forEach((c) => { checks[c.key] = c; });
  assert.strictEqual(checks.order_amount.ok, false);
  assert.strictEqual(checks.order_amount.expected_fen, 18000);
  assert.strictEqual(checks.order_amount.actual_fen, 17500);
  assert.strictEqual(checks.ledger_vs_statement.ok, true);
  assert.strictEqual(checks.provider_earnings.informational, true);
  assert.strictEqual(checks.provider_earnings.expected_fen, 7200 + 9000 + 500);
  assert.strictEqual(out.diffs.length, 1);
  assert.strictEqual(out.diffs[0].type, 'ORDER_PAID_MISMATCH');
  assert.strictEqual(out.diffs[0].diff_fen, -500);
});
