// partner_org_rules.test.js — TP-6 合作方管理纯规则单测(状态机/资质/版本化/双人复核/终止 SOP/敏感加密)
const test = require('node:test');
const assert = require('node:assert');
const R = require('./partner_org_rules');

const KEY = 'a'.repeat(64);
const DAY = 86400000;
const NOW = 1800000000000;

function applyInput(over) {
  return Object.assign({
    name: '成都测试合作方', service_city_codes: ['REGION_TEST_A'],
    unified_social_credit_code: '91510100TEST000001', legal_rep: '张三',
    contact: '13800001234', settlement_account: '6222021234567890123'
  }, over || {});
}
function contractInput(over) {
  return Object.assign({
    contract_no: 'HT-2027-001', contract_party: '平台主体', after_sales_party: '区域售后主体',
    compensation_party: '赔付责任主体', invoice_profile: 'platform', dpa_signed: false
  }, over || {});
}

test('canTransitionOrg: 全链路合法迁移通过, 终态/跳级/非法状态拒绝', () => {
  const okPairs = [
    ['applied', 'reviewing'], ['applied', 'rejected'], ['reviewing', 'approved'], ['reviewing', 'rejected'],
    ['approved', 'active'], ['active', 'pending_renewal'], ['active', 'suspended'], ['active', 'terminated'],
    ['pending_renewal', 'active'], ['pending_renewal', 'suspended'], ['pending_renewal', 'terminated'],
    ['suspended', 'active'], ['suspended', 'terminated']
  ];
  for (const p of okPairs) assert.strictEqual(R.canTransitionOrg(p[0], p[1]).ok, true, p.join('→'));
  assert.strictEqual(R.canTransitionOrg('applied', 'active').code, 'ORG_STATUS_TRANSITION_FORBIDDEN');
  assert.strictEqual(R.canTransitionOrg('terminated', 'active').code, 'ORG_STATUS_TRANSITION_FORBIDDEN');
  assert.strictEqual(R.canTransitionOrg('rejected', 'active').code, 'ORG_STATUS_TRANSITION_FORBIDDEN');
  assert.strictEqual(R.canTransitionOrg('active', 'approved').code, 'ORG_STATUS_TRANSITION_FORBIDDEN');
  assert.strictEqual(R.canTransitionOrg('bogus', 'active').code, 'ORG_STATUS_INVALID');
});

test('validateApplyFields: 必填校验与 G0-6 占位默认配置生效', () => {
  const v = R.validateApplyFields(applyInput({ service_city_codes: ['REGION_TEST_A', 'REGION_TEST_A', ' REGION_TEST_B '] }));
  assert.strictEqual(v.ok, true);
  assert.deepStrictEqual(v.fields.service_city_codes, ['REGION_TEST_A', 'REGION_TEST_B']);
  assert.strictEqual(v.fields.manage_config.deposit_required, true);
  assert.strictEqual(v.fields.manage_config.deposit_fen, 2000000);
  assert.deepStrictEqual(v.fields.manage_config.qualification_required, ['license', 'training']);
  assert.strictEqual(v.fields.manage_config.after_sales_sla.accept_h, 24);
  assert.strictEqual(R.validateApplyFields(applyInput({ name: '' })).code, 'PARTNER_ORG_BAD_FIELD');
  assert.strictEqual(R.validateApplyFields(applyInput({ service_city_codes: [] })).code, 'PARTNER_ORG_BAD_FIELD');
  assert.strictEqual(R.validateApplyFields(applyInput({ contact: '' })).code, 'PARTNER_ORG_BAD_FIELD');
  assert.strictEqual(R.validateApplyFields(applyInput({ contract_no: 'x'.repeat(65) })).code, 'PARTNER_ORG_BAD_FIELD');
});

