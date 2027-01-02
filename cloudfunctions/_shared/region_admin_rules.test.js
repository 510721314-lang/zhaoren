// region_admin_rules.test.js — P0 技术遗留补齐纯规则单测(区域主数据/状态机/city_enabled 派生/绑定/配置中心/改派审批)
const test = require('node:test');
const assert = require('node:assert');
const R = require('./region_admin_rules');

test('validateRegionCreate: 合法/缺字段/非法ID/status/geo_policy 校验', () => {
  const ok = R.validateRegionCreate({ region_id: 'REGION_CQ_1', name: '重庆一区', city_code: '重庆', district_codes: ['渝中区', '渝中区'], geo_policy: { radius_km: 30 } });
  assert.strictEqual(ok.ok, true);
  assert.strictEqual(ok.fields.status, 'draft');
  assert.strictEqual(ok.fields.enforcement, 'enforce');
  assert.deepStrictEqual(ok.fields.district_codes, ['渝中区']);
  assert.strictEqual(R.validateRegionCreate({ region_id: 'REGION_CQ_2', name: '重庆二区', city_code: '重庆', enforcement: 'shadow' }).fields.enforcement, 'shadow');
  assert.strictEqual(R.validateRegionCreate({ region_id: 'REGION_CQ_3', name: '重庆三区', city_code: '重庆', enforcement: 'bad' }).code, 'REGION_BAD_FIELD');
  assert.strictEqual(R.validateRegionCreate({ region_id: 'x', name: 'a', city_code: 'c' }).code, 'REGION_BAD_FIELD');
  assert.strictEqual(R.validateRegionCreate({ region_id: 'REGION_X', name: '', city_code: 'c' }).code, 'REGION_BAD_FIELD');
  assert.strictEqual(R.validateRegionCreate({ region_id: 'REGION_X', name: 'a', city_code: '' }).code, 'REGION_BAD_FIELD');
  assert.strictEqual(R.validateRegionCreate({ region_id: 'REGION_X', name: 'a', city_code: 'c', status: 'closed' }).code, 'REGION_BAD_FIELD');
  assert.strictEqual(R.validateRegionCreate({ region_id: 'REGION_X', name: 'a', city_code: 'c', parent_region_id: 'REGION_X' }).code, 'REGION_BAD_FIELD');
  assert.strictEqual(R.validateRegionCreate({ region_id: 'REGION_X', name: 'a', city_code: 'c', geo_policy: 'x' }).code, 'REGION_BAD_FIELD');
  const active = R.validateRegionCreate({ region_id: 'REGION_X', name: 'a', city_code: 'c', status: 'active' });
  assert.strictEqual(active.fields.status, 'active');
});

test('validateRegionUpdate: 部分字段/空更新/非法值', () => {
  const ok = R.validateRegionUpdate({ name: '新名', district_codes: ['A', 'B'], parent_region_id: '' });
  assert.strictEqual(ok.ok, true);
  assert.strictEqual(ok.fields.name, '新名');
  assert.strictEqual(ok.fields.parent_region_id, null);
  assert.strictEqual(R.validateRegionUpdate({ enforcement: 'shadow' }).fields.enforcement, 'shadow');
  assert.strictEqual(R.validateRegionUpdate({ enforcement: 'bad' }).code, 'REGION_BAD_FIELD');
  assert.strictEqual(R.validateRegionUpdate({}).code, 'REGION_BAD_FIELD');
  assert.strictEqual(R.validateRegionUpdate({ city_code: '' }).code, 'REGION_BAD_FIELD');
  assert.strictEqual(R.validateRegionUpdate({ geo_policy: [] }).code, 'REGION_BAD_FIELD');
});

test('canTransitionRegion: 状态机 draft/active/suspended/closed 与终态 closed', () => {
  assert.strictEqual(R.canTransitionRegion('draft', 'active').ok, true);
  assert.strictEqual(R.canTransitionRegion('draft', 'closed').ok, true);
  assert.strictEqual(R.canTransitionRegion('draft', 'suspended').code, 'REGION_STATUS_TRANSITION');
  assert.strictEqual(R.canTransitionRegion('active', 'suspended').ok, true);
  assert.strictEqual(R.canTransitionRegion('active', 'draft').code, 'REGION_STATUS_TRANSITION');
  assert.strictEqual(R.canTransitionRegion('suspended', 'active').ok, true);
  assert.strictEqual(R.canTransitionRegion('suspended', 'closed').ok, true);
  assert.strictEqual(R.canTransitionRegion('closed', 'active').code, 'REGION_STATUS_TRANSITION');
  assert.strictEqual(R.canTransitionRegion('active', 'active').code, 'REGION_STATUS_UNCHANGED');
  assert.strictEqual(R.canTransitionRegion('bad', 'active').code, 'REGION_BAD_FIELD');
});

