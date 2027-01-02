// region-timer 健康与 P0-L9 就绪自检判据单测（纯函数，不触网）
const { test } = require('node:test');
const assert = require('node:assert');
const { judgeHeartbeat, judgeReadiness, unwrap, THRESHOLD_MIN_DEFAULT } = require('./check-region-timer');

const NOW = 1798888505828;

function baseInput() {
  return {
    regionTimer: {
      version: 11,
      config: {
        enabled: true, dry_run: false,
        regions: { REGION_TEST_A: { enabled: true }, REGION_TEST_B: { enabled: true }, region_default: { enabled: true } }
      }
    },
    regionTimerState: {
      heartbeat_at: NOW - 5 * 60000, last_status: 'ok',
      last_summary: { regions_processed: 3, alerts: 0, errors: 0 }, retry_queue: []
    },
    policyRows: [{
      _id: 'dp_GLOBAL_DEFAULT_v1', org_id: '', role_scope: '', status: 'active', is_deleted: false,
      order_detail_level: 'summary', user_info_level: 'masked_only', complaint_visibility: 'own_region_masked',
      export_allowed: false, export_fields: [], export_approval_chain: ['P_OPS', 'P_FINANCE'], retention_days: 7
    }],
    slaDoc: {
      version: 1,
      config: { first_response_h: 2, accept_h: 24, escalate_h: 48, close_h: 72, overdue_remind: true, penalty_score: 5 }
    },
    fixtures: { mockOrg: true, mockQual: true, mockBinding: true }
  };
}

test('region-timer: 基线开发模拟配置 + --expect-p0l9 → OK', () => {
  const r = judgeReadiness(baseInput(), { now: NOW, expectP0L9: true });
  assert.strictEqual(r.ok, true, JSON.stringify(r.fails));
  assert.strictEqual(r.info.region_timer_version, 11);
  assert.deepStrictEqual(r.info.enabled_regions, ['REGION_TEST_A', 'REGION_TEST_B', 'region_default']);
  assert.strictEqual(r.info.dry_run, false);
  assert.strictEqual(r.info.data_policy_explicit_global, true);
  assert.strictEqual(r.info.ticket_sla_version, 1);
  assert.strictEqual(r.info.last_summary.regions_processed, 3);
});

test('region-timer: 心跳缺失/超时 FAIL，阈值边界含等号', () => {
  const missing = baseInput();
  missing.regionTimerState.heartbeat_at = 0;
  assert.strictEqual(judgeReadiness(missing, { now: NOW }).ok, false);
  assert.ok(judgeReadiness(missing, { now: NOW }).fails.some((x) => x.includes('缺少 heartbeat_at')));

  const stale = baseInput();
  stale.regionTimerState.heartbeat_at = NOW - (THRESHOLD_MIN_DEFAULT + 1) * 60000;
  assert.ok(judgeReadiness(stale, { now: NOW }).fails.some((x) => x.includes('心跳超时')));

  const edge = baseInput();
  edge.regionTimerState.heartbeat_at = NOW - THRESHOLD_MIN_DEFAULT * 60000;
  assert.strictEqual(judgeReadiness(edge, { now: NOW }).ok, true);
  assert.strictEqual(judgeHeartbeat(0, NOW).reason, 'missing');
});

test('region-timer: last_status/errors/retry_queue/processed 不足均 FAIL；alerts 仅 WARN', () => {
  const bad = baseInput();
  bad.regionTimerState.last_status = 'error';
  bad.regionTimerState.last_summary = { regions_processed: 2, alerts: 1, errors: 1 };
  bad.regionTimerState.retry_queue = [{ region_id: 'region_default' }];
  const r = judgeReadiness(bad, { now: NOW });
  assert.strictEqual(r.ok, false);
  assert.ok(r.fails.some((x) => x.includes('last_status=error')));
  assert.ok(r.fails.some((x) => x.includes('last_summary.errors=1')));
  assert.ok(r.fails.some((x) => x.includes('retry_queue 非空(1)')));
  assert.ok(r.fails.some((x) => x.includes('regions_processed=2 < 已启用区域数 3')));
  assert.ok(r.warnings.some((x) => x.includes('last_summary.alerts=1')));
});

test('region-timer: 配置缺失/未启用/无区域 FAIL', () => {
  const missing = baseInput();
  missing.regionTimer = null;
  assert.ok(judgeReadiness(missing, { now: NOW }).fails.some((x) => x.includes('缺少 admin_config.region_timer')));
  const off = baseInput();
  off.regionTimer.config.enabled = false;
  assert.ok(judgeReadiness(off, { now: NOW }).fails.some((x) => x.includes('config.enabled 非 true')));
  const noRegion = baseInput();
  noRegion.regionTimer.config.regions = { REGION_TEST_A: { enabled: false } };
  assert.ok(judgeReadiness(noRegion, { now: NOW }).fails.some((x) => x.includes('无已启用区域')));
});