test('validateApplyFields: 非法配置覆盖/非法资质类型拒绝', () => {
  assert.strictEqual(R.validateApplyFields(applyInput({ deposit_required: false, deposit_fen: 100 })).code, 'PARTNER_CONFIG_BAD_FIELD');
  assert.strictEqual(R.validateApplyFields(applyInput({ deposit_required: true, deposit_fen: 0 })).code, 'PARTNER_CONFIG_BAD_FIELD');
  assert.strictEqual(R.validateApplyFields(applyInput({ qualification_required: ['bogus'] })).code, 'PARTNER_CONFIG_BAD_FIELD');
  assert.strictEqual(R.validateApplyFields(applyInput({ insurance_required: true, insurance_min_coverage_fen: 0 })).code, 'PARTNER_CONFIG_BAD_FIELD');
  const ok = R.validateApplyFields(applyInput({ qualification_required: ['license'], deposit_required: false, deposit_fen: 0, insurance_required: false, insurance_min_coverage_fen: 0 }));
  assert.strictEqual(ok.ok, true);
  assert.strictEqual(ok.fields.manage_config.deposit_required, false);
});

test('mergeManageConfig/validateManageConfig: 嵌套 sla/penalty 合并与非法值拒绝', () => {
  const merged = R.mergeManageConfig(R.defaultManageConfig(), { after_sales_sla: { accept_h: 12 }, penalty_cap: { single_max_fen: 5000 } });
  assert.strictEqual(merged.after_sales_sla.accept_h, 12);
  assert.strictEqual(merged.after_sales_sla.first_response_h, 2);
  assert.strictEqual(merged.penalty_cap.single_max_fen, 5000);
  assert.strictEqual(merged.penalty_cap.order_rate_bp, 1000);
  assert.strictEqual(R.validateManageConfig(merged).ok, true);
  assert.strictEqual(R.validateManageConfig(R.mergeManageConfig(merged, { after_sales_sla: { close_h: 0 } })).code, 'PARTNER_CONFIG_BAD_FIELD');
  assert.strictEqual(R.validateManageConfig(R.mergeManageConfig(merged, { penalty_cap: { single_max_fen: -1 } })).code, 'PARTNER_CONFIG_BAD_FIELD');
  assert.strictEqual(R.validateManageConfig(R.mergeManageConfig(merged, { insurance_claim_process: 'x'.repeat(501) })).code, 'PARTNER_CONFIG_BAD_FIELD');
  assert.strictEqual(R.validateManageConfig(R.mergeManageConfig(merged, { deposit_required: 'yes' })).code, 'PARTNER_CONFIG_BAD_FIELD');
});

test('validateContractFields/mergeContractFields: 必填/DPA 时间默认/非法拒绝', () => {
  const v = R.validateContractFields(contractInput({ dpa_signed: true }), { now: NOW });
  assert.strictEqual(v.ok, true);
  assert.strictEqual(v.fields.dpa_signed, true);
  assert.strictEqual(v.fields.dpa_signed_at, NOW);
  const off = R.validateContractFields(contractInput({ dpa_signed: false, dpa_signed_at: NOW }), { now: NOW });
  assert.strictEqual(off.fields.dpa_signed_at, null);
  const keep = R.validateContractFields(contractInput({ dpa_signed: true, dpa_signed_at: NOW - 100 }), { now: NOW });
  assert.strictEqual(keep.fields.dpa_signed_at, NOW - 100);
  assert.strictEqual(R.validateContractFields(contractInput({ contract_party: '' }), { now: NOW }).code, 'PARTNER_CONTRACT_BAD_FIELD');
  assert.strictEqual(R.validateContractFields(contractInput({ after_sales_party: '' }), { now: NOW }).code, 'PARTNER_CONTRACT_BAD_FIELD');
  assert.strictEqual(R.validateContractFields(contractInput({ e_sign_ref: 'x'.repeat(129) }), { now: NOW }).code, 'PARTNER_CONTRACT_BAD_FIELD');
  const merged = R.mergeContractFields(contractInput(), { contract_no: 'HT-2027-002' });
  assert.strictEqual(merged.contract_no, 'HT-2027-002');
  assert.strictEqual(merged.contract_party, '平台主体');
});

test('canViewUserData: 未签 DPA 不可见用户数据, 终止/驳回后不可见', () => {
  assert.strictEqual(R.canViewUserData(null), false);
  assert.strictEqual(R.canViewUserData({ dpa_signed: false, status: 'active' }), false);
  assert.strictEqual(R.canViewUserData({ dpa_signed: true, status: 'active' }), true);
  assert.strictEqual(R.canViewUserData({ dpa_signed: true, status: 'suspended' }), true);
  assert.strictEqual(R.canViewUserData({ dpa_signed: true, status: 'terminated' }), false);
  assert.strictEqual(R.canViewUserData({ dpa_signed: true, status: 'rejected' }), false);
});

