// admin_scope 单测(TP-2 验收=越权单测): 作用域解析/越权断言/查询注入/数据策略投影/红线七类硬拒
// 口径: roadmap TP-2 行(越权单测可纯离线, 不强依赖云端); 方案 enhancement-spec §6.2 权限矩阵 +
//       §6.3 数据策略红线 + p0-detailed-design §3.1 验收 4 条。
// 覆盖: ①A 区角色读写导出 B 区/别合作方全部拒绝 ②平台角色可跨区 ③缺 scope fail-closed
//       ④旧 R1/R2/R3 映射正确 ⑤scope_role 优先 ⑥红线七类不可配置放宽 ⑦D-6 默认投影
const test = require('node:test');
const assert = require('node:assert');
const {
  resolveScope, assertScope, scopeFilter, applyDataPolicy, canScopeAccess,
  validateScopeAccount, canExport, normalizeDataPolicy,
  DEFAULT_DATA_POLICY, LEGACY_ROLE_MAP, ALL_SCOPE_ROLES, REDLINE_CATEGORIES
} = require('./admin_scope');

// ───────── 1. resolveScope: 旧 R1/R2/R3 映射(方案 §5.2) ─────────
test('resolveScope: 旧 R1/R2/R3 映射 R1→P_SUPER/R2→P_AUDIT/R3→P_OPS(平台级, is_legacy)', () => {
  assert.deepStrictEqual(LEGACY_ROLE_MAP, { R1: 'P_SUPER', R2: 'P_AUDIT', R3: 'P_OPS' });
  for (const [lr, pr] of [['R1', 'P_SUPER'], ['R2', 'P_AUDIT'], ['R3', 'P_OPS']]) {
    const s = resolveScope({ _id: 'acc1', account: 'a', role: lr });
    assert.strictEqual(s.scope_role, pr, lr);
    assert.strictEqual(s.is_platform, true, lr);
    assert.strictEqual(s.is_legacy, true, lr);
    assert.strictEqual(s.legacy_role, lr, lr);
    assert.deepStrictEqual(s.region_ids, [], lr);
  }
});

test('resolveScope: scope_role 优先于旧 role(方案 §5.2 读取优先级)', () => {
  const s1 = resolveScope({ role: 'R3', scope_role: 'R_ADMIN', org_id: 'org1', region_ids: ['regA'] });
  assert.strictEqual(s1.scope_role, 'R_ADMIN');
  assert.strictEqual(s1.is_legacy, false);
  const s2 = resolveScope({ role: 'R1', scope_role: 'P_OPS' });
  assert.strictEqual(s2.scope_role, 'P_OPS');
  assert.strictEqual(s2.is_legacy, false);
});

test('resolveScope: 平台级 P_* 四类 → is_platform 全平台范围', () => {
  for (const pr of ['P_SUPER', 'P_OPS', 'P_AUDIT', 'P_FINANCE']) {
    const s = resolveScope({ scope_role: pr });
    assert.strictEqual(s.scope_role, pr, pr);
    assert.strictEqual(s.is_platform, true, pr);
    assert.deepStrictEqual(s.region_ids, [], pr);
    assert.strictEqual(s.org_id, '', pr);
  }
});

test('resolveScope: 区域级 R_* 带 org_id+region_ids 正常解析(region_ids 归一去重)', () => {
  const s = resolveScope({ scope_role: 'R_ADMIN', org_id: 'org1', region_ids: ['regA', 'regA', ' regB '] });
  assert.strictEqual(s.is_platform, false);
  assert.strictEqual(s.org_id, 'org1');
  assert.deepStrictEqual(s.region_ids, ['regA', 'regB']);
});

test('resolveScope: fail-closed — 皆无/非法 scope 一律 null(方案 §3.1 验收③)', () => {
  assert.strictEqual(resolveScope(null), null);
  assert.strictEqual(resolveScope(undefined), null);
  assert.strictEqual(resolveScope('x'), null);
  assert.strictEqual(resolveScope({}), null);                                   // 皆无
  assert.strictEqual(resolveScope({ role: 'R9' }), null);                       // 旧 role 非法
  assert.strictEqual(resolveScope({ role: '' }), null);
  assert.strictEqual(resolveScope({ role: 'r1' }), null);                       // 大小写敏感
  assert.strictEqual(resolveScope({ scope_role: 'X_ADMIN', role: 'R1' }), null); // 非法 scope_role 不回退旧 role(防双轨混用提权)
});