test('region-timer: 显式全局策略 export_allowed=true 始终 FAIL（安全红线）', () => {
  const inp = baseInput();
  inp.policyRows[0].export_allowed = true;
  const r = judgeReadiness(inp, { now: NOW });
  assert.strictEqual(r.ok, false);
  assert.ok(r.fails.some((x) => x.includes('export_allowed 非 false')));
});

test('region-timer: 显式策略缺失——默认模式允许回退，--expect-p0l9 FAIL；字段不一致同理', () => {
  const noPolicy = baseInput();
  noPolicy.policyRows = [];
  assert.strictEqual(judgeReadiness(noPolicy, { now: NOW }).ok, true, '默认模式允许默认回退');
  const p0 = judgeReadiness(noPolicy, { now: NOW, expectP0L9: true });
  assert.ok(p0.fails.some((x) => x.includes('缺少显式全局安全默认数据策略文档')));

  const mismatch = baseInput();
  mismatch.policyRows[0].order_detail_level = 'full';
  const mDefault = judgeReadiness(mismatch, { now: NOW });
  assert.strictEqual(mDefault.ok, true);
  assert.ok(mDefault.warnings.some((x) => x.includes('order_detail_level')));
  const mP0 = judgeReadiness(mismatch, { now: NOW, expectP0L9: true });
  assert.ok(mP0.fails.some((x) => x.includes('order_detail_level')));
});

test('region-timer: 显式 SLA 缺失/字段不一致/版本非法——--expect-p0l9 FAIL', () => {
  const noSla = baseInput();
  noSla.slaDoc = null;
  assert.strictEqual(judgeReadiness(noSla, { now: NOW }).ok, true);
  assert.ok(judgeReadiness(noSla, { now: NOW, expectP0L9: true }).fails.some((x) => x.includes('缺少显式 admin_config.ticket_sla')));

  const badSla = baseInput();
  badSla.slaDoc.config.first_response_h = 99;
  assert.ok(judgeReadiness(badSla, { now: NOW, expectP0L9: true }).fails.some((x) => x.includes('first_response_h')));

  const badVer = baseInput();
  badVer.slaDoc.version = 0;
  assert.ok(judgeReadiness(badVer, { now: NOW, expectP0L9: true }).fails.some((x) => x.includes('ticket_sla 版本号非法')));
});

test('region-timer: 清理后常规态（仅 A+B/dry_run=false）默认模式 PASS，--expect-p0l9 报 region_default 未启用', () => {
  const clean = baseInput();
  clean.regionTimer.config.regions = { REGION_TEST_A: { enabled: true }, REGION_TEST_B: { enabled: true } };
  clean.regionTimerState.last_summary.regions_processed = 2;
  clean.policyRows = [];
  clean.slaDoc = null;
  clean.fixtures = {};
  assert.strictEqual(judgeReadiness(clean, { now: NOW }).ok, true);
  const p0 = judgeReadiness(clean, { now: NOW, expectP0L9: true });
  assert.strictEqual(p0.ok, false);
  assert.ok(p0.fails.some((x) => x.includes('region_default 未启用')));
  assert.ok(p0.fails.some((x) => x.includes('fx_mock_org_default')));
  assert.ok(p0.fails.some((x) => x.includes('fx_mock_binding_default')));
});

test('region-timer: --expect-p0l9 捕获 dry_run=true 与夹具缺失', () => {
  const dry = baseInput();
  dry.regionTimer.config.dry_run = true;
  dry.fixtures = { mockOrg: true, mockQual: false, mockBinding: false };
  const r = judgeReadiness(dry, { now: NOW, expectP0L9: true });
  assert.ok(r.fails.some((x) => x.includes('dry_run=true')));
  assert.ok(r.fails.some((x) => x.includes('q_mock_default')));
  assert.ok(r.fails.some((x) => x.includes('fx_mock_binding_default')));
});

test('unwrap: 解包云端 Extended JSON 数值类型', () => {
  const raw = { version: { $numberInt: '11' }, heartbeat_at: { $numberLong: '1798888505828' }, nested: [{ a: { $numberDouble: '1.5' } }], ok: true };
  assert.deepStrictEqual(unwrap(raw), { version: 11, heartbeat_at: 1798888505828, nested: [{ a: 1.5 }], ok: true });
});