test('validateQualificationFields: 类型/有效期/文件校验', () => {
  const v = R.validateQualificationFields({ type: 'license', cert_no: '91510100TEST000001', issuing_authority: '市场监管局', valid_from: NOW - DAY, valid_to: NOW + 365 * DAY, file_ids: ['cloud://a', 'cloud://a', 'cloud://b'] });
  assert.strictEqual(v.ok, true);
  assert.deepStrictEqual(v.fields.file_ids, ['cloud://a', 'cloud://b']);
  assert.strictEqual(R.validateQualificationFields({ type: 'bogus', cert_no: 'x', valid_from: 1, valid_to: 2 }).code, 'QUALIFICATION_BAD_FIELD');
  assert.strictEqual(R.validateQualificationFields({ type: 'license', cert_no: '', valid_from: 1, valid_to: 2 }).code, 'QUALIFICATION_BAD_FIELD');
  assert.strictEqual(R.validateQualificationFields({ type: 'license', cert_no: 'x', valid_from: 100, valid_to: 100 }).code, 'QUALIFICATION_BAD_FIELD');
  assert.strictEqual(R.validateQualificationFields({ type: 'license', cert_no: 'x', valid_from: 1, valid_to: 2, file_ids: 'cloud://a' }).code, 'QUALIFICATION_BAD_FIELD');
});

test('isQualificationExpired: 仅 approved 且 valid_to < now 判过期', () => {
  assert.strictEqual(R.isQualificationExpired({ status: 'approved', valid_to: NOW - 1 }, NOW), true);
  assert.strictEqual(R.isQualificationExpired({ status: 'approved', valid_to: NOW + 1 }, NOW), false);
  assert.strictEqual(R.isQualificationExpired({ status: 'pending', valid_to: NOW - 1 }, NOW), false);
  assert.strictEqual(R.isQualificationExpired({ status: 'approved', valid_to: null }, NOW), false);
  assert.strictEqual(R.isQualificationExpired(null, NOW), false);
});

test('computeQualificationStatus: 缺/待审/通过/过期四态计算', () => {
  const org = { qualification_required: ['license', 'training'] };
  assert.strictEqual(R.computeQualificationStatus(org, [], NOW).status, 'insufficient');
  assert.strictEqual(R.computeQualificationStatus(org, [{ type: 'license', status: 'pending', valid_to: NOW + DAY }], NOW).status, 'pending');
  const both = [
    { type: 'license', status: 'approved', valid_to: NOW + DAY },
    { type: 'training', status: 'approved', valid_to: NOW + 2 * DAY }
  ];
  assert.strictEqual(R.computeQualificationStatus(org, both, NOW).status, 'approved');
  const expired = [
    { type: 'license', status: 'approved', valid_to: NOW - 1 },
    { type: 'training', status: 'approved', valid_to: NOW + 2 * DAY }
  ];
  const r = R.computeQualificationStatus(org, expired, NOW);
  assert.strictEqual(r.status, 'expired');
  assert.deepStrictEqual(r.expired, ['license']);
  assert.strictEqual(R.computeQualificationStatus({ qualification_required: [] }, [], NOW).status, 'approved');
  assert.strictEqual(R.computeQualificationStatus(org, [{ type: 'license', status: 'expired', valid_to: NOW - 1 }], NOW).status, 'expired');
});

test('evaluateQualificationGate: 过期 → QUALIFICATION_EXPIRED, 缺/待审 → QUALIFICATION_MISSING', () => {
  const org = { qualification_required: ['license'] };
  assert.strictEqual(R.evaluateQualificationGate(org, [{ type: 'license', status: 'approved', valid_to: NOW + DAY }], NOW).ok, true);
  const exp = R.evaluateQualificationGate(org, [{ type: 'license', status: 'approved', valid_to: NOW - 1 }], NOW);
  assert.strictEqual(exp.ok, false);
  assert.strictEqual(exp.code, 'QUALIFICATION_EXPIRED');
  const miss = R.evaluateQualificationGate(org, [], NOW);
  assert.strictEqual(miss.ok, false);
  assert.strictEqual(miss.code, 'QUALIFICATION_MISSING');
  const pend = R.evaluateQualificationGate(org, [{ type: 'license', status: 'pending', valid_to: NOW + DAY }], NOW);
  assert.strictEqual(pend.code, 'QUALIFICATION_MISSING');
  assert.strictEqual(R.evaluateQualificationGate({ qualification_required: [] }, [], NOW).ok, true);
});

