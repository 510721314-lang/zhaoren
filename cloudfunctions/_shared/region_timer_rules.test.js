// region_timer_rules 纯规则单测(TP-8 · region-timer: 灰度/配置/北京日界/到期判定/幂等ID/重试队列)
const test = require('node:test');
const assert = require('node:assert');
const R = require('./region_timer_rules');

const DAY = 86400000;
const HOUR = 3600000;
const MIN = 60000;
// 2027-01-02T01:30:00Z = 北京 2027-01-02 09:30
const NOW = Date.UTC(2027, 0, 2, 1, 30, 0);

test('defaultConfig/normalizeConfig: 缺省白名单空(灰度 fail-closed)+任务全开+未知键丢弃', () => {
  const c = R.defaultConfig();
  assert.strictEqual(c.enabled, true);
  assert.strictEqual(c.dry_run, false);
  assert.deepStrictEqual(c.tasks, { reconcile: true, expire_remind: true, cleanup: true, quota_alert: true });
  assert.deepStrictEqual(c.regions, {});
  assert.strictEqual(c.remind.qualification_days, 30);
  assert.strictEqual(c.quota.saturation_pct, 90);
  assert.strictEqual(c.cleanup.export_purge_days, 30);
  assert.strictEqual(c.reconcile.window_days, 1);
  assert.strictEqual(c.retry.max_attempts, 3);
  assert.deepStrictEqual(R.grayRegionsOf(c), []);
  const n = R.normalizeConfig({
    enabled: 'yes', tasks: { reconcile: false, bogus: true }, regions: { 'REG-A': { enabled: true, tasks: { cleanup: false, x: 1 } }, 'bad key!': { enabled: true } },
    remind: { qualification_days: 10, bogus: 5 }, quota: { saturation_pct: 95 }, unknown: 1
  });
  assert.strictEqual(n.enabled, true); // 非布尔忽略回落默认
  assert.strictEqual(n.tasks.reconcile, false);
  assert.strictEqual(n.tasks.bogus, undefined);
  assert.deepStrictEqual(n.regions['REG-A'], { enabled: true, tasks: { cleanup: false } });
  assert.strictEqual(n.regions['bad key!'], undefined);
  assert.strictEqual(n.remind.qualification_days, 10);
  assert.strictEqual(n.remind.bogus, undefined);
  assert.strictEqual(n.quota.saturation_pct, 95);
  assert.strictEqual(n.unknown, undefined);
  assert.strictEqual(R.normalizeConfig(null).enabled, true);
});

test('validateConfig: 合法配置通过, 非法字段/越界/未知任务拒绝 RT_CONFIG_BAD_FIELD', () => {
  const ok = R.validateConfig(R.defaultConfig());
  assert.strictEqual(ok.ok, true);
  assert.ok(ok.fields && ok.fields.regions);
  const bad1 = R.validateConfig(Object.assign(R.defaultConfig(), { enabled: '1' }));
  assert.strictEqual(bad1.code, 'RT_CONFIG_BAD_FIELD');
  const bad2 = R.validateConfig(Object.assign(R.defaultConfig(), { quota: { saturation_pct: 200, export_pending_max_age_min: 30, export_daily_max: 200 } }));
  assert.strictEqual(bad2.code, 'RT_CONFIG_BAD_FIELD');
  assert.ok(bad2.msg.indexOf('saturation_pct') >= 0);
  const bad3 = R.validateConfig(Object.assign(R.defaultConfig(), { tasks: { reconcile: true, expire_remind: true, cleanup: true, quota_alert: true, ghost: true } }));
  assert.strictEqual(bad3.code, 'RT_CONFIG_BAD_FIELD');
  const bad4 = R.validateConfig(Object.assign(R.defaultConfig(), { regions: { 'REG A': { enabled: true } } }));
  assert.strictEqual(bad4.code, 'RT_CONFIG_BAD_FIELD');
  const bad5 = R.validateConfig(Object.assign(R.defaultConfig(), { regions: { REG_A: { enabled: true, tasks: { ghost: true } } } }));
  assert.strictEqual(bad5.code, 'RT_CONFIG_BAD_FIELD');
  const bad6 = R.validateConfig(Object.assign(R.defaultConfig(), { retry: { max_attempts: 9, delay_ms: 600000 } }));
  assert.strictEqual(bad6.code, 'RT_CONFIG_BAD_FIELD');
});

