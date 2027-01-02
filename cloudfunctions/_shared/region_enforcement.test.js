// region_enforcement.test.js — P0-L5 region_enforcement 影子/强制开关单测(规范源 _shared/region.js)
const test = require('node:test');
const assert = require('node:assert');
const R = require('./region');

function makeDb(data) {
  const colls = { region: data.regions || [], region_settlement_rule: data.rules || [], region_config: data.configs || [] };
  return {
    collection(name) {
      return {
        where(q) {
          return {
            limit() {
              return {
                async get() {
                  const rows = (colls[name] || []).filter((d) => Object.keys(q || {}).every((k) => d[k] === q[k]));
                  return { data: rows };
                }
              };
            }
          };
        }
      };
    }
  };
}

test('normalizeEnforcement/effectiveEnforcementMode: 缺省 enforce(保持上线区域零变化), 显式 shadow 生效', () => {
  assert.strictEqual(R.normalizeEnforcement(undefined), 'enforce');
  assert.strictEqual(R.normalizeEnforcement(''), 'enforce');
  assert.strictEqual(R.normalizeEnforcement('enforce'), 'enforce');
  assert.strictEqual(R.normalizeEnforcement('shadow'), 'shadow');
  assert.strictEqual(R.effectiveEnforcementMode({ cityDocs: [], region: null }), 'enforce');
  assert.strictEqual(R.effectiveEnforcementMode({ cityDocs: [{ enforcement: 'shadow' }], region: null }), 'shadow');
  assert.strictEqual(R.effectiveEnforcementMode({ cityDocs: [{ enforcement: 'shadow' }, { enforcement: 'enforce' }], region: null }), 'enforce');
  assert.strictEqual(R.effectiveEnforcementMode({ cityDocs: [{ enforcement: 'enforce' }], region: { region_id: 'R1' } }), 'enforce');
  assert.strictEqual(R.effectiveEnforcementMode({ cityDocs: [], region: { region_id: 'R1', enforcement: 'shadow' } }), 'shadow');
});

test('强制模式(默认): 命中区域规则费率 900bp 并写 5 字段快照, 不加 shadow 标记', async () => {
  const db = makeDb({
    regions: [{ region_id: 'R1', city_code: '成都', status: 'active', district_codes: [] }],
    rules: [{ region_id: 'R1', org_id: 'ORG_1', version: 2, status: 'active', platform_fee_rate_bp: 900 }],
    configs: [{ region_id: 'R1', version: 3, status: 'active' }]
  });
  const r = await R.resolveActiveRegionRate({ db, cityCode: '成都', globalRateFen: 1000 });
  assert.strictEqual(r.source, 'region');
  assert.strictEqual(r.rateFen, 900);
  assert.strictEqual(r.shadow, false);
  assert.strictEqual(r.enforcementMode, 'enforce');
  assert.strictEqual(r.ruleVersion, 2);
  assert.strictEqual(r.configVersion, 3);
  const f = R.regionSnapshotFields(r);
  assert.strictEqual(f.region_id, 'R1');
  assert.strictEqual(f.org_id, 'ORG_1');
  assert.strictEqual(f.settlement_rule_version, 2);
  assert.strictEqual(f.config_version, 3);
  assert.strictEqual(f.city_code, '成都');
  assert.strictEqual(Object.prototype.hasOwnProperty.call(f, 'region_enforcement'), false);
});

test('影子模式: 仍写快照字段但费率沿用全局(旧行为不变), 快照带 region_enforcement=shadow', async () => {
  const db = makeDb({
    regions: [{ region_id: 'R1', city_code: '成都', status: 'active', district_codes: [], enforcement: 'shadow' }],
    rules: [{ region_id: 'R1', org_id: 'ORG_1', version: 2, status: 'active', platform_fee_rate_bp: 900 }],
    configs: [{ region_id: 'R1', version: 3, status: 'active' }]
  });
  const r = await R.resolveActiveRegionRate({ db, cityCode: '成都', globalRateFen: 1000 });
  assert.strictEqual(r.source, 'region');
  assert.strictEqual(r.shadow, true);
  assert.strictEqual(r.rateFen, 1000);
  assert.strictEqual(r.regionId, 'R1');
  assert.strictEqual(r.ruleVersion, 2);
  const f = R.regionSnapshotFields(r);
  assert.strictEqual(f.region_id, 'R1');
  assert.strictEqual(f.region_enforcement, 'shadow');
  assert.strictEqual(f.settlement_rule_version, 2);
});

test('影子模式: 规则缺失/城市停用不抛错(fail-open 沿用全局), 未命中区域快照全 null', async () => {
  const dbNoRule = makeDb({
    regions: [{ region_id: 'R1', city_code: '成都', status: 'active', district_codes: [], enforcement: 'shadow' }]
  });
  const r1 = await R.resolveActiveRegionRate({ db: dbNoRule, cityCode: '成都', globalRateFen: 1000 });
  assert.strictEqual(r1.rateFen, 1000);
  assert.strictEqual(r1.source, 'region');
  assert.strictEqual(r1.ruleVersion, null);
  assert.strictEqual(r1.orgId, null);
  const dbDisabled = makeDb({
    regions: [{ region_id: 'R1', city_code: '成都', status: 'suspended', district_codes: [], enforcement: 'shadow' }]
  });
  const r2 = await R.resolveActiveRegionRate({ db: dbDisabled, cityCode: '成都', globalRateFen: 1000 });
  assert.strictEqual(r2.source, 'global');
  assert.deepStrictEqual(R.regionSnapshotFields(r2), { region_id: null, city_code: null, org_id: null, config_version: null, settlement_rule_version: null });
});

test('强制模式回归: 规则缺失仍 fail-closed 抛 REGION_NOT_FOUND(不因开关退化)', async () => {
  const db = makeDb({
    regions: [{ region_id: 'R1', city_code: '成都', status: 'active', district_codes: [] }]
  });
  await assert.rejects(() => R.resolveActiveRegionRate({ db, cityCode: '成都', globalRateFen: 1000 }), (e) => e.code === 'REGION_NOT_FOUND' && e.regionError === true);
});

test('后续环节: shadow 单沿用全局费率; enforce 单按快照版本规则; 存量单全局', async () => {
  const db = makeDb({
    rules: [{ region_id: 'R1', org_id: 'ORG_1', version: 2, platform_fee_rate_bp: 900, status: 'active' }]
  });
  const s = await R.resolveOrderRegionRate({ db, order: { region_id: 'R1', org_id: 'ORG_1', settlement_rule_version: 2, region_enforcement: 'shadow' }, globalRateFen: 1000 });
  assert.deepStrictEqual(s, { rateFen: 1000, source: 'global' });
  const e = await R.resolveOrderRegionRate({ db, order: { region_id: 'R1', org_id: 'ORG_1', settlement_rule_version: 2 }, globalRateFen: 1000 });
  assert.deepStrictEqual(e, { rateFen: 900, source: 'region' });
  const legacy = await R.resolveOrderRegionRate({ db, order: { region_id: null, settlement_rule_version: null }, globalRateFen: 1000 });
  assert.deepStrictEqual(legacy, { rateFen: 1000, source: 'global' });
});