test('validateReview: start/approve/reject 流转校验与驳回原因必填', () => {
  assert.strictEqual(R.validateReview({ decision: 'start', current_status: 'applied' }).next_status, 'reviewing');
  assert.strictEqual(R.validateReview({ decision: 'start', current_status: 'approved' }).code, 'ORG_STATUS_TRANSITION_FORBIDDEN');
  assert.strictEqual(R.validateReview({ decision: 'approve', current_status: 'reviewing' }).next_status, 'approved');
  assert.strictEqual(R.validateReview({ decision: 'approve', current_status: 'applied' }).code, 'ORG_STATUS_TRANSITION_FORBIDDEN');
  assert.strictEqual(R.validateReview({ decision: 'reject', current_status: 'applied', reason: '资质不全' }).next_status, 'rejected');
  assert.strictEqual(R.validateReview({ decision: 'reject', current_status: 'reviewing', reason: '' }).code, 'ORG_REVIEW_BAD_REASON');
  assert.strictEqual(R.validateReview({ decision: 'pass', current_status: 'applied' }).code, 'ORG_REVIEW_BAD_DECISION');
});

test('validateQualificationReview: 仅 pending 可审核, 驳回须原因', () => {
  assert.strictEqual(R.validateQualificationReview({ decision: 'approve', current_status: 'pending' }).next_status, 'approved');
  assert.strictEqual(R.validateQualificationReview({ decision: 'reject', current_status: 'pending', reason: '证照模糊' }).next_status, 'rejected');
  assert.strictEqual(R.validateQualificationReview({ decision: 'reject', current_status: 'pending', reason: '' }).code, 'QUALIFICATION_BAD_REASON');
  assert.strictEqual(R.validateQualificationReview({ decision: 'approve', current_status: 'approved' }).code, 'QUALIFICATION_BAD_STATUS');
  assert.strictEqual(R.validateQualificationReview({ decision: 'start', current_status: 'pending' }).code, 'QUALIFICATION_BAD_DECISION');
});

test('nextVersion/findSnapshot/appendHistory: 版本单调递增与历史截断保留最新', () => {
  assert.strictEqual(R.nextVersion(0), 1);
  assert.strictEqual(R.nextVersion(undefined), 1);
  assert.strictEqual(R.nextVersion(3), 4);
  let hist = [];
  for (let i = 1; i <= 25; i++) hist = R.appendHistory(hist, { version: i });
  assert.strictEqual(hist.length, 20);
  assert.strictEqual(hist[0].version, 6);
  assert.strictEqual(hist[19].version, 25);
  assert.strictEqual(R.findSnapshot(hist, 10).version, 10);
  assert.strictEqual(R.findSnapshot(hist, 3), null);
});

test('脱敏 helper: 信用代码/法人/联系方式/结算账户', () => {
  assert.strictEqual(R.maskCreditCode('91510100TEST000001'), '9151****0001');
  assert.strictEqual(R.maskCreditCode('SHORT'), 'SH****');
  assert.strictEqual(R.maskPersonName('张三丰'), '张**');
  assert.strictEqual(R.maskContact('13800001234'), '138****1234');
  assert.strictEqual(R.maskContact('028-8888'), '02***88');
  assert.strictEqual(R.maskAccount('6222021234567890123'), '6222****0123');
  assert.strictEqual(R.maskAccount('12345678'), '12****');
});