test('mergeConfigPatch: 区域灰度加减/任务子集合并/null 移除/未知字段拒绝', () => {
  const cur = R.defaultConfig();
  const p1 = R.mergeConfigPatch(cur, { regions: { REGION_TEST_A: { enabled: true }, REGION_TEST_B: { enabled: false } } });
  assert.strictEqual(p1.ok, true);
  assert.strictEqual(p1.fields.regions.REGION_TEST_A.enabled, true);
  assert.strictEqual(p1.fields.regions.REGION_TEST_B.enabled, false);
  const p2 = R.mergeConfigPatch(p1.fields, { regions: { REGION_TEST_A: { tasks: { reconcile: false } } }, quota: { saturation_pct: 80 }, enabled: false });
  assert.strictEqual(p2.ok, true);
  assert.strictEqual(p2.fields.regions.REGION_TEST_A.enabled, true); // 未传 enabled 保留
  assert.strictEqual(p2.fields.regions.REGION_TEST_A.tasks.reconcile, false);
  assert.strictEqual(p2.fields.quota.saturation_pct, 80);
  assert.strictEqual(p2.fields.enabled, false);
  const p3 = R.mergeConfigPatch(p2.fields, { regions: { REGION_TEST_A: null } });
  assert.strictEqual(p3.ok, true);
  assert.strictEqual(p3.fields.regions.REGION_TEST_A, undefined);
  assert.ok(p3.fields.regions.REGION_TEST_B);
  const p4 = R.mergeConfigPatch(cur, { regions: { REGION_TEST_A: { tasks: { ghost: true } } } });
  assert.strictEqual(p4.code, 'RT_CONFIG_BAD_FIELD');
  const p5 = R.mergeConfigPatch(cur, { nope: 1 });
  assert.strictEqual(p5.code, 'RT_CONFIG_BAD_FIELD');
  const p6 = R.mergeConfigPatch(cur, { regions: { REGION_TEST_A: { tasks: { reconcile: null } } } });
  assert.strictEqual(p6.ok, true);
  assert.deepStrictEqual(p6.fields.regions.REGION_TEST_A.tasks, {});
});

test('grayRegionsOf/activeTasksOf: 总开关/区域灰度/全局任务/区域任务 四重与门', () => {
  const base = R.defaultConfig();
  base.regions = { REG_A: { enabled: true, tasks: {} }, REG_B: { enabled: false, tasks: {} }, REG_C: { enabled: true, tasks: { cleanup: false } } };
  assert.deepStrictEqual(R.grayRegionsOf(base), ['REG_A', 'REG_C']);
  assert.deepStrictEqual(R.activeTasksOf(base, 'REG_A'), ['reconcile', 'expire_remind', 'cleanup', 'quota_alert']);
  assert.deepStrictEqual(R.activeTasksOf(base, 'REG_C'), ['reconcile', 'expire_remind', 'quota_alert']);
  assert.deepStrictEqual(R.activeTasksOf(base, 'REG_B'), []);
  assert.deepStrictEqual(R.activeTasksOf(base, 'REG_UNKNOWN'), []);
  base.tasks.quota_alert = false;
  assert.deepStrictEqual(R.activeTasksOf(base, 'REG_A'), ['reconcile', 'expire_remind', 'cleanup']);
  base.enabled = false;
  assert.deepStrictEqual(R.grayRegionsOf(base), []);
  assert.deepStrictEqual(R.activeTasksOf(base, 'REG_A'), []);
});