test('resolveScope: fail-closed — 区域级缺 org_id/region_ids 为空 → null(方案 §6.1 必须带范围)', () => {
  assert.strictEqual(resolveScope({ scope_role: 'R_ADMIN' }), null);
  assert.strictEqual(resolveScope({ scope_role: 'R_ADMIN', org_id: 'org1' }), null);
  assert.strictEqual(resolveScope({ scope_role: 'R_ADMIN', org_id: 'org1', region_ids: [] }), null);
  assert.strictEqual(resolveScope({ scope_role: 'R_ADMIN', org_id: 'org1', region_ids: ['  '] }), null);
  assert.strictEqual(resolveScope({ scope_role: 'R_CS', org_id: '', region_ids: ['regA'] }), null);
});

// ───────── 2. assertScope: 越权断言(验收①②) ─────────
const regionAdmin = () => resolveScope({ scope_role: 'R_ADMIN', org_id: 'org1', region_ids: ['regA'] });

test('assertScope: 区域角色访问本区通过', () => {
  assert.strictEqual(assertScope(regionAdmin(), 'regA', 'org1').ok, true);
  assert.strictEqual(assertScope(regionAdmin(), 'regA', '').ok, true);      // 不带 org 也放行(org 维度未声明)
  assert.strictEqual(assertScope(regionAdmin(), '', '').ok, true);          // 资源未声明归属 → 仅能力域校验
});

test('assertScope: A 区角色访问 B 区 → CROSS_REGION_FORBIDDEN(验收①)', () => {
  const v = assertScope(regionAdmin(), 'regB', 'org1');
  assert.strictEqual(v.ok, false);
  assert.strictEqual(v.code, 'CROSS_REGION_FORBIDDEN');
});

test('assertScope: 同区跨合作方 → SCOPE_FORBIDDEN(验收①)', () => {
  const v = assertScope(regionAdmin(), 'regA', 'org2');
  assert.strictEqual(v.ok, false);
  assert.strictEqual(v.code, 'SCOPE_FORBIDDEN');
});

test('assertScope: 平台角色可跨区(验收②) + null scope fail-closed(验收③)', () => {
  const p = resolveScope({ scope_role: 'P_OPS' });
  assert.strictEqual(assertScope(p, 'regB', 'org9').ok, true);
  assert.strictEqual(assertScope(p, '', '', 'order.read').ok, true);
  const v0 = assertScope(null, 'regA', 'org1');
  assert.strictEqual(v0.ok, false);
  assert.strictEqual(v0.code, 'SCOPE_FAIL_CLOSED');
});

test('assertScope: 权限矩阵 — R_FINANCE 不能退款/改配置, 可台账/结算规则(P_FINANCE)(§6.2)', () => {
  const rf = resolveScope({ scope_role: 'R_FINANCE', org_id: 'org1', region_ids: ['regA'] });
  assert.strictEqual(assertScope(rf, '', '', 'order.refund').code, 'SCOPE_FORBIDDEN');
  assert.strictEqual(assertScope(rf, '', '', 'region.config.write').code, 'SCOPE_FORBIDDEN');
  assert.strictEqual(assertScope(rf, '', '', 'ledger.read').ok, true);
  assert.strictEqual(assertScope(rf, '', '', 'ledger.adjust').ok, true);
  assert.strictEqual(assertScope(rf, '', '', 'settlement.rule.write').code, 'SCOPE_FORBIDDEN'); // 按授权, P0 未授
  const pf = resolveScope({ scope_role: 'P_FINANCE' });
  assert.strictEqual(assertScope(pf, '', '', 'settlement.rule.write').ok, true);
});