test('敏感加密: AES-256-GCM 往返/密钥解析优先级/密文篡改与错钥返回空', () => {
  assert.strictEqual(R.resolveSensitiveKey({ partner_aes_key: KEY, phone_aes_key: 'b'.repeat(64) }), KEY);
  assert.strictEqual(R.resolveSensitiveKey({ phone_aes_key: 'b'.repeat(64) }), 'b'.repeat(64));
  assert.strictEqual(R.resolveSensitiveKey({}), '');
  assert.strictEqual(R.resolveSensitiveKey({ partner_aes_key: 'not-hex' }), '');
  const enc = R.encryptSensitive('91510100TEST000001', KEY);
  assert.strictEqual(enc.indexOf('91510100'), -1);
  assert.strictEqual(R.decryptSensitive(enc, KEY), '91510100TEST000001');
  assert.strictEqual(R.decryptSensitive(enc, 'c'.repeat(64)), '');
  assert.strictEqual(R.decryptSensitive(enc.slice(0, enc.length - 2) + 'zz', KEY), '');
  assert.strictEqual(R.decryptSensitive('', KEY), '');
  assert.strictEqual(R.decryptSensitive(enc, 'bad'), '');
});

test('buildSensitiveWrite: 密钥缺失 fail-closed 与密文/掩码补丁', () => {
  const miss = R.buildSensitiveWrite(applyInput(), '');
  assert.strictEqual(miss.ok, false);
  assert.strictEqual(miss.code, 'PARTNER_ENC_KEY_MISSING');
  const bad = R.buildSensitiveWrite(applyInput({ legal_rep: '' }), KEY);
  assert.strictEqual(bad.code, 'PARTNER_ORG_BAD_FIELD');
  const w = R.buildSensitiveWrite(applyInput(), KEY);
  assert.strictEqual(w.ok, true);
  for (const k of R.SENSITIVE_FIELDS) {
    assert.ok(typeof w.patch[k + '_enc'] === 'string' && w.patch[k + '_enc'].length > 40);
    assert.ok(typeof w.patch[k + '_mask'] === 'string' && w.patch[k + '_mask'].length > 0);
    assert.strictEqual(w.patch[k], undefined);
  }
  assert.strictEqual(w.patch.legal_rep_mask, '张**');
  assert.strictEqual(R.decryptSensitive(w.patch.settlement_account_enc, KEY), '6222021234567890123');
});

test('projectOrgForView: 输出永不回明文/密文, 兼容 TP-1 夹具明文按口径现算掩码', () => {
  const w = R.buildSensitiveWrite(applyInput(), KEY);
  const doc = Object.assign({
    _id: 'ORG_X', org_id: 'ORG_X', status: 'active', dpa_signed: false,
    config_history: [1], contract_history: [1], manage_config: {}, termination: null, deposit_transactions: []
  }, w.patch, { settlement_account: 'SHOULD_NOT_LEAK' });
  const view = R.projectOrgForView(doc);
  for (const k of R.SENSITIVE_FIELDS) {
    assert.strictEqual(view[k], undefined);
    assert.strictEqual(view[k + '_enc'], undefined);
    assert.ok(view[k + '_mask']);
  }
  assert.strictEqual(view.has_sensitive_enc, true);
  assert.strictEqual(view.user_data_visible, false);
  assert.ok(Array.isArray(view.config_history));
  const sum = R.projectOrgForView(doc, { summary: true });
  assert.strictEqual(sum.config_history, undefined);
  assert.strictEqual(sum.manage_config, undefined);
  const fixture = R.projectOrgForView({ _id: 'fx_org_1', org_id: 'ORG_TEST_1', status: 'active', unified_social_credit_code: 'TEST-FIXTURE-NO-REAL-ENTITY', legal_rep: '测试（夹具）', contact: 'TEST-FIXTURE' });
  assert.strictEqual(fixture.has_sensitive_enc, false);
  assert.strictEqual(fixture.unified_social_credit_code_mask, 'TEST****TITY');
  assert.strictEqual(fixture.legal_rep_mask, '测**');
  assert.strictEqual(fixture.settlement_account_mask, '');
});

test('projectQualificationForView: cert_no 明文与密文均剥离', () => {
  const v = R.projectQualificationForView({ qual_id: 'q1', type: 'license', cert_no: '91510100TEST000001', cert_no_enc: 'deadbeef', status: 'approved' });
  assert.strictEqual(v.cert_no, undefined);
  assert.strictEqual(v.cert_no_enc, undefined);
  assert.strictEqual(v.cert_no_mask, '9151****0001');
  const v2 = R.projectQualificationForView({ qual_id: 'q2', cert_no_mask: 'AB**CD', cert_no_enc: 'deadbeef' });
  assert.strictEqual(v2.cert_no_mask, 'AB**CD');
});