test('nextCityEnabled: 仅受影响城市增量派生; 无区域文档保留原值; active 增/全非active 删; 忽略 is_deleted', () => {
  const prev = ['成都', '重庆'];
  const noDoc = R.nextCityEnabled(prev, '重庆', []);
  assert.deepStrictEqual(noDoc.list, prev);
  assert.strictEqual(noDoc.changed, false);
  const add = R.nextCityEnabled(prev, '绵阳', [{ city_code: '绵阳', status: 'active' }]);
  assert.deepStrictEqual(add.list, ['成都', '重庆', '绵阳']);
  assert.strictEqual(add.changed, true);
  const keep = R.nextCityEnabled(prev, '成都', [{ city_code: '成都', status: 'active' }]);
  assert.deepStrictEqual(keep.list, prev);
  assert.strictEqual(keep.changed, false);
  const rm = R.nextCityEnabled(prev, '成都', [{ city_code: '成都', status: 'suspended' }, { city_code: '成都', status: 'draft' }]);
  assert.deepStrictEqual(rm.list, ['重庆']);
  assert.strictEqual(rm.changed, true);
  const withDeleted = R.nextCityEnabled(prev, '成都', [{ city_code: '成都', status: 'active' }, { city_code: '成都', status: 'suspended', is_deleted: true }]);
  assert.ok(withDeleted.list.indexOf('成都') >= 0);
});

test('validateBindingFields: 新建默认/非法 priority/weight/effective 窗口/直接 terminated 拒绝', () => {
  const ok = R.validateBindingFields({ region_id: 'REGION_A', org_id: 'ORG_1', priority: 5, weight: 2, capacity_quota: 100, effective_from: 1000, effective_to: 2000 }, true);
  assert.strictEqual(ok.ok, true);
  assert.strictEqual(ok.fields.status, 'active');
  assert.strictEqual(ok.fields.quota_period, 'month');
  assert.strictEqual(ok.fields.priority, 5);
  const def = R.validateBindingFields({ region_id: 'REGION_A', org_id: 'ORG_1' }, true);
  assert.strictEqual(def.fields.weight, 1);
  assert.strictEqual(def.fields.capacity_quota, 0);
  assert.strictEqual(R.validateBindingFields({ region_id: 'REGION_A', org_id: 'ORG_1', weight: 0 }, true).code, 'REGION_ORG_BAD_FIELD');
  assert.strictEqual(R.validateBindingFields({ region_id: 'REGION_A', org_id: 'ORG_1', priority: -1 }, true).code, 'REGION_ORG_BAD_FIELD');
  assert.strictEqual(R.validateBindingFields({ region_id: 'REGION_A', org_id: 'ORG_1', quota_period: 'year' }, true).code, 'REGION_ORG_BAD_FIELD');
  assert.strictEqual(R.validateBindingFields({ region_id: 'REGION_A', org_id: 'ORG_1', effective_from: 2000, effective_to: 1000 }, true).code, 'REGION_ORG_BAD_FIELD');
  assert.strictEqual(R.validateBindingFields({ region_id: 'REGION_A', org_id: 'ORG_1', status: 'terminated' }, true).code, 'REGION_ORG_BAD_FIELD');
  assert.strictEqual(R.validateBindingFields({}, false).code, 'REGION_ORG_BAD_FIELD');
  assert.strictEqual(R.validateBindingFields({ priority: 3 }, false).fields.priority, 3);
});

test('canTransitionBinding: active/suspended/terminated 与终态', () => {
  assert.strictEqual(R.canTransitionBinding('active', 'suspended').ok, true);
  assert.strictEqual(R.canTransitionBinding('active', 'terminated').ok, true);
  assert.strictEqual(R.canTransitionBinding('suspended', 'active').ok, true);
  assert.strictEqual(R.canTransitionBinding('suspended', 'terminated').ok, true);
  assert.strictEqual(R.canTransitionBinding('terminated', 'active').code, 'REGION_ORG_STATUS_TRANSITION');
  assert.strictEqual(R.canTransitionBinding('active', 'active').code, 'REGION_ORG_STATUS_UNCHANGED');
});

