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
        tasks: { reconcile: true, expire_remind: true, cleanup: true, quota_alert: true },
        regions: { REGION_TEST_A: { enabled: true }, REGION_TEST_B: { enabled: true }, region_default: { enabled: true } },
        remind: { qualification_days: 30 },
        quota: { saturation_pct: 90, export_pending_max_age_min: 30, export_daily_max: 200 },
        cleanup: { export_purge_days: 30, run_log_days: 30, batch: 200 },
        reconcile: { window_days: 1, max_orgs: 50, alert_on_diff: true }
      }
    },
    regionTimerState: {
      heartbeat_at: NOW - 5 * 60000, last_run_at: NOW - 5 * 60000, last_status: 'ok',
      last_summary: {
        regions_processed: 3, alerts: 0, errors: 0,
        retries: { processed: 0, recovered: 0, requeued: 0, dead: 0, dropped: 0 }
      },
      retry_queue: []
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
    fixtures: {
      mockOrg: true, mockQual: true, mockBinding: true,
      org: { _id: 'fx_mock_org_default', org_id: 'ORG_TEST_DEFAULT_MOCK', status: 'active', dpa_signed: true, is_test: true, is_deleted: false },
      qual: { _id: 'q_mock_default', org_id: 'ORG_TEST_DEFAULT_MOCK', status: 'approved', valid_to: NOW + 86400000, is_test: true, is_deleted: false },
      binding: {
        _id: 'fx_mock_binding_default', region_id: 'region_default', org_id: 'ORG_TEST_DEFAULT_MOCK', status: 'active',
        capacity_quota: 100, quota_used: 0, is_test: true, is_deleted: false
      }
    },
    regionZero: { statements: 0, ledger: 0, adjustments: 0, export_tasks: 0 },
    regionDoc: { _id: 'region_default', region_id: 'region_default', status: 'active', is_deleted: false },
    regionRules: [{ _id: 'rule_region_default_v1', rule_id: 'RULE_REGION_DEFAULT', version: 1, status: 'active', effective_from: null, effective_to: null, is_deleted: false }],
    regionReports: [{
      _id: 'rt_rec_4a9fa45ff27f6a5bde4799b8', type: 'region_timer_reconcile',
      payload: {
        region_id: 'region_default', org_id: 'ORG_TEST_DEFAULT_MOCK', period_key: '2027-01-01_1d',
        ledger_vs_statement_ok: true, refund_ok: true,
        checks: [{ key: 'ledger_vs_statement', ok: true }, { key: 'withdraw_info', ok: false, informational: true }]
      }
    }]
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
  missing.regionTimerState.last_run_at = 0;
  assert.strictEqual(judgeReadiness(missing, { now: NOW }).ok, false);
  assert.ok(judgeReadiness(missing, { now: NOW }).fails.some((x) => x.includes('缺少 heartbeat_at')));

  const stale = baseInput();
  stale.regionTimerState.heartbeat_at = NOW - (THRESHOLD_MIN_DEFAULT + 1) * 60000;
  stale.regionTimerState.last_run_at = stale.regionTimerState.heartbeat_at;
  assert.ok(judgeReadiness(stale, { now: NOW }).fails.some((x) => x.includes('心跳超时')));

  const edge = baseInput();
  edge.regionTimerState.heartbeat_at = NOW - THRESHOLD_MIN_DEFAULT * 60000;
  edge.regionTimerState.last_run_at = edge.regionTimerState.heartbeat_at;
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

test('region-timer: B1/B2——region_default 文档缺失/非 active、无生效规则/多条 active/过期均 FAIL', () => {
  const noRegion = baseInput();
  noRegion.regionDoc = null;
  assert.ok(judgeReadiness(noRegion, { now: NOW, expectP0L9: true }).fails.some((x) => x.includes('缺少 region_default 区域文档')));
  const inactive = baseInput();
  inactive.regionDoc.status = 'disabled';
  assert.ok(judgeReadiness(inactive, { now: NOW, expectP0L9: true }).fails.some((x) => x.includes('status=disabled')));

  const noRule = baseInput();
  noRule.regionRules = [];
  assert.ok(judgeReadiness(noRule, { now: NOW, expectP0L9: true }).fails.some((x) => x.includes('无生效中的 active 结算规则')));

  const dupRule = baseInput();
  dupRule.regionRules.push({ rule_id: 'RULE_REGION_DEFAULT', version: 2, status: 'active', effective_from: null, effective_to: null });
  assert.ok(judgeReadiness(dupRule, { now: NOW, expectP0L9: true }).fails.some((x) => x.includes('多条 active 结算规则')));

  const expired = baseInput();
  expired.regionRules[0].effective_to = NOW - 1;
  assert.ok(judgeReadiness(expired, { now: NOW, expectP0L9: true }).fails.some((x) => x.includes('无生效中的 active 结算规则')));
});

test('region-timer: B7——四任务未全开或阈值被改写 FAIL', () => {
  const offTask = baseInput();
  offTask.regionTimer.config.tasks.cleanup = false;
  const r1 = judgeReadiness(offTask, { now: NOW, expectP0L9: true });
  assert.ok(r1.fails.some((x) => x.includes('tasks(四任务应全开)')));

  const badTh = baseInput();
  badTh.regionTimer.config.quota.saturation_pct = 80;
  badTh.regionTimer.config.retry = { max_attempts: 3 };
  const r2 = judgeReadiness(badTh, { now: NOW, expectP0L9: true });
  assert.ok(r2.fails.some((x) => x.includes('quota.saturation_pct=80')));
});

test('region-timer: D3/D4——报告缺失/同周期重复/对账不健康 FAIL', () => {
  const noRep = baseInput();
  noRep.regionReports = [];
  assert.ok(judgeReadiness(noRep, { now: NOW, expectP0L9: true }).fails.some((x) => x.includes('缺少 region_default 对账报告')));

  const dup = baseInput();
  dup.regionReports.push(JSON.parse(JSON.stringify(dup.regionReports[0])));
  dup.regionReports[1]._id = 'rt_rec_dup';
  assert.ok(judgeReadiness(dup, { now: NOW, expectP0L9: true }).fails.some((x) => x.includes('重复对账报告')));

  const bad = baseInput();
  bad.regionReports[0].payload.ledger_vs_statement_ok = false;
  bad.regionReports[0].payload.refund_ok = false;
  const r = judgeReadiness(bad, { now: NOW, expectP0L9: true });
  assert.ok(r.fails.some((x) => x.includes('ledger_vs_statement_ok=false')));
  assert.ok(r.fails.some((x) => x.includes('refund_ok=false')));
});

test('region-timer: B3 夹具语义——合作方 active+DPA、资质 approved 且有效、org_id 一致', () => {
  const badOrg = baseInput();
  badOrg.fixtures.org.status = 'suspended';
  badOrg.fixtures.org.dpa_signed = false;
  const r1 = judgeReadiness(badOrg, { now: NOW, expectP0L9: true });
  assert.ok(r1.fails.some((x) => x.includes('mock 合作方夹具 status=suspended')));
  assert.ok(r1.fails.some((x) => x.includes('dpa_signed 非 true')));

  const badQual = baseInput();
  badQual.fixtures.qual.status = 'pending';
  badQual.fixtures.qual.valid_to = NOW - 1;
  badQual.fixtures.qual.org_id = 'o_other';
  const r2 = judgeReadiness(badQual, { now: NOW, expectP0L9: true });
  assert.ok(r2.fails.some((x) => x.includes('mock 资质夹具 status=pending')));
  assert.ok(r2.fails.some((x) => x.includes('已过有效期')));
  assert.ok(r2.fails.some((x) => x.includes('org_id 与 mock 合作方不一致')));
});

test('region-timer: B4 绑定夹具语义——active/region_default/capacity>0/未越界/饱和度<90%', () => {
  const inactive = baseInput();
  inactive.fixtures.binding.status = 'paused';
  inactive.fixtures.binding.region_id = 'region_other';
  const r1 = judgeReadiness(inactive, { now: NOW, expectP0L9: true });
  assert.ok(r1.fails.some((x) => x.includes('mock 绑定夹具 status=paused')));
  assert.ok(r1.fails.some((x) => x.includes('region_id=region_other')));

  const zeroCap = baseInput();
  zeroCap.fixtures.binding.capacity_quota = 0;
  assert.ok(judgeReadiness(zeroCap, { now: NOW, expectP0L9: true }).fails.some((x) => x.includes('capacity_quota 须 >0')));

  const over = baseInput();
  over.fixtures.binding.quota_used = 101;
  assert.ok(judgeReadiness(over, { now: NOW, expectP0L9: true }).fails.some((x) => x.includes('quota_used 越界')));

  const nearFull = baseInput();
  nearFull.fixtures.binding.quota_used = 90;
  const r4 = judgeReadiness(nearFull, { now: NOW, expectP0L9: true });
  assert.ok(r4.fails.some((x) => x.includes('饱和度 90.0% ≥ 90%')));
});

test('region-timer: 重试死信/丢弃 FAIL、requeued 仅 WARN、last_run_at 漂移 FAIL', () => {
  const inp = baseInput();
  inp.regionTimerState.last_run_at = inp.regionTimerState.heartbeat_at - 1;
  inp.regionTimerState.last_summary.retries = { processed: 2, recovered: 1, requeued: 1, dead: 1, dropped: 1 };
  const r = judgeReadiness(inp, { now: NOW });
  assert.strictEqual(r.ok, false);
  assert.ok(r.fails.some((x) => x.includes('与 heartbeat_at') && x.includes('不一致')));
  assert.ok(r.fails.some((x) => x.includes('重试死信 dead=1')));
  assert.ok(r.fails.some((x) => x.includes('重试丢弃 dropped=1')));
  assert.ok(r.warnings.some((x) => x.includes('重试 requeued=1')));
});

test('region-timer: 对账报告 org_id 与 mock 绑定不一致/非提示子检查失败 FAIL，informational 失败不拦', () => {
  const inp = baseInput();
  inp.regionReports[0].payload.org_id = 'o_other_org';
  inp.regionReports[0].payload.checks = [
    { key: 'ledger_vs_statement', ok: false },
    { key: 'withdraw_info', ok: false, informational: true }
  ];
  const r = judgeReadiness(inp, { now: NOW, expectP0L9: true });
  assert.strictEqual(r.ok, false);
  assert.ok(r.fails.some((x) => x.includes('org_id=o_other_org') && x.includes('mock 绑定')));
  assert.ok(r.fails.some((x) => x.includes('子检查失败') && x.includes('ledger_vs_statement')));
  assert.ok(!r.fails.some((x) => x.includes('withdraw_info')), 'informational 子检查失败不应 FAIL');
});

test('region-timer: D3/C5 业务集合零写入——statement/ledger/adjustment/export_task 任一非零 FAIL', () => {
  const inp = baseInput();
  inp.regionZero.ledger = 1;
  inp.regionZero.export_tasks = 1;
  const r = judgeReadiness(inp, { now: NOW, expectP0L9: true });
  assert.strictEqual(r.ok, false);
  assert.ok(r.fails.some((x) => x.includes('region_default 业务集合非零') && x.includes('ledger=1') && x.includes('export_tasks=1')));
  assert.deepStrictEqual(r.info.region_business_counts, { statements: 0, ledger: 1, adjustments: 0, export_tasks: 1 });
});

test('unwrap: 解包云端 Extended JSON 数值类型', () => {
  const raw = { version: { $numberInt: '11' }, heartbeat_at: { $numberLong: '1798888505828' }, nested: [{ a: { $numberDouble: '1.5' } }], ok: true };
  assert.deepStrictEqual(unwrap(raw), { version: 11, heartbeat_at: 1798888505828, nested: [{ a: 1.5 }], ok: true });
});