test('validateDepositDisposition: 免押/退还/扣罚与双人复核强制', () => {
  const no = R.validateDepositDisposition({ required: false, deposit_fen: 0, maker: 'ops1' });
  assert.strictEqual(no.ok, true);
  assert.strictEqual(no.result.disposition, 'not_required');
  assert.strictEqual(R.validateDepositDisposition({ required: true, deposit_fen: 100000, disposition: 'refund', maker: 'ops1', checker: '', reason: '终止退还' }).code, 'DEPOSIT_DUAL_REVIEW_REQUIRED');
  assert.strictEqual(R.validateDepositDisposition({ required: true, deposit_fen: 100000, disposition: 'refund', maker: 'ops1', checker: 'ops1', reason: '终止退还' }).code, 'DEPOSIT_DUAL_REVIEW_REQUIRED');
  assert.strictEqual(R.validateDepositDisposition({ required: true, deposit_fen: 100000, disposition: 'deduct', deduct_fen: 100001, maker: 'ops1', checker: 'ops2', reason: '扣罚' }).code, 'DEPOSIT_BAD_AMOUNT');
  assert.strictEqual(R.validateDepositDisposition({ required: true, deposit_fen: 100000, disposition: 'refund', maker: 'ops1', checker: 'ops2', reason: '' }).code, 'DEPOSIT_BAD_REASON');
  assert.strictEqual(R.validateDepositDisposition({ required: true, deposit_fen: 100000, disposition: 'bogus', maker: 'ops1', checker: 'ops2', reason: 'x' }).code, 'DEPOSIT_BAD_DISPOSITION');
  const ded = R.validateDepositDisposition({ required: true, deposit_fen: 100000, disposition: 'deduct', deduct_fen: 30000, maker: 'ops1', checker: 'ops2', reason: '违约扣罚' });
  assert.strictEqual(ded.ok, true);
  assert.strictEqual(ded.result.refund_fen, 70000);
  assert.strictEqual(ded.result.deduct_fen, 30000);
  const ref = R.validateDepositDisposition({ required: true, deposit_fen: 100000, disposition: 'refund', maker: 'ops1', checker: 'ops2', reason: '终止退还' });
  assert.strictEqual(ref.result.refund_fen, 100000);
  assert.strictEqual(ref.result.deduct_fen, 0);
});

test('终止 SOP: 计划初始化/冻结天数校验/步骤推进与完成判定', () => {
  assert.strictEqual(R.validateTerminationStart({}).freeze_days, 30);
  assert.strictEqual(R.validateTerminationStart({ freeze_days: 7 }).freeze_days, 7);
  assert.strictEqual(R.validateTerminationStart({ freeze_days: 0 }).code, 'TERMINATION_BAD_FREEZE_DAYS');
  assert.strictEqual(R.validateTerminationStart({ freeze_days: 91 }).code, 'TERMINATION_BAD_FREEZE_DAYS');
  const plan = R.createTerminationPlan(NOW, { freeze_days: 30, started_by: 'ops1' });
  assert.strictEqual(plan.status, 'in_progress');
  assert.strictEqual(plan.freeze_days, 30);
  assert.strictEqual(R.nextTerminationStep(plan), 'inflight');
  assert.strictEqual(R.isTerminationComplete(plan), false);
  assert.deepStrictEqual(R.completedTerminationSteps(plan), []);
  for (const s of R.TERMINATION_STEPS) plan.steps[s] = true;
  assert.strictEqual(R.isTerminationComplete(plan), true);
  assert.strictEqual(R.nextTerminationStep(plan), '');
  assert.deepStrictEqual(R.completedTerminationSteps(plan), R.TERMINATION_STEPS.slice());
});