test('北京日界/日期串: UTC 跨日边界按 +8 正确归属', () => {
  // 2027-01-02T01:30Z -> 北京 2027-01-02 09:30, 日界 = 2027-01-01T16:00Z
  assert.strictEqual(R.beijingDayStart(NOW), Date.UTC(2027, 0, 1, 16, 0, 0));
  assert.strictEqual(R.beijingDateString(NOW), '2027-01-02');
  assert.strictEqual(R.beijingDateString(R.beijingDayStart(NOW) + 1), '2027-01-02');
  // 2027-01-02T17:00Z -> 北京 2027-01-03 01:00, 日界 = 2027-01-02T16:00Z
  const late = Date.UTC(2027, 0, 2, 17, 0, 0);
  assert.strictEqual(R.beijingDayStart(late), Date.UTC(2027, 0, 2, 16, 0, 0));
  assert.strictEqual(R.beijingDateString(late), '2027-01-03');
  // 日界前 1ms 属前一日
  assert.strictEqual(R.beijingDateString(R.beijingDayStart(late) - 1), '2027-01-02');
});

test('computeReconcilePeriod: 默认昨日窗口/多日窗口/非法值回落 1 天', () => {
  const p = R.computeReconcilePeriod(NOW, 1);
  const todayStart = Date.UTC(2027, 0, 1, 16, 0, 0);
  assert.strictEqual(p.period_end, todayStart);
  assert.strictEqual(p.period_start, todayStart - DAY);
  assert.strictEqual(p.window_days, 1);
  assert.strictEqual(p.period_key, '2027-01-01_1d');
  const p3 = R.computeReconcilePeriod(NOW, 3);
  assert.strictEqual(p3.period_start, todayStart - 3 * DAY);
  assert.strictEqual(p3.window_days, 3);
  assert.strictEqual(p3.period_key, '2026-12-30_3d');
  assert.strictEqual(R.computeReconcilePeriod(NOW, 0).window_days, 1);
  assert.strictEqual(R.computeReconcilePeriod(NOW, 99).window_days, 1);
  assert.strictEqual(R.computeReconcilePeriod(NOW, 'x').window_days, 1);
});

test('确定性幂等 ID: 同输入稳定/不同输入区分/长度合法', () => {
  const a = R.reconcileEventId('REG_A', 'ORG_1', '2027-01-01_1d');
  const b = R.reconcileEventId('REG_A', 'ORG_1', '2027-01-01_1d');
  const c = R.reconcileEventId('REG_A', 'ORG_2', '2027-01-01_1d');
  assert.strictEqual(a, b);
  assert.notStrictEqual(a, c);
  assert.ok(/^rt_rec_[0-9a-f]{24}$/.test(a));
  const adj = R.adjustmentId('REG_A', 'ORG_1', '2027-01-01_1d', 'order_paid:o1');
  assert.ok(/^adj_rt_[0-9a-f]{24}$/.test(adj));
  assert.strictEqual(adj, R.adjustmentId('REG_A', 'ORG_1', '2027-01-01_1d', 'order_paid:o1'));
  const e1 = R.alertEventId('quota_alert', ['REG_A', 'ORG_1', '2027-01-02']);
  const e2 = R.alertEventId('quota_alert', ['REG_A', 'ORG_1', '2027-01-03']);
  assert.ok(/^rt_quota_alert_[0-9a-f]{24}$/.test(e1));
  assert.notStrictEqual(e1, e2);
  assert.ok(e1.length <= 96);
});