test('assertScope: 权限矩阵 — R_REVIEW 不能改配置/导出, R_CS 仅工单域(§3.1 验收②)', () => {
  const rr = resolveScope({ scope_role: 'R_REVIEW', org_id: 'org1', region_ids: ['regA'] });
  assert.strictEqual(assertScope(rr, '', '', 'region.config.write').code, 'SCOPE_FORBIDDEN');
  assert.strictEqual(assertScope(rr, '', '', 'export').code, 'SCOPE_FORBIDDEN');
  assert.strictEqual(assertScope(rr, '', '', 'order.refund').ok, true); // §6.2 退款/争议 本区 ✅
  const rc = resolveScope({ scope_role: 'R_CS', org_id: 'org1', region_ids: ['regA'] });
  assert.strictEqual(assertScope(rc, '', '', 'ticket.handle').ok, true);
  assert.strictEqual(assertScope(rc, '', '', 'order.refund').code, 'SCOPE_FORBIDDEN');
  assert.strictEqual(assertScope(rc, '', '', 'ledger.read').code, 'SCOPE_FORBIDDEN');
});

test('assertScope: 未知能力键/越权组合 fail-closed; P_SUPER 恒过', () => {
  const ra = regionAdmin();
  assert.strictEqual(assertScope(ra, '', '', 'not.a.capability').code, 'SCOPE_FORBIDDEN');
  assert.strictEqual(assertScope(ra, 'regB', 'org1', 'partner.review').code, 'CROSS_REGION_FORBIDDEN'); // 能力过但区域越权仍拒
  const ps = resolveScope({ scope_role: 'P_SUPER' });
  assert.strictEqual(assertScope(ps, 'regX', 'orgY', 'not.a.capability').ok, true);
});

// ───────── 3. canScopeAccess: action 级门控(fail-closed) ─────────
test('canScopeAccess: 旧链路账号恒放行(由 canAccess 管, 避免双拒), P_SUPER 恒放行含未声明 action', () => {
  const legacy = resolveScope({ role: 'R2' });
  assert.strictEqual(canScopeAccess(legacy, 'config_set'), true);
  assert.strictEqual(canScopeAccess(legacy, 'anything_new'), true);
  const ps = resolveScope({ scope_role: 'P_SUPER' });
  assert.strictEqual(canScopeAccess(ps, 'config_set'), true);
  assert.strictEqual(canScopeAccess(ps, 'future_action_xyz'), true);
});

test('canScopeAccess: 平台/区域角色按 SCOPE_ACTION_GRANTS 放行, 未声明一律拒绝', () => {
  const mk = (sr) => resolveScope({ scope_role: sr, org_id: 'org1', region_ids: ['regA'] });
  assert.strictEqual(canScopeAccess(mk('P_OPS'), 'dashboard'), true);
  assert.strictEqual(canScopeAccess(mk('P_OPS'), 'partner_profile_review'), true);
  assert.strictEqual(canScopeAccess(mk('P_OPS'), 'config_set'), false);          // 敏感写未声明
  assert.strictEqual(canScopeAccess(mk('P_AUDIT'), 'audit_verify'), true);
  assert.strictEqual(canScopeAccess(mk('P_AUDIT'), 'config_get'), false);
  assert.strictEqual(canScopeAccess(mk('P_FINANCE'), 'finance_list'), true);
  assert.strictEqual(canScopeAccess(mk('P_FINANCE'), 'dispute_handle'), false);
  assert.strictEqual(canScopeAccess(mk('R_ADMIN'), 'partner_detail'), true);
  assert.strictEqual(canScopeAccess(mk('R_ADMIN'), 'config_set'), false);
  assert.strictEqual(canScopeAccess(mk('R_OPS'), 'order_query'), true);
  assert.strictEqual(canScopeAccess(mk('R_REVIEW'), 'dispute_handle'), true);
  assert.strictEqual(canScopeAccess(mk('R_FINANCE'), 'settlement_list'), true);
  assert.strictEqual(canScopeAccess(mk('R_FINANCE'), 'question_list'), false);
  assert.strictEqual(canScopeAccess(mk('R_CS'), 'kefu_conv_list'), true);
  assert.strictEqual(canScopeAccess(mk('R_CS'), 'kefu_conv_reply'), true);
  assert.strictEqual(canScopeAccess(mk('R_CS'), 'order_detail'), false);          // R_CS 仅工单域(§3.1②)
  assert.strictEqual(canScopeAccess(mk('R_CS'), 'user_list'), false);
  for (const sr of ALL_SCOPE_ROLES) {
    if (sr === 'P_SUPER') continue;
    assert.strictEqual(canScopeAccess(mk(sr), 'future_action_xyz'), false, sr);  // fail-closed
  }
  assert.strictEqual(canScopeAccess(null, 'dashboard'), false);
});

