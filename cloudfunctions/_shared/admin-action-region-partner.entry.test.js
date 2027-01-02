// admin-action 入口契约测试 · TP-6 区域联营合作方管理独立模块(入驻/审核/资质/配置与合同版本化/保证金双人复核/终止 SOP)
// 只增不改：拦截 wx-server-sdk，断言「event 输入 → 返回 code / 存储写入」契约，零运行时改动。
const test = require('node:test');
const assert = require('node:assert');
const Module = require('module');
const { makeSdk } = require('./_mock_sdk');
const { resolveScope, canScopeAccess } = require('./admin_scope');
const R = require('./partner_org_rules');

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
const DAY = 86400000;
const KEY = 'a'.repeat(64);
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
    settlement_account: 'TEST-FIXTURE', invoice_profile: 'platform',
    deposit_required: false, deposit_fen: 0, insurance_required: false, qualification_required: [],
    training_cert_required: false, qualification_status: 'approved', status: 'active',
    started_at: NOW - 1000, ended_at: null, created_by: 'tp1-fixture', created_at: NOW - 1000, updated_at: NOW - 1000, is_test: true
  };
}
function makeStore() {
  return {
    admin_config: { global: { env: 'dev', admin_openids: [ADMIN], dev_until: NOW + 7200e3, phone_aes_key: KEY } },
    admin_accounts: {
      a_ops1: acc('a_ops1', 'ops1', { scope_role: 'P_OPS' }),
      a_ops2: acc('a_ops2', 'ops2', { scope_role: 'P_OPS' }),
      a_audit: acc('a_audit', 'audit1', { scope_role: 'P_AUDIT' }),
      a_radm: acc('a_radm', 'radm1', { scope_role: 'R_ADMIN', org_id: 'ORG_TEST_1', region_ids: [REG_A] }),
      a_rother: acc('a_rother', 'radm2', { scope_role: 'R_ADMIN', org_id: 'ORG_TEST_2', region_ids: [REG_B] }),
      a_rrev: acc('a_rrev', 'rrev1', { scope_role: 'R_REVIEW', org_id: 'ORG_TEST_1', region_ids: [REG_A] }),
      a_rfin: acc('a_rfin', 'rfin1', { scope_role: 'R_FINANCE', org_id: 'ORG_TEST_1', region_ids: [REG_A] })
    },
    admin_web_sessions: {
      tok_ops1: sess('tok_ops1', 'ops1'), tok_ops2: sess('tok_ops2', 'ops2'), tok_audit: sess('tok_audit', 'audit1'),
      tok_radm: sess('tok_radm', 'radm1'), tok_rother: sess('tok_rother', 'radm2'),
      tok_rrev: sess('tok_rrev', 'rrev1'), tok_rfin: sess('tok_rfin', 'rfin1')
    },
    partner_org: {
      fx_org_1: fixtureOrg('fx_org_1', 'ORG_TEST_1', REG_A),
      fx_org_2: fixtureOrg('fx_org_2', 'ORG_TEST_2', REG_B)
    },
    partner_qualification: {},
    region_org_binding: {
      fx_binding_a: { _id: 'fx_binding_a', binding_id: 'BIND_TEST_A', region_id: REG_A, org_id: 'ORG_TEST_1', status: 'active', priority: 1, weight: 1, is_test: true },
      fx_binding_b: { _id: 'fx_binding_b', binding_id: 'BIND_TEST_B', region_id: REG_B, org_id: 'ORG_TEST_2', status: 'active', priority: 1, weight: 1, is_test: true }
    },
    order_main: {}, platform_event: {}, audit_log: {}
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
function applyInput(over) {
  return Object.assign({
    org_id: 'ORG_E2E_1', name: '成都演练合作方', service_city_codes: [REG_A],
    unified_social_credit_code: '91510100E2E0000001', legal_rep: '李四',
    contact: '13900001111', settlement_account: '6222020000000001111',
    qualification_required: ['license'], deposit_required: false, deposit_fen: 0,
    insurance_required: false, insurance_min_coverage_fen: 0, training_cert_required: false
  }, over || {});
}
const APPLY_KEYS = ['org_id', 'name', 'service_city_codes', 'unified_social_credit_code', 'legal_rep', 'contact', 'settlement_account',
  'qualification_required', 'deposit_required', 'deposit_fen', 'insurance_required', 'insurance_min_coverage_fen', 'training_cert_required'];
function applyInputOnly(over) {
  const src = applyInput(over);
  const out = {};
  for (const k of APPLY_KEYS) if (src[k] !== undefined) out[k] = src[k];
  return out;
}

// ───────── 1. 放行表与作用域门 ─────────
test('TP-6 放行表: 新 action 按矩阵登记(P_OPS 写/R_ADMIN 与 R_REVIEW 本合作方提交审核/P_AUDIT 审核/P_FINANCE 无)', () => {
  const ops = resolveScope({ scope_role: 'P_OPS' });
  assert.strictEqual(canScopeAccess(ops, 'partner_org_apply'), true);
  assert.strictEqual(canScopeAccess(ops, 'partner_org_set_status'), true);
  assert.strictEqual(canScopeAccess(ops, 'partner_org_terminate_sop'), true);
  assert.strictEqual(canScopeAccess(ops, 'partner_manage_config_set'), true);
  assert.strictEqual(canScopeAccess(ops, 'partner_contract_set'), true);
  assert.strictEqual(canScopeAccess(ops, 'partner_qualification_expire_scan'), true);
  const radm = resolveScope({ scope_role: 'R_ADMIN', org_id: 'ORG_TEST_1', region_ids: [REG_A] });
  assert.strictEqual(canScopeAccess(radm, 'partner_org_list'), true);
  assert.strictEqual(canScopeAccess(radm, 'partner_org_apply'), true);
  assert.strictEqual(canScopeAccess(radm, 'partner_org_review'), true);
  assert.strictEqual(canScopeAccess(radm, 'partner_qualification_submit'), true);
  assert.strictEqual(canScopeAccess(radm, 'partner_org_set_status'), false);
  assert.strictEqual(canScopeAccess(radm, 'partner_manage_config_set'), false);
  assert.strictEqual(canScopeAccess(radm, 'partner_org_terminate_sop'), false);
  const rrev = resolveScope({ scope_role: 'R_REVIEW', org_id: 'ORG_TEST_1', region_ids: [REG_A] });
  assert.strictEqual(canScopeAccess(rrev, 'partner_org_review'), true);
  assert.strictEqual(canScopeAccess(rrev, 'partner_org_apply'), false);
  const audit = resolveScope({ scope_role: 'P_AUDIT' });
  assert.strictEqual(canScopeAccess(audit, 'partner_org_get'), true);
  assert.strictEqual(canScopeAccess(audit, 'partner_org_review'), true);
  assert.strictEqual(canScopeAccess(audit, 'partner_qualification_review'), true);
  assert.strictEqual(canScopeAccess(audit, 'partner_org_apply'), false);
  const fin = resolveScope({ scope_role: 'P_FINANCE' });
  assert.strictEqual(canScopeAccess(fin, 'partner_org_list'), false);
});

test('作用域门: 无 token fail-closed; R_FINANCE scope_forbidden; R_ADMIN 跨合作方 get/apply 拒绝; 列表仅见本合作方', async () => {
  const store = makeStore();
  const { main } = boot(store);
  const r0 = await main({ action: 'partner_org_list', mock_openid: ADMIN }, {});
  assert.strictEqual(r0.ok, false);
  assert.strictEqual(r0.code, 'scope_fail_closed');
  const r1 = await call(main, 'tok_rfin', 'partner_org_list', {});
  assert.strictEqual(r1.ok, false);
  assert.strictEqual(r1.code, 'scope_forbidden');
  const r2 = await call(main, 'tok_rother', 'partner_org_get', { org_id: 'ORG_TEST_1' });
  assert.strictEqual(r2.ok, false);
  assert.strictEqual(r2.code, 'SCOPE_FORBIDDEN');
  const r3 = await call(main, 'tok_radm', 'partner_org_apply', applyInputOnly({ org_id: 'ORG_TEST_2' }));
  assert.strictEqual(r3.ok, false);
  assert.strictEqual(r3.code, 'SCOPE_FORBIDDEN');
  const r4 = await call(main, 'tok_rother', 'partner_org_list', {});
  assert.strictEqual(r4.ok, true);
  assert.deepStrictEqual(r4.data.list.map((x) => x.org_id), ['ORG_TEST_2']);
  const r5 = await call(main, 'tok_ops1', 'partner_org_list', {});
  assert.strictEqual(r5.ok, true);
  assert.strictEqual(r5.data.total, 2);
  const r6 = await call(main, 'tok_radm', 'partner_org_get', { org_id: 'ORG_TEST_1' });
  assert.strictEqual(r6.ok, true);
  assert.strictEqual(r6.data.org.org_id, 'ORG_TEST_1');
  assert.strictEqual(r6.data.user_data_visible, false);
});

// ───────── 2. 入驻全链路 UAT ─────────
test('入驻全链路 UAT: 申请→审核中→资质提交/审核→复核通过→合同 DPA→启用, 审计前后可追溯', async () => {
  const store = makeStore();
  const { sdk, main } = boot(store);
  const ap = await call(main, 'tok_ops1', 'partner_org_apply', applyInputOnly());
  assert.strictEqual(ap.ok, true, ap.msg);
  assert.strictEqual(ap.data.org.status, 'applied');
  assert.strictEqual(ap.data.org.contact, undefined);
  assert.strictEqual(ap.data.org.contact_mask, '139****1111');
  assert.strictEqual(ap.data.org.has_sensitive_enc, true);
  const dup = await call(main, 'tok_ops1', 'partner_org_apply', applyInputOnly());
  assert.strictEqual(dup.ok, false);
  assert.strictEqual(dup.code, 'ORG_EXISTS');
  const doc = store.partner_org.ORG_E2E_1;
  assert.strictEqual(doc.contact, undefined);
  assert.strictEqual(doc.legal_rep, undefined);
  assert.strictEqual(doc.unified_social_credit_code, undefined);
  assert.strictEqual(doc.settlement_account, undefined);
  assert.strictEqual(R.decryptSensitive(doc.contact_enc, KEY), '13900001111');
  assert.strictEqual(R.decryptSensitive(doc.unified_social_credit_code_enc, KEY), '91510100E2E0000001');

  const early = await call(main, 'tok_audit', 'partner_org_review', { org_id: 'ORG_E2E_1', decision: 'approve' });
  assert.strictEqual(early.ok, false);
  assert.strictEqual(early.code, 'ORG_STATUS_TRANSITION_FORBIDDEN');
  const rs = await call(main, 'tok_audit', 'partner_org_review', { org_id: 'ORG_E2E_1', decision: 'start' });
  assert.strictEqual(rs.ok, true, rs.msg);
  assert.strictEqual(rs.data.status, 'reviewing');

  const qs = await call(main, 'tok_ops1', 'partner_qualification_submit', {
    org_id: 'ORG_E2E_1', type: 'license', cert_no: 'LIC-E2E-0001', issuing_authority: '市场监管局',
    valid_from: NOW - 1000, valid_to: NOW + 365 * DAY, file_ids: ['cloud://lic-1']
  });
  assert.strictEqual(qs.ok, true, qs.msg);
  assert.strictEqual(qs.data.qualification.status, 'pending');
  assert.strictEqual(qs.data.qualification.cert_no, undefined);
  assert.strictEqual(qs.data.qualification.cert_no_enc, undefined);
  assert.ok(qs.data.qualification.cert_no_mask);
  assert.strictEqual(qs.data.org_qualification_status, 'pending');
  const qualId = qs.data.qualification.qual_id;

  const g1 = await call(main, 'tok_audit', 'partner_org_review', { org_id: 'ORG_E2E_1', decision: 'approve' });
  assert.strictEqual(g1.ok, false);
  assert.strictEqual(g1.code, 'QUALIFICATION_MISSING');
  const qr = await call(main, 'tok_audit', 'partner_qualification_review', { qual_id: qualId, decision: 'approve' });
  assert.strictEqual(qr.ok, true, qr.msg);
  assert.strictEqual(qr.data.status, 'approved');
  assert.strictEqual(qr.data.org_qualification_status, 'approved');
  const ra = await call(main, 'tok_audit', 'partner_org_review', { org_id: 'ORG_E2E_1', decision: 'approve' });
  assert.strictEqual(ra.ok, true, ra.msg);
  assert.strictEqual(ra.data.status, 'approved');

  const noContract = await call(main, 'tok_ops1', 'partner_org_set_status', { org_id: 'ORG_E2E_1', status: 'active' });
  assert.strictEqual(noContract.ok, false);
  assert.strictEqual(noContract.code, 'CONTRACT_REQUIRED');
  const ct = await call(main, 'tok_ops1', 'partner_contract_set', {
    org_id: 'ORG_E2E_1', contract_no: 'HT-E2E-001', contract_party: '平台主体甲',
    after_sales_party: '区域售后甲', compensation_party: '赔付主体甲', invoice_profile: 'platform',
    dpa_signed: true, contract_template_version: 'v1', e_sign_ref: 'ES-E2E-1', reason: '签约并完成 DPA 签署'
  });
  assert.strictEqual(ct.ok, true, ct.msg);
  assert.strictEqual(ct.data.contract_version, 1);
  assert.strictEqual(ct.data.user_data_visible, true);
  const act = await call(main, 'tok_ops1', 'partner_org_set_status', { org_id: 'ORG_E2E_1', status: 'active', reason: '启用' });
  assert.strictEqual(act.ok, true, act.msg);
  assert.strictEqual(act.data.status, 'active');

  const got = await call(main, 'tok_audit', 'partner_org_get', { org_id: 'ORG_E2E_1' });
  assert.strictEqual(got.ok, true);
  assert.strictEqual(got.data.org.status, 'active');
  assert.strictEqual(got.data.org.user_data_visible, true);
  assert.strictEqual(got.data.user_data_visible, true);
  assert.strictEqual(got.data.qualification_status_computed.status, 'approved');
  assert.strictEqual(got.data.qualifications.length, 1);
  assert.strictEqual(got.data.qualifications[0].cert_no, undefined);

  const evts = sdk.writes.platform_event || [];
  const types = evts.map((e) => e.data && e.data.type);
  for (const t of ['partner_org_apply', 'partner_org_review', 'partner_qualification_submit', 'partner_qualification_review', 'partner_contract_set', 'partner_org_set_status']) {
    assert.ok(types.indexOf(t) >= 0, 'missing event ' + t);
  }
  const rev = evts.find((e) => e.data && e.data.type === 'partner_org_review' && e.data.payload && e.data.payload.decision === 'approve');
  assert.ok(rev && rev.data.payload.change_before.status === 'reviewing' && rev.data.payload.change_after.status === 'approved');
  const audits = (sdk.writes.audit_log || []).map((a) => a.data && a.data.action);
  assert.ok(audits.indexOf('admin_partner_org_review') >= 0);
  assert.ok(audits.indexOf('admin_partner_org_apply') >= 0);
});

// ───────── 3. 状态机与 CAS ─────────
test('状态机与 CAS: 跳级/直终/非审核态审核拒绝; CAS 冲突 ORG_STATUS_CONFLICT', async () => {
  const store = makeStore();
  const { main } = boot(store);
  const t1 = await call(main, 'tok_ops1', 'partner_org_set_status', { org_id: 'ORG_TEST_1', status: 'terminated', reason: '违规' });
  assert.strictEqual(t1.code, 'ORG_TERMINATE_USE_SOP');
  const t2 = await call(main, 'tok_ops1', 'partner_org_set_status', { org_id: 'ORG_TEST_1', status: 'approved' });
  assert.strictEqual(t2.code, 'ORG_STATUS_TRANSITION_FORBIDDEN');
  const t3 = await call(main, 'tok_ops1', 'partner_org_set_status', { org_id: 'ORG_TEST_1', status: 'suspended' });
  assert.strictEqual(t3.code, 'ORG_REASON_REQUIRED');
  const t4 = await call(main, 'tok_audit', 'partner_org_review', { org_id: 'ORG_TEST_1', decision: 'start' });
  assert.strictEqual(t4.code, 'ORG_STATUS_TRANSITION_FORBIDDEN');
  const t5 = await call(main, 'tok_ops1', 'partner_org_set_status', { org_id: 'ORG_NO_SUCH', status: 'suspended', reason: '暂停' });
  assert.strictEqual(t5.code, 'ORG_NOT_FOUND');

  const store2 = makeStore();
  const b2 = boot(store2, { updateCount: 0 });
  const cas = await call(b2.main, 'tok_ops1', 'partner_org_set_status', { org_id: 'ORG_TEST_1', status: 'suspended', reason: '并发冲突验证' });
  assert.strictEqual(cas.ok, false);
  assert.strictEqual(cas.code, 'ORG_STATUS_CONFLICT');
});

// ───────── 4. 敏感加密与输出投影 ─────────
test('敏感加密与输出投影: 密钥缺失 fail-closed; 夹具兼容掩码且永不回明文/密文', async () => {
  const store = makeStore();
  delete store.admin_config.global.phone_aes_key;
  const b1 = boot(store);
  const miss = await call(b1.main, 'tok_ops1', 'partner_org_apply', applyInputOnly());
  assert.strictEqual(miss.ok, false);
  assert.strictEqual(miss.code, 'PARTNER_ENC_KEY_MISSING');

  const store2 = makeStore();
  const b2 = boot(store2);
  const g = await call(b2.main, 'tok_ops1', 'partner_org_get', { org_id: 'ORG_TEST_1' });
  assert.strictEqual(g.ok, true);
  assert.strictEqual(g.data.org.unified_social_credit_code, undefined);
  assert.strictEqual(g.data.org.unified_social_credit_code_enc, undefined);
  assert.strictEqual(g.data.org.unified_social_credit_code_mask, 'TEST****TITY');
  assert.strictEqual(g.data.org.legal_rep_mask, '测**');
  assert.strictEqual(g.data.org.has_sensitive_enc, false);
  const lst = await call(b2.main, 'tok_ops1', 'partner_org_list', {});
  assert.strictEqual(lst.ok, true);
  assert.strictEqual(lst.data.list[0].unified_social_credit_code, undefined);
  assert.ok(lst.data.list[0].unified_social_credit_code_mask);
});

// ───────── 5. 参数配置版本化与回滚 ─────────
test('配置版本化: 单调递增+历史+回滚追加新版本+原因必填+非法拒绝+权限门', async () => {
  const store = makeStore();
  const { sdk, main } = boot(store);
  const noReason = await call(main, 'tok_ops1', 'partner_manage_config_set', { org_id: 'ORG_TEST_1', config: { deposit_required: true, deposit_fen: 200000 } });
  assert.strictEqual(noReason.code, 'PARTNER_CONFIG_REASON_REQUIRED');
  const bad = await call(main, 'tok_ops1', 'partner_manage_config_set', { org_id: 'ORG_TEST_1', config: { deposit_required: true, deposit_fen: 0 }, reason: '非法组合' });
  assert.strictEqual(bad.code, 'PARTNER_CONFIG_BAD_FIELD');
  const r0 = await call(main, 'tok_radm', 'partner_manage_config_set', { org_id: 'ORG_TEST_1', config: { deposit_required: true, deposit_fen: 200000 }, reason: '区域越权写' });
  assert.strictEqual(r0.code, 'scope_forbidden');
  const v1 = await call(main, 'tok_ops1', 'partner_manage_config_set', { org_id: 'ORG_TEST_1', config: { deposit_required: true, deposit_fen: 200000 }, reason: '开启保证金(占位 2000 元)' });
  assert.strictEqual(v1.ok, true, v1.msg);
  assert.strictEqual(v1.data.config_version, 1);
  assert.strictEqual(v1.data.manage_config.deposit_fen, 200000);
  assert.deepStrictEqual(v1.data.manage_config.qualification_required, []);
  assert.strictEqual(store.partner_org.fx_org_1.deposit_fen, 200000);
  const v2 = await call(main, 'tok_ops1', 'partner_manage_config_set', { org_id: 'ORG_TEST_1', config: { deposit_fen: 300000 }, reason: '上调保证金' });
  assert.strictEqual(v2.ok, true, v2.msg);
  assert.strictEqual(v2.data.config_version, 2);
  assert.strictEqual(store.partner_org.fx_org_1.config_history.length, 2);
  const rb = await call(main, 'tok_ops1', 'partner_manage_config_rollback', { org_id: 'ORG_TEST_1', to_version: 1, reason: '回滚保证金标准' });
  assert.strictEqual(rb.ok, true, rb.msg);
  assert.strictEqual(rb.data.config_version, 3);
  assert.strictEqual(rb.data.rolled_back_from, 1);
  assert.strictEqual(rb.data.manage_config.deposit_fen, 200000);
  assert.strictEqual(store.partner_org.fx_org_1.config_history.length, 3);
  assert.strictEqual(store.partner_org.fx_org_1.config_history[2].rolled_back_from, 1);
  const rbBad = await call(main, 'tok_ops1', 'partner_manage_config_rollback', { org_id: 'ORG_TEST_1', to_version: 99, reason: '不存在版本' });
  assert.strictEqual(rbBad.code, 'CONFIG_VERSION_NOT_FOUND');
  const rbNoReason = await call(main, 'tok_ops1', 'partner_manage_config_rollback', { org_id: 'ORG_TEST_1', to_version: 1 });
  assert.strictEqual(rbNoReason.code, 'PARTNER_CONFIG_REASON_REQUIRED');
  const evts = (sdk.writes.platform_event || []).filter((e) => e.data && e.data.type === 'partner_manage_config_set');
  assert.strictEqual(evts.length, 2);
  assert.strictEqual(evts[0].data.payload.change_before.config_version, 0);
  assert.strictEqual(evts[0].data.payload.change_after.config_version, 1);
  assert.strictEqual(evts[0].data.payload.reason, '开启保证金(占位 2000 元)');
});

// ───────── 6. 合同/责任模板与 DPA 门控 ─────────
test('合同/责任模板: DPA 门控 user_data_visible 切换+版本回滚+非法字段拒绝', async () => {
  const store = makeStore();
  const { main } = boot(store);
  const g0 = await call(main, 'tok_audit', 'partner_org_get', { org_id: 'ORG_TEST_1' });
  assert.strictEqual(g0.data.user_data_visible, false);
  const noReason = await call(main, 'tok_ops1', 'partner_contract_set', { org_id: 'ORG_TEST_1', dpa_signed: true });
  assert.strictEqual(noReason.code, 'PARTNER_CONTRACT_REASON_REQUIRED');
  const bad = await call(main, 'tok_ops1', 'partner_contract_set', { org_id: 'ORG_TEST_1', contract_party: '', reason: '缺签约主体' });
  assert.strictEqual(bad.code, 'PARTNER_CONTRACT_BAD_FIELD');
  const c1 = await call(main, 'tok_ops1', 'partner_contract_set', {
    org_id: 'ORG_TEST_1', contract_no: 'HT-2027-101', dpa_signed: true,
    contract_template_version: 'v2', e_sign_ref: 'ES-101', reason: '完成 DPA 签署'
  });
  assert.strictEqual(c1.ok, true, c1.msg);
  assert.strictEqual(c1.data.contract_version, 1);
  assert.strictEqual(c1.data.user_data_visible, true);
  assert.strictEqual(store.partner_org.fx_org_1.dpa_signed, true);
  assert.ok(store.partner_org.fx_org_1.dpa_signed_at > 0);
  const c2 = await call(main, 'tok_ops1', 'partner_contract_set', {
    org_id: 'ORG_TEST_1', contract_no: 'HT-2027-102', dpa_signed: false, reason: '换签新合同(DPA 待重签)'
  });
  assert.strictEqual(c2.ok, true, c2.msg);
  assert.strictEqual(c2.data.contract_version, 2);
  assert.strictEqual(c2.data.user_data_visible, false);
  const rb = await call(main, 'tok_ops1', 'partner_contract_rollback', { org_id: 'ORG_TEST_1', to_version: 1, reason: '回滚至已签 DPA 合同' });
  assert.strictEqual(rb.ok, true, rb.msg);
  assert.strictEqual(rb.data.contract_version, 3);
  assert.strictEqual(rb.data.rolled_back_from, 1);
  assert.strictEqual(rb.data.contract.contract_no, 'HT-2027-101');
  assert.strictEqual(rb.data.contract.dpa_signed, true);
  assert.strictEqual(rb.data.user_data_visible, true);
  const rbBad = await call(main, 'tok_ops1', 'partner_contract_rollback', { org_id: 'ORG_TEST_1', to_version: 42, reason: '不存在' });
  assert.strictEqual(rbBad.code, 'CONTRACT_VERSION_NOT_FOUND');
});

// ───────── 7. 资质到期扫描 ─────────
test('资质到期: 过期提交 QUALIFICATION_EXPIRED; 审核校验; 到期扫描 active→pending_renewal+绑定停用+仅平台', async () => {
  const store = makeStore();
  const { main } = boot(store);
  const cfg = await call(main, 'tok_ops1', 'partner_manage_config_set', { org_id: 'ORG_TEST_2', config: { qualification_required: ['license'] }, reason: '启用执照必选资质' });
  assert.strictEqual(cfg.ok, true, cfg.msg);
  assert.strictEqual(cfg.data.qualification_status, 'insufficient');
  const exp = await call(main, 'tok_ops1', 'partner_qualification_submit', {
    org_id: 'ORG_TEST_2', type: 'license', cert_no: 'LIC-SPENT-1', valid_from: NOW - 10 * DAY, valid_to: NOW - 1000
  });
  assert.strictEqual(exp.ok, false);
  assert.strictEqual(exp.code, 'QUALIFICATION_EXPIRED');
  const qs = await call(main, 'tok_ops1', 'partner_qualification_submit', {
    org_id: 'ORG_TEST_2', type: 'license', cert_no: 'LIC-VALID-1', issuing_authority: '市场监管局',
    valid_from: NOW - 10 * DAY, valid_to: NOW + 30 * DAY
  });
  assert.strictEqual(qs.ok, true, qs.msg);
  const qualId = qs.data.qualification.qual_id;
  const rej = await call(main, 'tok_audit', 'partner_qualification_review', { qual_id: qualId, decision: 'reject' });
  assert.strictEqual(rej.code, 'QUALIFICATION_BAD_REASON');
  const apr = await call(main, 'tok_audit', 'partner_qualification_review', { qual_id: qualId, decision: 'approve' });
  assert.strictEqual(apr.ok, true, apr.msg);
  assert.strictEqual(apr.data.org_qualification_status, 'approved');
  // 模拟资质到期(时间推进到 valid_to 之后): 扫描 → 资质 expired + 合作方 pending_renewal + 绑定停用
  store.partner_qualification[qualId].valid_to = NOW - 1;
  const scanDenied = await call(main, 'tok_radm', 'partner_qualification_expire_scan', {});
  assert.strictEqual(scanDenied.ok, false);
  assert.strictEqual(scanDenied.code, 'scope_forbidden');
  const scanAudit = await call(main, 'tok_audit', 'partner_qualification_expire_scan', {});
  assert.strictEqual(scanAudit.ok, false);
  assert.strictEqual(scanAudit.code, 'scope_forbidden');
  const scan = await call(main, 'tok_ops1', 'partner_qualification_expire_scan', {});
  assert.strictEqual(scan.ok, true, scan.msg);
  assert.strictEqual(scan.data.expired_count, 1);
  assert.deepStrictEqual(scan.data.expired_qual_ids, [qualId]);
  assert.deepStrictEqual(scan.data.orgs_pending_renewal, ['ORG_TEST_2']);
  assert.strictEqual(store.partner_qualification[qualId].status, 'expired');
  const org2 = store.partner_org.fx_org_2;
  assert.strictEqual(org2.status, 'pending_renewal');
  assert.strictEqual(org2.qualification_status, 'expired');
  assert.strictEqual(org2.pending_renewal_reason, 'qualification_expired');
  assert.strictEqual(store.region_org_binding.fx_binding_b.status, 'suspended');
  assert.strictEqual(store.region_org_binding.fx_binding_b.suspended_by_org, true);
  // pending_renewal → active 需资质重新满足, 当前仍过期 → QUALIFICATION_EXPIRED + 原因必填
  const noReason = await call(main, 'tok_ops1', 'partner_org_set_status', { org_id: 'ORG_TEST_2', status: 'active' });
  assert.strictEqual(noReason.code, 'QUALIFICATION_EXPIRED');
});

// ───────── 8. 终止 SOP 全链路演练 ─────────
test('终止 SOP 全链路演练: 启动停新单→在途→冻结→保证金双人复核→发票→数据交还→终止+绑定终止+审计', async () => {
  const store = makeStore();
  const { sdk, main } = boot(store);
  const cfg = await call(main, 'tok_ops1', 'partner_manage_config_set', { org_id: 'ORG_TEST_1', config: { deposit_required: true, deposit_fen: 200000 }, reason: '终止演练前设保证金' });
  assert.strictEqual(cfg.ok, true, cfg.msg);
  store.order_main.o_open = { _id: 'o_open', order_no: 'ORD-OPEN', org_id: 'ORG_TEST_1', status: 'S2', is_deleted: false };
  const noReason = await call(main, 'tok_ops1', 'partner_org_terminate_sop', { org_id: 'ORG_TEST_1', op: 'start' });
  assert.strictEqual(noReason.code, 'ORG_REASON_REQUIRED');
  const st = await call(main, 'tok_ops1', 'partner_org_terminate_sop', { org_id: 'ORG_TEST_1', op: 'start', reason: '合同到期终止演练', freeze_days: 30 });
  assert.strictEqual(st.ok, true, st.msg);
  assert.strictEqual(st.data.status, 'suspended');
  assert.strictEqual(st.data.bindings_affected, 1);
  assert.strictEqual(st.data.termination.status, 'in_progress');
  assert.strictEqual(store.partner_org.fx_org_1.status, 'suspended');
  assert.strictEqual(store.region_org_binding.fx_binding_a.status, 'suspended');
  assert.strictEqual(store.region_org_binding.fx_binding_a.suspended_by_org, true);
  const stAgain = await call(main, 'tok_ops1', 'partner_org_terminate_sop', { org_id: 'ORG_TEST_1', op: 'start', reason: '重复启动' });
  assert.strictEqual(stAgain.ok, true);
  assert.strictEqual(stAgain.data.idempotent, true);
  const resume = await call(main, 'tok_ops1', 'partner_org_set_status', { org_id: 'ORG_TEST_1', status: 'active' });
  assert.strictEqual(resume.ok, false);
  assert.strictEqual(resume.code, 'TERMINATION_IN_PROGRESS');
  const finEarly = await call(main, 'tok_ops1', 'partner_org_terminate_sop', { org_id: 'ORG_TEST_1', op: 'finalize' });
  assert.strictEqual(finEarly.code, 'TERMINATION_STEPS_INCOMPLETE');
  const orderBad = await call(main, 'tok_ops1', 'partner_org_terminate_sop', { org_id: 'ORG_TEST_1', op: 'step', step: 'invoice', invoice_settled: true });
  assert.strictEqual(orderBad.code, 'TERMINATION_STEP_ORDER');
  const inflightBad = await call(main, 'tok_ops1', 'partner_org_terminate_sop', { org_id: 'ORG_TEST_1', op: 'step', step: 'inflight', inflight_note: '在途 1 单' });
  assert.strictEqual(inflightBad.code, 'TERMINATION_INFLIGHT_PENDING');
  const s1 = await call(main, 'tok_ops1', 'partner_org_terminate_sop', { org_id: 'ORG_TEST_1', op: 'step', step: 'inflight', inflight_note: '在途 1 单已改派', inflight_handled: true });
  assert.strictEqual(s1.ok, true, s1.msg);
  assert.strictEqual(s1.data.termination.steps.inflight, true);
  assert.strictEqual(s1.data.termination.inflight_open_orders, 1);
  const s2 = await call(main, 'tok_ops1', 'partner_org_terminate_sop', { org_id: 'ORG_TEST_1', op: 'step', step: 'settlement_freeze', freeze_days: 30 });
  assert.strictEqual(s2.ok, true, s2.msg);
  assert.ok(s2.data.termination.freeze_until > Date.now());
  const depFrozen = await call(main, 'tok_ops1', 'partner_org_terminate_sop', { org_id: 'ORG_TEST_1', op: 'step', step: 'deposit', deposit_disposition: 'refund', checker_account: 'ops2', deposit_reason: '终止退还' });
  assert.strictEqual(depFrozen.code, 'TERMINATION_FREEZE_ACTIVE');
  const depSame = await call(main, 'tok_ops1', 'partner_org_terminate_sop', { org_id: 'ORG_TEST_1', op: 'step', step: 'deposit', drill: true, deposit_disposition: 'refund', checker_account: 'ops1', deposit_reason: '同人复核' });
  assert.strictEqual(depSame.code, 'DEPOSIT_DUAL_REVIEW_REQUIRED');
  const s3 = await call(main, 'tok_ops1', 'partner_org_terminate_sop', {
    org_id: 'ORG_TEST_1', op: 'step', step: 'deposit', drill: true,
    deposit_disposition: 'deduct', deduct_fen: 50000, checker_account: 'ops2', deposit_reason: '终止演练扣罚'
  });
  assert.strictEqual(s3.ok, true, s3.msg);
  assert.strictEqual(s3.data.drill, true);
  assert.strictEqual(s3.data.termination.deposit.refund_fen, 150000);
  assert.strictEqual(s3.data.termination.deposit.maker, 'ops1');
  assert.strictEqual(s3.data.termination.deposit.checker, 'ops2');
  assert.strictEqual(store.partner_org.fx_org_1.deposit_transactions.length, 1);
  assert.strictEqual(store.partner_org.fx_org_1.deposit_transactions[0].simulate_flag, true);
  const s4 = await call(main, 'tok_ops1', 'partner_org_terminate_sop', { org_id: 'ORG_TEST_1', op: 'step', step: 'invoice', invoice_settled: true, invoice_note: '发票/结算已结清' });
  assert.strictEqual(s4.ok, true, s4.msg);
  const drBad = await call(main, 'tok_ops1', 'partner_org_terminate_sop', { org_id: 'ORG_TEST_1', op: 'step', step: 'data_return', data_return_mode: 'bogus' });
  assert.strictEqual(drBad.code, 'TERMINATION_DATA_RETURN_INVALID');
  const s5 = await call(main, 'tok_ops1', 'partner_org_terminate_sop', { org_id: 'ORG_TEST_1', op: 'step', step: 'data_return', data_return_mode: 'delete', data_return_note: '依 DPA 演练删除' });
  assert.strictEqual(s5.ok, true, s5.msg);
  const fin = await call(main, 'tok_ops1', 'partner_org_terminate_sop', { org_id: 'ORG_TEST_1', op: 'finalize' });
  assert.strictEqual(fin.ok, true, fin.msg);
  assert.strictEqual(fin.data.status, 'terminated');
  assert.strictEqual(fin.data.bindings_terminated, 1);
  assert.strictEqual(fin.data.termination.status, 'completed');
  assert.strictEqual(fin.data.simulate_flag, true);
  assert.strictEqual(store.partner_org.fx_org_1.status, 'terminated');
  assert.ok(store.partner_org.fx_org_1.ended_at > 0);
  assert.strictEqual(store.partner_org.fx_org_1.termination.status, 'completed');
  assert.strictEqual(store.region_org_binding.fx_binding_a.status, 'terminated');
  const stInfo = await call(main, 'tok_ops1', 'partner_org_terminate_sop', { org_id: 'ORG_TEST_1', op: 'status' });
  assert.strictEqual(stInfo.data.next_step, '');
  assert.strictEqual(stInfo.data.completed.length, 5);
  const stRestart = await call(main, 'tok_ops1', 'partner_org_terminate_sop', { org_id: 'ORG_TEST_1', op: 'start', reason: '已终止再启' });
  assert.strictEqual(stRestart.code, 'ORG_ALREADY_TERMINATED');
  const backActive = await call(main, 'tok_ops1', 'partner_org_set_status', { org_id: 'ORG_TEST_1', status: 'active' });
  assert.strictEqual(backActive.code, 'ORG_STATUS_TRANSITION_FORBIDDEN');
  const g = await call(main, 'tok_ops1', 'partner_org_get', { org_id: 'ORG_TEST_1' });
  assert.strictEqual(g.data.user_data_visible, false);
  const evts = (sdk.writes.platform_event || []).filter((e) => e.data && String(e.data.type || '').indexOf('partner_org_terminate') === 0);
  const finEvt = evts.find((e) => e.data.type === 'partner_org_terminated');
  assert.ok(finEvt);
  assert.strictEqual(finEvt.data.payload.change_before.status, 'suspended');
  assert.strictEqual(finEvt.data.payload.change_after.status, 'terminated');
  assert.strictEqual(finEvt.data.payload.deposit.checker, 'ops2');
  assert.strictEqual(finEvt.data.payload.drill, true);
});