test('对账时间取值/窗口过滤: occTimeOfOrder/occTimeOfLedger/filterRowsInPeriod', () => {
  assert.strictEqual(R.occTimeOfOrder({ fund: { settled_at: 500 }, updated_at: 10 }), 500);
  assert.strictEqual(R.occTimeOfOrder({ service_completed_at: 300, updated_at: 10 }), 300);
  assert.strictEqual(R.occTimeOfOrder({ updated_at: 10, created_at: 1 }), 10);
  assert.strictEqual(R.occTimeOfLedger({ occurred_at: 0, created_at: 9 }), 0); // occurred_at 显式为 0 优先
  assert.strictEqual(R.occTimeOfLedger({ created_at: 9 }), 9);
  const rows = [{ occurred_at: 100 }, { occurred_at: 200 }, { occurred_at: 300 }];
  assert.deepStrictEqual(R.filterRowsInPeriod(rows, R.occTimeOfLedger, 100, 300).map((x) => x.occurred_at), [100, 200]);
  assert.strictEqual(R.inPeriod(100, 100, 300), true);
  assert.strictEqual(R.inPeriod(300, 100, 300), false);
});

test('qualificationExpiryState: ok/expiring/expired/无效有效期', () => {
  const q = (valid_to) => ({ valid_to });
  assert.strictEqual(R.qualificationExpiryState(q(NOW + 60 * DAY), NOW, 30).state, 'ok');
  const exp = R.qualificationExpiryState(q(NOW + 5 * DAY), NOW, 30);
  assert.strictEqual(exp.state, 'expiring');
  assert.strictEqual(exp.days_left, 5);
  assert.strictEqual(R.qualificationExpiryState(q(NOW + 30 * DAY), NOW, 30).state, 'expiring');
  const over = R.qualificationExpiryState(q(NOW - 2 * HOUR), NOW, 30);
  assert.strictEqual(over.state, 'expired');
  assert.strictEqual(over.days_left, -1);
  assert.strictEqual(R.qualificationExpiryState(q(NOW - 3 * DAY), NOW, 30).days_left, -3);
  assert.strictEqual(R.qualificationExpiryState(q(null), NOW, 30).state, 'ok');
  assert.strictEqual(R.qualificationExpiryState(q(0), NOW, 30).state, 'ok');
});

test('ticketSlaOverdue: 未超时/首响+受理+结单超时/已响应跳过/已结单跳过', () => {
  const t = (sla, ts) => ({ ticket_status: ts || 'assigned', sla });
  assert.strictEqual(R.ticketSlaOverdue(t({ first_response_due_at: NOW + HOUR, accept_due_at: NOW + HOUR, close_due_at: NOW + 10 * HOUR }), NOW).overdue, false);
  const r1 = R.ticketSlaOverdue(t({ first_response_due_at: NOW - 1000, first_response_at: null, accept_due_at: NOW + HOUR, close_due_at: NOW + 10 * HOUR }), NOW);
  assert.strictEqual(r1.overdue, true);
  assert.deepStrictEqual(r1.stages, ['first_response']);
  assert.strictEqual(r1.overdue_ms, 1000);
  const r2 = R.ticketSlaOverdue(t({ first_response_due_at: NOW - 1000, first_response_at: NOW - 500, accept_due_at: NOW - 2000, accepted_at: NOW - 100, close_due_at: NOW - 3000 }), NOW);
  assert.deepStrictEqual(r2.stages, ['close']);
  const r3 = R.ticketSlaOverdue(t({ first_response_due_at: NOW - 5000, first_response_at: NOW - 6000, accept_due_at: NOW - 4000, accepted_at: NOW - 4500, close_due_at: NOW - 1000 }), NOW);
  assert.deepStrictEqual(r3.stages, ['close']);
  const r4 = R.ticketSlaOverdue(t({ first_response_due_at: NOW - 1000, accept_due_at: NOW - 500, close_due_at: NOW - 100 }), NOW);
  assert.deepStrictEqual(r4.stages, ['first_response', 'accept', 'close']);
  assert.strictEqual(R.ticketSlaOverdue(t({ first_response_due_at: NOW - 5000 }, 'resolved'), NOW).overdue, false);
  assert.strictEqual(R.ticketSlaOverdue(t({ first_response_due_at: NOW - 5000, resolved_at: NOW - 100 }, 'assigned'), NOW).overdue, false);
  assert.strictEqual(R.ticketSlaOverdue({}, NOW).overdue, false);
});