// ───────── 4. scopeFilter: 查询条件注入 ─────────
test('scopeFilter: 平台 {} / null scope → null(调用方必须 fail-closed) / 区域角色注入 region_id+org_id', () => {
  assert.deepStrictEqual(scopeFilter(resolveScope({ scope_role: 'P_SUPER' })), {});
  assert.strictEqual(scopeFilter(null), null);
  const f = scopeFilter(regionAdmin());
  assert.deepStrictEqual(f.region_id, { $in: ['regA'] });
  assert.strictEqual(f.org_id, 'org1');
  const s = regionAdmin();
  const f2 = scopeFilter(s);
  s.region_ids.push('regHACK');
  assert.deepStrictEqual(f2.region_id.$in, ['regA'], '返回副本, 防外部篡改作用域');
});

// ───────── 5. normalizeDataPolicy: 非法值回默认安全档 ─────────
test('normalizeDataPolicy: D-6 默认值 + 非法枚举回退默认(不放宽)', () => {
  assert.deepStrictEqual(DEFAULT_DATA_POLICY, {
    order_detail_level: 'summary', user_info_level: 'masked_only',
    complaint_visibility: 'own_region_masked', export_allowed: false
  });
  const p = normalizeDataPolicy({ order_detail_level: 'everything', user_info_level: 'full', export_allowed: 'yes', complaint_visibility: 'all' });
  assert.deepStrictEqual(p, DEFAULT_DATA_POLICY);
  const p2 = normalizeDataPolicy({ order_detail_level: 'masked', export_allowed: true });
  assert.strictEqual(p2.order_detail_level, 'masked');
  assert.strictEqual(p2.export_allowed, true);
  assert.strictEqual(p2.user_info_level, 'masked_only'); // 未传项回默认
});

// ───────── 6. applyDataPolicy: 投影/脱敏/红线七类 ─────────
test('applyDataPolicy: 平台角色原样透传(不裁剪), 原数组不被突变', () => {
  const rows = [{ order_id: 'o1', phone: '13800001234', id_card_number: 'X' }];
  const r = applyDataPolicy(resolveScope({ scope_role: 'P_SUPER' }), rows);
  assert.deepStrictEqual(r.rows, rows);
  assert.deepStrictEqual(r.redline_hits, []);
  assert.strictEqual(rows[0].id_card_number, 'X', '入参不被突变');
});

test('applyDataPolicy: fail-closed — null scope → 空集; 非数组 → 空集+标记', () => {
  const r1 = applyDataPolicy(null, [{ order_id: 'o1' }]);
  assert.deepStrictEqual(r1.rows, []);
  assert.ok(r1.redline_hits.indexOf('scope_missing') >= 0);
  const r2 = applyDataPolicy(regionAdmin(), 'not-array');
  assert.deepStrictEqual(r2.rows, []);
  assert.ok(r2.redline_hits.indexOf('rows_not_array') >= 0);
});