test('validateOverrides/validateEffectiveWindow/validateRoutingPatch: 对象/字段名/大小/routing 枚举', () => {
  assert.strictEqual(R.validateOverrides({ routing_mode: 'weighted', scene_list: ['W1'] }).ok, true);
  assert.strictEqual(R.validateOverrides({ routing_mode: 'bad' }).code, 'REGION_CONFIG_BAD_FIELD');
  assert.strictEqual(R.validateOverrides({ capacity_quota_period: 'year' }).code, 'REGION_CONFIG_BAD_FIELD');
  assert.strictEqual(R.validateOverrides({ 'bad-key': 1 }).code, 'REGION_CONFIG_BAD_FIELD');
  assert.strictEqual(R.validateOverrides([]).code, 'REGION_CONFIG_BAD_FIELD');
  assert.strictEqual(R.validateOverrides({ big: 'x'.repeat(5000) }).code, 'REGION_CONFIG_BAD_FIELD');
  assert.strictEqual(R.validateEffectiveWindow(100, 200).ok, true);
  assert.strictEqual(R.validateEffectiveWindow(200, 100).code, 'REGION_CONFIG_BAD_FIELD');
  assert.strictEqual(R.validateRoutingPatch({ routing_mode: 'manual', capacity_quota_period: 'week' }).ok, true);
  assert.strictEqual(R.validateRoutingPatch({ routing_mode: 'x' }).code, 'REGION_CONFIG_BAD_FIELD');
  assert.strictEqual(R.validateRoutingPatch({}).code, 'REGION_CONFIG_BAD_FIELD');
});

test('nextConfigVersion/configDocId: 最大值+1 与确定性文档 ID', () => {
  assert.strictEqual(R.nextConfigVersion([{ version: 1 }, { version: 3 }, { version: 2 }]), 4);
  assert.strictEqual(R.nextConfigVersion([]), 1);
  assert.strictEqual(R.configDocId('REGION_A', 2), 'cfg_region_a_v2');
});

test('validateOverrideRequest: 必填/同机构拒绝/非法ID/原因长度', () => {
  const ok = R.validateOverrideRequest({ region_id: 'REGION_A', order_id: 'o1', from_org_id: 'ORG_1', to_org_id: 'ORG_2', reason: '人工改派' });
  assert.strictEqual(ok.ok, true);
  assert.strictEqual(R.validateOverrideRequest({ region_id: 'REGION_A', order_id: 'o1', from_org_id: 'ORG_1', to_org_id: 'ORG_1', reason: '人工改派' }).code, 'OVERRIDE_BAD_FIELD');
  assert.strictEqual(R.validateOverrideRequest({ region_id: 'REGION_A', from_org_id: 'ORG_1', to_org_id: 'ORG_2', reason: '人工改派' }).code, 'OVERRIDE_BAD_FIELD');
  assert.strictEqual(R.validateOverrideRequest({ region_id: 'REGION_A', order_id: 'o1', from_org_id: 'ORG_1', to_org_id: 'ORG_2', reason: 'x' }).code, 'OVERRIDE_BAD_FIELD');
  assert.strictEqual(R.validateOverrideRequest({ region_id: 'R', demand_id: 'd1', from_org_id: 'ORG_1', to_org_id: 'ORG_2', reason: '人工改派' }).code, 'OVERRIDE_BAD_FIELD');
});

test('overrideOrderLock: 未支付可改派; 已支付/已结算/资金字段锁定', () => {
  assert.strictEqual(R.overrideOrderLock({ status: 'S1', fund: {} }).ok, true);
  assert.strictEqual(R.overrideOrderLock(null).ok, true);
  assert.strictEqual(R.overrideOrderLock({ status: 'S2' }).code, 'ORDER_PAID_LOCKED');
  assert.strictEqual(R.overrideOrderLock({ status: 'S9' }).code, 'ORDER_PAID_LOCKED');
  assert.strictEqual(R.overrideOrderLock({ status: 'S1', fund: { paid_fen: 100 } }).code, 'ORDER_PAID_LOCKED');
  assert.strictEqual(R.overrideOrderLock({ status: 'S0', fund: { settled_at: 123 } }).code, 'ORDER_PAID_LOCKED');
  assert.strictEqual(R.overrideOrderLock({ status: 'S0', paid_at: 123 }).code, 'ORDER_PAID_LOCKED');
});

test('validateOverrideDecision: 审批/驳回原因规则', () => {
  assert.strictEqual(R.validateOverrideDecision('approved', '').ok, true);
  assert.strictEqual(R.validateOverrideDecision('rejected', '').code, 'OVERRIDE_REJECT_REASON_REQUIRED');
  assert.strictEqual(R.validateOverrideDecision('rejected', '材料不全').ok, true);
  assert.strictEqual(R.validateOverrideDecision('bad', 'x').code, 'OVERRIDE_BAD_FIELD');
  assert.strictEqual(R.validateOverrideDecision('approved', 'x'.repeat(201)).code, 'OVERRIDE_BAD_FIELD');
});