test('terminationFreezeDue: 仅 in_progress 且冻结期届满才提醒', () => {
  assert.strictEqual(R.terminationFreezeDue({ status: 'suspended', termination: { status: 'in_progress', freeze_until: NOW - 1 } }, NOW).due, true);
  assert.strictEqual(R.terminationFreezeDue({ termination: { status: 'completed', freeze_until: NOW - 1 } }, NOW).due, false);
  assert.strictEqual(R.terminationFreezeDue({ termination: { status: 'in_progress', freeze_until: NOW + 1 } }, NOW).due, false);
  assert.strictEqual(R.terminationFreezeDue({ termination: { status: 'in_progress', freeze_until: null } }, NOW).due, false);
  assert.strictEqual(R.terminationFreezeDue({}, NOW).due, false);
  const r = R.terminationFreezeDue({ termination: { status: 'in_progress', freeze_until: NOW } }, NOW);
  assert.strictEqual(r.due, true);
  assert.strictEqual(r.freeze_until, NOW);
});

test('exportTaskExpired/exportTaskPurgeable/eventPurgeable 清理判定', () => {
  assert.strictEqual(R.exportTaskExpired({ status: 'success', expires_at: NOW - 1 }, NOW), true);
  assert.strictEqual(R.exportTaskExpired({ status: 'success', expires_at: NOW + 1 }, NOW), false);
  assert.strictEqual(R.exportTaskExpired({ status: 'running', expires_at: NOW - 1 }, NOW), false);
  assert.strictEqual(R.exportTaskExpired({ status: 'success', expires_at: null }, NOW), false);
  assert.strictEqual(R.exportTaskPurgeable({ status: 'cancelled', updated_at: NOW - 40 * DAY }, NOW, 30), true);
  assert.strictEqual(R.exportTaskPurgeable({ status: 'failed', updated_at: NOW - 40 * DAY }, NOW, 30), true);
  assert.strictEqual(R.exportTaskPurgeable({ status: 'expired', updated_at: NOW - 40 * DAY }, NOW, 30), true);
  assert.strictEqual(R.exportTaskPurgeable({ status: 'expired', updated_at: NOW - 40 * DAY, purged_at: NOW - DAY }, NOW, 30), false);
  assert.strictEqual(R.exportTaskPurgeable({ status: 'expired', updated_at: NOW - 2 * DAY }, NOW, 30), false);
  assert.strictEqual(R.exportTaskPurgeable({ status: 'success', updated_at: NOW - 40 * DAY }, NOW, 30), false);
  assert.strictEqual(R.eventPurgeable({ type: 'region_timer_reconcile', created_at: NOW - 40 * DAY }, NOW, 30), true);
  assert.strictEqual(R.eventPurgeable({ type: 'region_timer_reconcile', created_at: NOW - 2 * DAY }, NOW, 30), false);
  assert.strictEqual(R.eventPurgeable({ type: 'other_event', created_at: NOW - 40 * DAY }, NOW, 30), false);
  assert.strictEqual(R.eventPurgeable({ type: 'region_timer_unknown', created_at: NOW - 40 * DAY }, NOW, 30), false);
});