test('applyDataPolicy: 区域角色 summary 投影(D-6 默认) — 仅金额/状态/时间, 明细/联系/地址/红线全剥离', () => {
  const row = {
    order_id: 'o1', status: 'S2', amount_fen: 10000, created_at: 1,
    address: '成都市某区某路10号', phone: '13800001234', nickname: '张三',
    id_card_number: '510101199001011234', id_card_img: 'https://a.b/x.jpg',
    pay_voucher: 'https://a.b/pay.png', remark: '用户备注原文', region_id: 'regA'
  };
  const r = applyDataPolicy(regionAdmin(), [row]);
  assert.strictEqual(r.rows.length, 1);
  const out = r.rows[0];
  assert.strictEqual(out.order_id, 'o1');
  assert.strictEqual(out.status, 'S2');
  assert.strictEqual(out.amount_fen, 10000);
  for (const gone of ['address', 'phone', 'nickname', 'id_card_number', 'id_card_img', 'pay_voucher', 'remark']) {
    assert.strictEqual(gone in out, false, gone + ' 应被剥离');
  }
  assert.ok(r.redline_hits.indexOf('id_card_raw') >= 0, '身份证红线命中');
  assert.ok(r.redline_hits.indexOf('payment_credential') >= 0, '支付凭证红线命中');
});

test('applyDataPolicy: masked 档 — 昵称脱敏/手机号掩码/身份证与支付凭证仍剥离/地址剥离(§6.3)', () => {
  const row = {
    order_id: 'o2', status: 'S3', remark: '原文保留',
    phone: '13800001234', nickname: '张三', user_name: '李四',
    id_card_number: '510101199001011234', pay_proof: 'http://x', address: '某路10号'
  };
  const r = applyDataPolicy(regionAdmin(), [row], { order_detail_level: 'masked' });
  const out = r.rows[0];
  assert.strictEqual(out.remark, '原文保留');
  assert.strictEqual(out.phone, '138****1234', '原始手机号只能脱敏(红线②)');
  assert.strictEqual(out.nickname, '张**');
  assert.strictEqual(out.user_name, '李**');
  assert.strictEqual('id_card_number' in out, false, '身份证不可脱敏保留, 恒剥离(红线①)');
  assert.strictEqual('pay_proof' in out, false, '支付凭证恒剥离(红线③)');
  assert.strictEqual('address' in out, false, '地址细节剥离');
  assert.ok(r.redline_hits.indexOf('id_card_raw') >= 0);
});

test('applyDataPolicy: 红线不可放宽 — 策略传 full/宽松值, 身份证/支付凭证/附件仍恒剥离(§6.3 不可配置红线)', () => {
  const row = { order_id: 'o3', id_card_number: 'ID', cert_no: 'C', health_record: 'H', face_img: 'F', attachment_raw: 'A', voucher_img: 'V' };
  const r = applyDataPolicy(regionAdmin(), [row], { order_detail_level: 'full', user_info_level: 'masked_only' });
  const out = r.rows[0];
  for (const gone of ['id_card_number', 'cert_no', 'health_record', 'face_img', 'attachment_raw', 'voucher_img']) {
    assert.strictEqual(gone in out, false, gone + ' 红线恒剥离');
  }
  for (const cat of ['id_card_raw', 'health_medical_bio', 'attachment_raw', 'payment_credential']) {
    assert.ok(r.redline_hits.indexOf(cat) >= 0, cat);
  }
});

test('applyDataPolicy: 未满 18 周岁整行剔除(红线⑤, age/is_minor 双口径)', () => {
  const rows = [{ order_id: 'adult', age: 20 }, { order_id: 'minor', age: 16 }, { order_id: 'minor2', is_minor: true }];
  const r = applyDataPolicy(regionAdmin(), rows);
  assert.deepStrictEqual(r.rows.map((x) => x.order_id), ['adult']);
  assert.ok(r.redline_hits.indexOf('minor_under_18') >= 0);
});

test('applyDataPolicy: 嵌套 user/complainant 容器脱敏 + phone_enc/phone_hash 技术字段豁免(masked 档)', () => {
  const row = {
    order_id: 'o4',
    user: { phone: '13800001234', nickname: '王五', phone_hash: 'HH', phone_enc: 'EE' },
    complainant: { phone: '13900005678', nickname: '赵六' }
  };
  const r = applyDataPolicy(regionAdmin(), [row], { order_detail_level: 'masked' });
  const out = r.rows[0];
  assert.strictEqual(out.user.phone, '138****1234');
  assert.strictEqual(out.user.nickname, '王**');
  assert.strictEqual(out.user.phone_hash, 'HH', 'phone_hash 是确定性查询键, 不得掩码');
  assert.strictEqual(out.user.phone_enc, 'EE', '密文字段原样保留');
  assert.strictEqual(out.complainant.phone, '139****5678', '投诉可见性默认 own_region_masked');
  assert.strictEqual(out.complainant.nickname, '赵**');
});