test('validateTerminationStep: 顺序/在途单/冻结期/保证金双人/发票/数据交还全路径', () => {
  const org = { deposit_required: true, deposit_fen: 100000 };
  let plan = R.createTerminationPlan(NOW, { freeze_days: 30, started_by: 'ops1' });
  const mk = (extra) => Object.assign({ termination: plan, org, now: NOW, maker: 'ops1' }, extra || {});
  assert.strictEqual(R.validateTerminationStep(mk({ step: 'invoice', params: {} })).code, 'TERMINATION_STEP_ORDER');
  assert.strictEqual(R.validateTerminationStep(mk({ step: 'inflight', params: { open_orders: 0 } })).code, 'TERMINATION_BAD_NOTE');
  assert.strictEqual(R.validateTerminationStep(mk({ step: 'inflight', params: { open_orders: 2, inflight_note: '在途两单' } })).code, 'TERMINATION_INFLIGHT_PENDING');
  const s1 = R.validateTerminationStep(mk({ step: 'inflight', params: { open_orders: 2, inflight_handled: true, inflight_note: '在途两单已改派' } }));
  assert.strictEqual(s1.ok, true);
  assert.strictEqual(s1.patch.inflight_open_orders, 2);
  assert.strictEqual(R.validateTerminationStep(mk({ step: 'inflight', params: { open_orders: 0, inflight_note: '无在途' } })).patch.inflight_handled, false);
  plan = Object.assign({}, plan, { steps: Object.assign({}, plan.steps, { inflight: true }) });
  const s2 = R.validateTerminationStep(mk({ step: 'settlement_freeze', params: { freeze_days: 30 } }));
  assert.strictEqual(s2.ok, true);
  assert.strictEqual(s2.patch.freeze_until, NOW + 30 * DAY);
  plan = Object.assign({}, plan, { freeze_until: s2.patch.freeze_until, steps: Object.assign({}, plan.steps, { settlement_freeze: true }) });
  const frozen = R.validateTerminationStep(mk({ step: 'deposit', params: { deposit_disposition: 'refund', checker_account: 'ops2', reason: '终止退还' } }));
  assert.strictEqual(frozen.code, 'TERMINATION_FREEZE_ACTIVE');
  const sameChecker = R.validateTerminationStep(mk({ step: 'deposit', drill: true, params: { deposit_disposition: 'refund', checker_account: 'ops1', reason: '终止退还' } }));
  assert.strictEqual(sameChecker.code, 'DEPOSIT_DUAL_REVIEW_REQUIRED');
  const s3 = R.validateTerminationStep(mk({ step: 'deposit', drill: true, params: { deposit_disposition: 'deduct', deduct_fen: 30000, checker_account: 'ops2', deposit_reason: '违约扣罚(演练)' } }));
  assert.strictEqual(s3.ok, true);
  assert.strictEqual(s3.patch.drill, true);
  assert.strictEqual(s3.patch.deposit.refund_fen, 70000);
  plan = Object.assign({}, plan, { steps: Object.assign({}, plan.steps, { deposit: true }) });
  assert.strictEqual(R.validateTerminationStep(mk({ step: 'invoice', params: {} })).code, 'TERMINATION_INVOICE_NOT_SETTLED');
  assert.strictEqual(R.validateTerminationStep(mk({ step: 'invoice', params: { invoice_settled: true, invoice_note: '已结清' } })).ok, true);
  plan = Object.assign({}, plan, { steps: Object.assign({}, plan.steps, { invoice: true }) });
  assert.strictEqual(R.validateTerminationStep(mk({ step: 'data_return', params: { data_return_mode: 'bogus' } })).code, 'TERMINATION_DATA_RETURN_INVALID');
  assert.strictEqual(R.validateTerminationStep(mk({ step: 'data_return', params: { data_return_mode: 'delete', data_return_note: '依 DPA 删除' } })).ok, true);
  const done = Object.assign({}, plan, { steps: Object.assign({}, plan.steps, { inflight: true, settlement_freeze: true, deposit: true, invoice: true, data_return: true }) });
  const idem = R.validateTerminationStep(mk({ termination: done, step: 'inflight', params: {} }));
  assert.strictEqual(idem.idempotent, true);
  assert.strictEqual(R.validateTerminationStep(mk({ termination: Object.assign({}, plan, { status: 'completed' }), step: 'inflight', params: {} })).code, 'TERMINATION_NOT_STARTED');
  assert.strictEqual(R.validateTerminationStep(mk({ step: 'bogus', params: {} })).code, 'TERMINATION_BAD_STEP');
});