test('配额判定: bindingSaturationBp/quotaBreached/exportTaskStuck', () => {
  assert.strictEqual(R.bindingSaturationBp({ capacity_quota: 100, quota_used: 95 }), 9500);
  assert.strictEqual(R.bindingSaturationBp({ capacity_quota: 0, quota_used: 5 }), 10000);
  assert.strictEqual(R.bindingSaturationBp({ capacity_quota: 0, quota_used: 0 }), 0);
  assert.strictEqual(R.bindingSaturationBp({ capacity_quota: 100, quota_used: 200 }), 10000);
  assert.strictEqual(R.quotaBreached({ capacity_quota: 100, quota_used: 90 }, 90), true);
  assert.strictEqual(R.quotaBreached({ capacity_quota: 100, quota_used: 89 }, 90), false);
  assert.strictEqual(R.quotaBreached({ capacity_quota: 100, quota_used: 95 }, 96), false);
  assert.strictEqual(R.exportTaskStuck({ status: 'pending', created_at: NOW - 31 * MIN }, NOW, 30), true);
  assert.strictEqual(R.exportTaskStuck({ status: 'running', updated_at: NOW - 31 * MIN }, NOW, 30), true);
  assert.strictEqual(R.exportTaskStuck({ status: 'pending', created_at: NOW - 10 * MIN }, NOW, 30), false);
  assert.strictEqual(R.exportTaskStuck({ status: 'success', created_at: NOW - 100 * MIN }, NOW, 30), false);
});

test('重试队列: 指数退避/达上限 dead 出队/dueRetries 到点筛选', () => {
  const rc = { max_attempts: 3, delay_ms: 600000 };
  const r1 = R.makeRetryEntry({ task: 'reconcile', region_id: 'REG_A', attempts: 0, created_at: NOW }, new Error('boom'), NOW, rc);
  assert.strictEqual(r1.dead, false);
  assert.strictEqual(r1.entry.attempts, 1);
  assert.strictEqual(r1.entry.next_at, NOW + 600000);
  assert.strictEqual(r1.entry.last_error, 'boom');
  assert.ok(/^rtq_[0-9a-f]{20}$/.test(r1.entry.id));
  const r2 = R.makeRetryEntry(r1.entry, new Error('boom2'), r1.entry.next_at, rc);
  assert.strictEqual(r2.dead, false);
  assert.strictEqual(r2.entry.attempts, 2);
  assert.strictEqual(r2.entry.next_at, r1.entry.next_at + 1200000); // 第二次退避 2 倍
  const r3 = R.makeRetryEntry(r2.entry, new Error('boom3'), r2.entry.next_at, rc);
  assert.strictEqual(r3.dead, true);
  assert.strictEqual(r3.entry, null);
  assert.strictEqual(r3.dead_entry.attempts, 3);
  assert.strictEqual(r3.dead_entry.id, r1.entry.id);
  const d1 = R.makeRetryEntry({ task: 'cleanup', region_id: 'REG_A', attempts: 0 }, 'x', NOW, { max_attempts: 1, delay_ms: 600000 });
  assert.strictEqual(d1.dead, true);
  assert.strictEqual(d1.dead_entry.attempts, 1);
  const q = [r2.entry, Object.assign({}, r1.entry, { next_at: NOW + 99999999 }), { id: 'x', next_at: NOW - 1 }];
  const due = R.dueRetries(q, r2.entry.next_at);
  assert.strictEqual(due.length, 2);
  assert.ok(due.some((e) => e.id === r2.entry.id));
});

test('常量完备: TASKS/TASK_LABELS/EVENT_TYPES 覆盖全部任务与告警类型', () => {
  assert.deepStrictEqual(R.TASKS, ['reconcile', 'expire_remind', 'cleanup', 'quota_alert']);
  for (const t of R.TASKS) assert.ok(R.TASK_LABELS[t]);
  for (const t of ['reconcile', 'reconcile_diff', 'qualification_expiring', 'qualification_expired', 'ticket_sla_overdue', 'termination_freeze_due', 'quota_alert', 'export_stuck', 'export_volume', 'task_failed', 'task_dead', 'config_set', 'run']) {
    assert.ok(R.EVENT_TYPES.indexOf('region_timer_' + t) >= 0, 'missing event type ' + t);
  }
  assert.ok(R.BOUNDS.saturation_pct && R.BOUNDS.saturation_pct.min === 50);
});
