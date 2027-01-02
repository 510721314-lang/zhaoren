// admin-action 入口契约测试 · P0 技术遗留补齐：区域主数据/绑定/区域配置中心/改派审批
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
const NOW = Date.now();

function acc(id, account, fields) {
  return Object.assign({ _id: id, account, status: 'active', is_deleted: false, role: '' }, fields);
}
function sess(id, account) { return { _id: id, account, expires_at: NOW + 3600e3, is_deleted: false }; }
function makeStore() {
  return {
    admin_config: { global: { env: 'dev', admin_openids: [ADMIN], dev_until: NOW + 7200e3, phone_aes_key: 'a'.repeat(64), city_enabled: ['成都', '重庆'] } },
    admin_accounts: {
      a_ops1: acc('a_ops1', 'ops1', { scope_role: 'P_OPS' }),
      a_ops2: acc('a_ops2', 'ops2', { scope_role: 'P_OPS' }),
      a_audit: acc('a_audit', 'audit1', { scope_role: 'P_AUDIT' }),
      a_fin: acc('a_fin', 'fin1', { scope_role: 'P_FINANCE' }),
      a_super: acc('a_super', 'super1', { scope_role: 'P_SUPER' }),
      a_radm: acc('a_radm', 'radm1', { scope_role: 'R_ADMIN', org_id: 'ORG_TEST_1', region_ids: [REG_A] }),
      a_radm2: acc('a_radm2', 'radm2', { scope_role: 'R_ADMIN', org_id: 'ORG_TEST_2', region_ids: [REG_B] })
    },
    admin_web_sessions: {
      tok_ops1: sess('tok_ops1', 'ops1'), tok_ops2: sess('tok_ops2', 'ops2'), tok_audit: sess('tok_audit', 'audit1'),
      tok_fin: sess('tok_fin', 'fin1'), tok_super: sess('tok_super', 'super1'),
      tok_radm: sess('tok_radm', 'radm1'), tok_radm2: sess('tok_radm2', 'radm2')
    },
    partner_org: {
      fx_org_1: { _id: 'fx_org_1', org_id: 'ORG_TEST_1', name: '合作方1', status: 'active', is_deleted: false, created_at: NOW - 2000 },
      fx_org_2: { _id: 'fx_org_2', org_id: 'ORG_TEST_2', name: '合作方2', status: 'active', is_deleted: false, created_at: NOW - 2000 }
    },
    region: {
      region_default: { _id: 'region_default', region_id: 'region_default', name: '成都默认区域', city_code: '成都', district_codes: [], status: 'active', created_at: NOW - 3000, updated_at: NOW - 3000, is_deleted: false },
      fx_region_a: { _id: 'fx_region_a', region_id: REG_A, name: 'A 区', city_code: 'REG_A_CITY', district_codes: [], status: 'active', is_test: true, created_at: NOW - 2000, updated_at: NOW - 2000, is_deleted: false },
      fx_region_b: { _id: 'fx_region_b', region_id: REG_B, name: 'B 区', city_code: 'REG_B_CITY', district_codes: [], status: 'active', is_test: true, created_at: NOW - 2000, updated_at: NOW - 2000, is_deleted: false }
    },
    region_config: {},
    region_org_binding: {
      fx_binding_a: { _id: 'fx_binding_a', binding_id: 'BIND_TEST_A', region_id: REG_A, org_id: 'ORG_TEST_1', status: 'active', priority: 1, weight: 1, capacity_quota: 10, quota_used: 4, created_at: NOW - 1000, updated_at: NOW - 1000, is_deleted: false },
      fx_binding_b: { _id: 'fx_binding_b', binding_id: 'BIND_TEST_B', region_id: REG_B, org_id: 'ORG_TEST_2', status: 'active', priority: 1, weight: 1, capacity_quota: 20, quota_used: 5, created_at: NOW - 1000, updated_at: NOW - 1000, is_deleted: false }
    },
    region_assignment_override: {},
    order_main: {
      o_unpaid: { _id: 'o_unpaid', order_no: 'ORD-U1', region_id: REG_A, org_id: 'ORG_TEST_1', status: 'S1', total_fen: 1000, is_deleted: false },
      o_unpaid2: { _id: 'o_unpaid2', order_no: 'ORD-U2', region_id: REG_A, org_id: 'ORG_TEST_1', status: 'S0', total_fen: 2000, is_deleted: false },
      o_unpaid3: { _id: 'o_unpaid3', order_no: 'ORD-U3', region_id: REG_A, org_id: 'ORG_TEST_1', status: 'S1', total_fen: 3000, is_deleted: false },
      o_paid: { _id: 'o_paid', order_no: 'ORD-P1', region_id: REG_A, org_id: 'ORG_TEST_1', status: 'S9', total_fen: 5000, fund: { paid_fen: 5000 }, is_deleted: false },
      o_paid_fen: { _id: 'o_paid_fen', order_no: 'ORD-P2', region_id: REG_A, org_id: 'ORG_TEST_1', status: 'S1', total_fen: 4000, fund: { paid_fen: 1 }, is_deleted: false }
    },
    demand: {
      d_open: { _id: 'd_open', region_id: REG_A, org_id: 'ORG_TEST_1', status: 'open', is_deleted: false }
    },
    platform_event: {}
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

test('P0 遗留放行表: 区域/绑定/配置/改派按矩阵(区域配置写仅 P_SUPER, 配置读按作用域)', () => {
  const ops = resolveScope({ scope_role: 'P_OPS' });
  assert.strictEqual(canScopeAccess(ops, 'region_create'), true);
  assert.strictEqual(canScopeAccess(ops, 'region_org_bind'), true);
  assert.strictEqual(canScopeAccess(ops, 'region_config_get'), true);
  assert.strictEqual(canScopeAccess(ops, 'region_config_set'), false);
  assert.strictEqual(canScopeAccess(ops, 'region_override_approve'), true);
  const audit = resolveScope({ scope_role: 'P_AUDIT' });
  assert.strictEqual(canScopeAccess(audit, 'region_list'), true);
  assert.strictEqual(canScopeAccess(audit, 'region_create'), false);
  const radm = resolveScope({ scope_role: 'R_ADMIN', org_id: 'ORG_TEST_1', region_ids: [REG_A] });
  assert.strictEqual(canScopeAccess(radm, 'region_config_get'), true);
  assert.strictEqual(canScopeAccess(radm, 'region_override_request'), true);
  assert.strictEqual(canScopeAccess(radm, 'region_override_approve'), false);
  assert.strictEqual(canScopeAccess(radm, 'region_create'), false);
});

test('区域主数据: 创建/重复/校验 → 更新 → 状态机(CAS+原因) → city_enabled 派生与缓存失效', async () => {
  const store = makeStore();
  const { main, sdk } = boot(store);
  const bad = await call(main, 'tok_ops1', 'region_create', { region_id: 'x', name: 'bad', city_code: '绵阳' });
  assert.strictEqual(bad.ok, false);
  const created = await call(main, 'tok_ops1', 'region_create', { region_id: 'REGION_C_1', name: '测试分区一', city_code: '绵阳', district_codes: ['A区', 'B区'], status: 'active', enforcement: 'shadow' });
  assert.strictEqual(created.ok, true, created.msg);
  assert.strictEqual(created.data.city_enabled_changed, true);
  assert.deepStrictEqual(created.data.city_enabled, ['成都', '重庆', '绵阳']);
  assert.strictEqual(store.region.REGION_C_1.enforcement, 'shadow');
  assert.deepStrictEqual(store.admin_config.global.city_enabled, ['成都', '重庆', '绵阳']);
  const dup = await call(main, 'tok_ops2', 'region_create', { region_id: 'REGION_C_1', name: '重复', city_code: '绵阳' });
  assert.strictEqual(dup.ok, false);
  assert.strictEqual(dup.code, 'REGION_EXISTS');

  const upd = await call(main, 'tok_ops1', 'region_update', { region_id: 'REGION_C_1', name: '测试分区一改', district_codes: ['A区'], enforcement: 'enforce' });
  assert.strictEqual(upd.ok, true, upd.msg);
  assert.strictEqual(store.region.REGION_C_1.name, '测试分区一改');
  assert.strictEqual(store.region.REGION_C_1.enforcement, 'enforce');
  const updClosed = await call(main, 'tok_audit', 'region_update', { region_id: 'REGION_C_1', name: 'x' });
  assert.strictEqual(updClosed.ok, false); // P_AUDIT 未授写

  const noReason = await call(main, 'tok_ops1', 'region_set_status', { region_id: 'REGION_C_1', status: 'suspended' });
  assert.strictEqual(noReason.ok, false);
  assert.strictEqual(noReason.code, 'REGION_STATUS_REASON_REQUIRED');
  const susp = await call(main, 'tok_ops1', 'region_set_status', { region_id: 'REGION_C_1', status: 'suspended', reason: '容量复核暂停' });
  assert.strictEqual(susp.ok, true, susp.msg);
  assert.deepStrictEqual(store.admin_config.global.city_enabled, ['成都', '重庆']);
  const back = await call(main, 'tok_ops1', 'region_set_status', { region_id: 'REGION_C_1', status: 'active', reason: '恢复运营' });
  assert.strictEqual(back.ok, true, back.msg);
  assert.deepStrictEqual(store.admin_config.global.city_enabled, ['成都', '重庆', '绵阳']);
  const closed = await call(main, 'tok_ops1', 'region_set_status', { region_id: 'REGION_C_1', status: 'closed', reason: '试点结束关闭' });
  assert.strictEqual(closed.ok, true, closed.msg);
  assert.deepStrictEqual(store.admin_config.global.city_enabled, ['成都', '重庆']);
  const reopen = await call(main, 'tok_ops1', 'region_set_status', { region_id: 'REGION_C_1', status: 'active', reason: '尝试重开' });
  assert.strictEqual(reopen.ok, false);
  assert.strictEqual(reopen.code, 'REGION_STATUS_TRANSITION');
  const updAfterClosed = await call(main, 'tok_ops1', 'region_update', { region_id: 'REGION_C_1', name: 'x' });
  assert.strictEqual(updAfterClosed.code, 'REGION_CLOSED');

  // 关闭成都默认区域(唯一成都非测试 active 区域) → 仅移除成都, 重庆(无区域文档)保留
  const suspDefault = await call(main, 'tok_ops1', 'region_set_status', { region_id: 'region_default', status: 'suspended', reason: '默认区维护演练' });
  assert.strictEqual(suspDefault.ok, true, suspDefault.msg);
  assert.deepStrictEqual(store.admin_config.global.city_enabled, ['重庆']);
  const restoreDefault = await call(main, 'tok_ops1', 'region_set_status', { region_id: 'region_default', status: 'active', reason: '恢复默认区' });
  assert.strictEqual(restoreDefault.ok, true);
  assert.deepStrictEqual(store.admin_config.global.city_enabled, ['重庆', '成都']);

  const list = await call(main, 'tok_audit', 'region_list', { size: 10 });
  assert.strictEqual(list.ok, true);
  assert.ok(list.data.total >= 1);
  assert.ok(list.data.list.some((x) => x.region_id === 'REGION_C_1'));
  const listFail = await call(main, 'tok_radm', 'region_list', {});
  assert.strictEqual(listFail.ok, false);

  const types = (sdk.writes.platform_event || []).filter((e) => e.data && String(e.data.type || '').indexOf('region_') === 0).map((e) => e.data.type);
  assert.ok(types.indexOf('region_create') >= 0);
  assert.ok(types.indexOf('region_update') >= 0);
  assert.ok(types.indexOf('region_set_status') >= 0);
});

test('区域合作方绑定: 校验/唯一冲突/CAS 状态机/解绑/终止不可逆', async () => {
  const store = makeStore();
  const { main, sdk } = boot(store);
  const badRegion = await call(main, 'tok_ops1', 'region_org_bind', { region_id: 'REGION_NOPE', org_id: 'ORG_TEST_2' });
  assert.strictEqual(badRegion.ok, false);
  assert.strictEqual(badRegion.code, 'REGION_NOT_FOUND');
  const badOrg = await call(main, 'tok_ops1', 'region_org_bind', { region_id: REG_A, org_id: 'ORG_NOPE' });
  assert.strictEqual(badOrg.code, 'ORG_NOT_FOUND');
  const noScope = await call(main, 'tok_radm', 'region_org_bind', { region_id: REG_A, org_id: 'ORG_TEST_2' });
  assert.strictEqual(noScope.ok, false);

  const bind = await call(main, 'tok_ops1', 'region_org_bind', {
    region_id: REG_A, org_id: 'ORG_TEST_2', binding_id: 'BIND_A_O2',
    priority: 5, weight: 3, scene_whitelist: ['W1', 'W4'], capacity_quota: 100, quota_period: 'week'
  });
  assert.strictEqual(bind.ok, true, bind.msg);
  assert.strictEqual(store.region_org_binding.BIND_A_O2.weight, 3);
  assert.strictEqual(store.region_org_binding.BIND_A_O2.status, 'active');
  const dup = await call(main, 'tok_ops1', 'region_org_bind', { region_id: REG_A, org_id: 'ORG_TEST_2' });
  assert.strictEqual(dup.code, 'REGION_ORG_CONFLICT');
  const dupId = await call(main, 'tok_ops1', 'region_org_bind', { region_id: REG_B, org_id: 'ORG_TEST_1', binding_id: 'BIND_A_O2' });
  assert.strictEqual(dupId.code, 'REGION_ORG_CONFLICT');

  const susp = await call(main, 'tok_ops2', 'region_org_set_status', { binding_id: 'BIND_A_O2', status: 'suspended', reason: '服务质量复核' });
  assert.strictEqual(susp.ok, true, susp.msg);
  assert.strictEqual(store.region_org_binding.BIND_A_O2.status, 'suspended');
  const act = await call(main, 'tok_ops2', 'region_org_set_status', { binding_id: 'BIND_A_O2', status: 'active', reason: '复核通过恢复' });
  assert.strictEqual(act.ok, true, act.msg);
  const noReason = await call(main, 'tok_ops1', 'region_org_unbind', { binding_id: 'BIND_A_O2' });
  assert.strictEqual(noReason.code, 'REGION_ORG_REASON_REQUIRED');
  const unbind = await call(main, 'tok_ops1', 'region_org_unbind', { binding_id: 'BIND_A_O2', reason: '终止合作解绑' });
  assert.strictEqual(unbind.ok, true, unbind.msg);
  assert.strictEqual(store.region_org_binding.BIND_A_O2.status, 'terminated');
  const reactivate = await call(main, 'tok_ops1', 'region_org_set_status', { binding_id: 'BIND_A_O2', status: 'active', reason: '尝试恢复' });
  assert.strictEqual(reactivate.code, 'REGION_ORG_STATUS_TRANSITION');
  const reBind = await call(main, 'tok_ops1', 'region_org_bind', { region_id: REG_A, org_id: 'ORG_TEST_2' });
  assert.strictEqual(reBind.ok, true, '终止后可重新绑定: ' + reBind.msg);

  const types = (sdk.writes.platform_event || []).filter((e) => e.data && String(e.data.type || '').indexOf('region_org') === 0).map((e) => e.data.type);
  assert.ok(types.indexOf('region_org_bind') >= 0);
  assert.ok(types.indexOf('region_org_set_status') >= 0);
  assert.ok(types.indexOf('region_org_unbind') >= 0);
});

test('区域配置中心: 版本化 set/publish/rollback + routing_config_set + 能力/作用域门控', async () => {
  const store = makeStore();
  const { main, sdk } = boot(store);
  const empty = await call(main, 'tok_ops1', 'region_config_get', { region_id: REG_A });
  assert.strictEqual(empty.ok, true, empty.msg);
  assert.strictEqual(empty.data.active, null);

  const opsSet = await call(main, 'tok_ops1', 'region_config_set', { region_id: REG_A, overrides: { scene_list: ['W1'], routing_mode: 'priority' }, reason: '运营写配置' });
  assert.strictEqual(opsSet.ok, false, 'P_OPS 无 region.config.write 能力');
  const noReason = await call(main, 'tok_super', 'region_config_set', { region_id: REG_A, overrides: {} });
  assert.strictEqual(noReason.code, 'REGION_CONFIG_REASON_REQUIRED');
  const badOv = await call(main, 'tok_super', 'region_config_set', { region_id: REG_A, overrides: { routing_mode: 'bad' }, reason: '非法配置' });
  assert.strictEqual(badOv.code, 'REGION_CONFIG_BAD_FIELD');
  const set1 = await call(main, 'tok_super', 'region_config_set', { region_id: REG_A, overrides: { scene_list: ['W1', 'W4'], routing_mode: 'priority', publish_distance_max_km: 20 }, effective_from: NOW - 1000, effective_to: NOW + 100000, reason: '初始化 A 区配置 v1' });
  assert.strictEqual(set1.ok, true, set1.msg);
  assert.strictEqual(store.region_config.cfg_region_test_a_v1.status, 'draft');
  const pub1 = await call(main, 'tok_super', 'region_config_publish', { region_id: REG_A, version: 1, reason: '发布 v1' });
  assert.strictEqual(pub1.ok, true, pub1.msg);
  assert.strictEqual(store.region_config.cfg_region_test_a_v1.status, 'active');
  const idem = await call(main, 'tok_super', 'region_config_publish', { region_id: REG_A, version: 1, reason: '重复发布' });
  assert.strictEqual(idem.ok, true);
  assert.strictEqual(idem.data.idempotent, true);

  const route = await call(main, 'tok_ops1', 'routing_config_set', { region_id: REG_A, routing_mode: 'weighted', capacity_quota_period: 'week', reason: '切换加权路由' });
  assert.strictEqual(route.ok, true, route.msg);
  assert.strictEqual(store.region_config.cfg_region_test_a_v1.overrides.routing_mode, 'weighted');
  assert.strictEqual(store.region_config.cfg_region_test_a_v1.overrides.scene_list.length, 2);
  const routeBad = await call(main, 'tok_ops1', 'routing_config_set', { region_id: REG_A, routing_mode: 'x', reason: '非法路由' });
  assert.strictEqual(routeBad.ok, false);

  const getA = await call(main, 'tok_radm', 'region_config_get', { region_id: REG_A });
  assert.strictEqual(getA.ok, true, getA.msg);
  assert.strictEqual(getA.data.active.version, 1);
  assert.strictEqual(getA.data.active.overrides.routing_mode, 'weighted');
  const getCross = await call(main, 'tok_radm2', 'region_config_get', { region_id: REG_A });
  assert.strictEqual(getCross.code, 'CROSS_REGION_FORBIDDEN');

  const set2 = await call(main, 'tok_super', 'region_config_set', { region_id: REG_A, overrides: { scene_list: ['W1'], routing_mode: 'manual' }, reason: 'v2 场景收敛' });
  assert.strictEqual(set2.ok, true, set2.msg);
  const pub2 = await call(main, 'tok_super', 'region_config_publish', { region_id: REG_A, version: 2, reason: '发布 v2' });
  assert.strictEqual(pub2.ok, true, pub2.msg);
  assert.deepStrictEqual(pub2.data.archived_versions, [1]);
  assert.strictEqual(store.region_config.cfg_region_test_a_v1.status, 'archived');
  assert.strictEqual(store.region_config.cfg_region_test_a_v2.status, 'active');

  const rbBad = await call(main, 'tok_super', 'region_config_rollback', { region_id: REG_A, to_version: 99, reason: '回滚不存在版本' });
  assert.strictEqual(rbBad.code, 'REGION_CONFIG_VERSION_NOT_FOUND');
  const rb = await call(main, 'tok_super', 'region_config_rollback', { region_id: REG_A, to_version: 1, reason: '回滚到加权路由 v1' });
  assert.strictEqual(rb.ok, true, rb.msg);
  assert.strictEqual(rb.data.version, 3);
  assert.strictEqual(rb.data.rolled_back_from, 1);
  assert.strictEqual(store.region_config.cfg_region_test_a_v3.status, 'active');
  assert.strictEqual(store.region_config.cfg_region_test_a_v2.status, 'archived');
  const get2 = await call(main, 'tok_super', 'region_config_get', { region_id: REG_A });
  assert.strictEqual(get2.data.active.version, 3);
  assert.strictEqual(get2.data.active.overrides.routing_mode, 'weighted');
  assert.strictEqual(get2.data.list.length, 3);
  const getVer = await call(main, 'tok_super', 'region_config_get', { region_id: REG_A, version: 2 });
  assert.strictEqual(getVer.data.list.length, 1);
  assert.strictEqual(getVer.data.list[0].status, 'archived');

  const types = (sdk.writes.platform_event || []).filter((e) => e.data && String(e.data.type || '').indexOf('region_') === 0).map((e) => e.data.type);
  assert.ok(types.indexOf('region_config_set') >= 0);
  assert.ok(types.indexOf('region_config_publish') >= 0);
  assert.ok(types.indexOf('region_config_rollback') >= 0);
  assert.ok(types.indexOf('region_routing_config_set') >= 0);
});

test('改派审批: 申请校验/已支付锁定/防自批/审批应用/驳回/作用域', async () => {
  const store = makeStore();
  const { main, sdk } = boot(store);
  const bindTarget = await call(main, 'tok_ops1', 'region_org_bind', { region_id: REG_A, org_id: 'ORG_TEST_2', binding_id: 'BIND_A_O2', capacity_quota: 100 });
  assert.strictEqual(bindTarget.ok, true, bindTarget.msg);

  const paid = await call(main, 'tok_ops1', 'region_override_request', { region_id: REG_A, order_id: 'o_paid', from_org_id: 'ORG_TEST_1', to_org_id: 'ORG_TEST_2', reason: '尝试改派已支付单' });
  assert.strictEqual(paid.code, 'ORDER_PAID_LOCKED');
  const paidFen = await call(main, 'tok_ops1', 'region_override_request', { region_id: REG_A, order_id: 'o_paid_fen', from_org_id: 'ORG_TEST_1', to_org_id: 'ORG_TEST_2', reason: '资金已支付锁定' });
  assert.strictEqual(paidFen.code, 'ORDER_PAID_LOCKED');
  const mismatch = await call(main, 'tok_ops1', 'region_override_request', { region_id: REG_A, order_id: 'o_unpaid', from_org_id: 'ORG_TEST_2', to_org_id: 'ORG_TEST_1', reason: '归属不匹配' });
  assert.strictEqual(mismatch.code, 'OVERRIDE_FROM_MISMATCH');
  const cross = await call(main, 'tok_radm2', 'region_override_request', { region_id: REG_A, order_id: 'o_unpaid', from_org_id: 'ORG_TEST_1', to_org_id: 'ORG_TEST_2', reason: '跨区申请' });
  assert.strictEqual(cross.code, 'CROSS_REGION_FORBIDDEN');
  const otherOrg = await call(main, 'tok_radm', 'region_override_request', { region_id: REG_A, order_id: 'o_unpaid', from_org_id: 'ORG_TEST_2', to_org_id: 'ORG_TEST_1', reason: '区域角色为他人申请' });
  assert.ok(otherOrg.ok === false);

  const req = await call(main, 'tok_ops1', 'region_override_request', { region_id: REG_A, order_id: 'o_unpaid', from_org_id: 'ORG_TEST_1', to_org_id: 'ORG_TEST_2', reason: '服务能力调整人工改派' });
  assert.strictEqual(req.ok, true, req.msg);
  assert.strictEqual(req.data.override.status, 'pending');
  assert.strictEqual(req.data.override.applicant, 'ops1');
  const dup = await call(main, 'tok_ops2', 'region_override_request', { region_id: REG_A, order_id: 'o_unpaid', from_org_id: 'ORG_TEST_1', to_org_id: 'ORG_TEST_2', reason: '重复申请' });
  assert.strictEqual(dup.code, 'OVERRIDE_PENDING_EXISTS');

  const ovrId = req.data.override.override_id;
  const self = await call(main, 'tok_ops1', 'region_override_approve', { override_id: ovrId, decision: 'approved', reason: '自批' });
  assert.strictEqual(self.code, 'OVERRIDE_SELF_APPROVAL');
  const appr = await call(main, 'tok_ops2', 'region_override_approve', { override_id: ovrId, decision: 'approved', reason: '复核通过改派' });
  assert.strictEqual(appr.ok, true, appr.msg);
  assert.strictEqual(appr.data.status, 'approved');
  assert.strictEqual(store.region_assignment_override[ovrId].status, 'approved');
  assert.strictEqual(store.region_assignment_override[ovrId].approver, 'ops2');
  assert.strictEqual(store.order_main.o_unpaid.org_id, 'ORG_TEST_2', '审批通过后订单归属已改派');
  assert.strictEqual(store.order_main.o_unpaid.region_override_id, ovrId);
  const again = await call(main, 'tok_ops2', 'region_override_approve', { override_id: ovrId, decision: 'approved', reason: '重复审批' });
  assert.strictEqual(again.code, 'OVERRIDE_CONFLICT');

  // 区域角色申请本机构订单 + 平台驳回
  const req2 = await call(main, 'tok_radm', 'region_override_request', { region_id: REG_A, demand_id: 'd_open', from_org_id: 'ORG_TEST_1', to_org_id: 'ORG_TEST_2', reason: '区域申请改派需求' });
  assert.strictEqual(req2.ok, true, req2.msg);
  assert.strictEqual(req2.data.override.applicant, 'radm1');
  const rejBad = await call(main, 'tok_ops1', 'region_override_approve', { override_id: req2.data.override.override_id, decision: 'rejected' });
  assert.strictEqual(rejBad.code, 'OVERRIDE_REJECT_REASON_REQUIRED');
  const rej = await call(main, 'tok_ops1', 'region_override_approve', { override_id: req2.data.override.override_id, decision: 'rejected', reason: '依据不足驳回' });
  assert.strictEqual(rej.ok, true, rej.msg);
  assert.strictEqual(store.region_assignment_override[req2.data.override.override_id].status, 'rejected');
  assert.strictEqual(store.demand.d_open.org_id, 'ORG_TEST_1', '驳回不改归属');

  // 审批时资金状态变化锁定
  const req3 = await call(main, 'tok_ops1', 'region_override_request', { region_id: REG_A, order_id: 'o_unpaid3', from_org_id: 'ORG_TEST_1', to_org_id: 'ORG_TEST_2', reason: '申请后订单被支付' });
  assert.strictEqual(req3.ok, true, req3.msg);
  store.order_main.o_unpaid3.status = 'S2';
  const lockedAtApprove = await call(main, 'tok_ops2', 'region_override_approve', { override_id: req3.data.override.override_id, decision: 'approved', reason: '审批时已支付' });
  assert.strictEqual(lockedAtApprove.code, 'ORDER_PAID_LOCKED');
  assert.strictEqual(store.region_assignment_override[req3.data.override.override_id].status, 'pending');

  const listOps = await call(main, 'tok_ops1', 'region_override_list', { region_id: REG_A });
  assert.strictEqual(listOps.ok, true);
  assert.ok(listOps.data.total >= 3);
  const listAudit = await call(main, 'tok_audit', 'region_override_list', { status: 'approved' });
  assert.strictEqual(listAudit.ok, true);
  const listCross = await call(main, 'tok_radm2', 'region_override_list', { region_id: REG_A });
  assert.strictEqual(listCross.code, 'CROSS_REGION_FORBIDDEN');
  const listScope = await call(main, 'tok_radm', 'region_override_list', {});
  assert.strictEqual(listScope.ok, true);
  assert.ok(listScope.data.list.every((x) => x.region_id === REG_A));
  const listForbidden = await call(main, 'tok_radm', 'region_override_approve', { override_id: ovrId, decision: 'approved', reason: '区域角色无审批权' });
  assert.strictEqual(listForbidden.ok, false);

  const types = (sdk.writes.platform_event || []).filter((e) => e.data && String(e.data.type || '').indexOf('region_override_') === 0).map((e) => e.data.type);
  assert.ok(types.indexOf('region_override_request') >= 0);
  assert.ok(types.indexOf('region_override_approve') >= 0);
});

test('审计与只读列表: 平台/审核读取, 区域跨区拒绝', async () => {
  const store = makeStore();
  const { main } = boot(store);
  const listOps = await call(main, 'tok_ops1', 'region_list', {});
  assert.strictEqual(listOps.ok, true);
  const listFin = await call(main, 'tok_fin', 'region_list', {});
  assert.strictEqual(listFin.ok, false);
  const listAudit = await call(main, 'tok_audit', 'region_list', {});
  assert.strictEqual(listAudit.ok, true);
  const ovrList = await call(main, 'tok_audit', 'region_override_list', {});
  assert.strictEqual(ovrList.ok, true);
  const cfgAudit = await call(main, 'tok_audit', 'region_config_get', { region_id: REG_A });
  assert.strictEqual(cfgAudit.ok, true);
  const cfgFin = await call(main, 'tok_fin', 'region_config_get', { region_id: REG_A });
  assert.strictEqual(cfgFin.ok, true);
});