test('applyDataPolicy: complaint_visibility=deny → complainant 整块剥离(phone_raw 命中仍审计)', () => {
  const row = { order_id: 'o5', complainant: { phone: '13800001234', nickname: '孙七' } };
  const r = applyDataPolicy(regionAdmin(), [row], { order_detail_level: 'masked', complaint_visibility: 'deny' });
  assert.strictEqual('complainant' in r.rows[0], false);
  assert.ok(r.redline_hits.indexOf('phone_raw') >= 0, '源数据含原始手机号 → 红线机制介入须留痕');
});

// ───────── 7. canExport: 导出门(验收①含导出维度) ─────────
test('canExport: 区域角色默认 EXPORT_FORBIDDEN(D-6), 平台放行, R_REVIEW/R_CS 无导出能力', () => {
  const v0 = canExport(regionAdmin());
  assert.strictEqual(v0.ok, false);
  assert.strictEqual(v0.code, 'EXPORT_FORBIDDEN');
  assert.strictEqual(canExport(resolveScope({ scope_role: 'P_OPS' })).ok, true);
  assert.strictEqual(canExport(null).code, 'SCOPE_FAIL_CLOSED');
  const policyOpen = { export_allowed: true };
  assert.strictEqual(canExport(regionAdmin(), policyOpen).ok, true);
  const rr = resolveScope({ scope_role: 'R_REVIEW', org_id: 'org1', region_ids: ['regA'] });
  assert.strictEqual(canExport(rr, policyOpen).code, 'SCOPE_FORBIDDEN');
  const rc = resolveScope({ scope_role: 'R_CS', org_id: 'org1', region_ids: ['regA'] });
  assert.strictEqual(canExport(rc, policyOpen).code, 'SCOPE_FORBIDDEN');
});

// ───────── 8. validateScopeAccount: 建号校验(admin_accounts 扩展) ─────────
test('validateScopeAccount: 平台级不要求区域, 区域级必须 org_id+region_ids, 未知角色拒', () => {
  const p = validateScopeAccount({ scope_role: 'P_FINANCE' });
  assert.strictEqual(p.ok, true);
  assert.deepStrictEqual(p.fields, { scope_role: 'P_FINANCE', org_id: '', region_ids: [] });
  const r = validateScopeAccount({ scope_role: 'R_OPS', org_id: 'org1', region_ids: ['regA', 'regB'] });
  assert.strictEqual(r.ok, true);
  assert.deepStrictEqual(r.fields, { scope_role: 'R_OPS', org_id: 'org1', region_ids: ['regA', 'regB'] });
  assert.strictEqual(validateScopeAccount({ scope_role: 'R_OPS' }).code, 'acc_scope_need_org');
  assert.strictEqual(validateScopeAccount({ scope_role: 'R_OPS', org_id: 'org1' }).code, 'acc_scope_need_region');
  assert.strictEqual(validateScopeAccount({ scope_role: 'R_OPS', org_id: 'org1', region_ids: 'regA' }).code, 'acc_scope_need_region');
  assert.strictEqual(validateScopeAccount({ scope_role: 'ADMIN' }).code, 'acc_bad_scope_role');
  assert.strictEqual(validateScopeAccount({}).code, 'acc_bad_scope_role');
});

// ───────── 9. 红线七类完整性 ─────────
test('REDLINE_CATEGORIES: 七类齐全(方案 §6.3 红线口径)', () => {
  assert.strictEqual(REDLINE_CATEGORIES.length, 7);
  for (const c of ['id_card_raw', 'phone_raw', 'payment_credential', 'cross_region_data', 'minor_under_18', 'health_medical_bio', 'attachment_raw']) {
    assert.ok(REDLINE_CATEGORIES.indexOf(c) >= 0, c);
  }
});
