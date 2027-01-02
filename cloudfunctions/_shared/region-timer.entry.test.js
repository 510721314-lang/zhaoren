// region-timer 入口契约测试(TP-8 · 区域联营独立轻量定时器: 鉴权/灰度/停用/周期对账/到期提醒/清理批次/配额告警/重试/幂等/dry-run)
// 拦截 wx-server-sdk 注入 _mock_sdk; 断言 event 输入 -> 返回结构 + 存储写入契约(零运行时改动).
const test = require('node:test');
const assert = require('node:assert');
const Module = require('module');
const { makeSdk } = require('./_mock_sdk');

let activeSdk = null;
const origLoad = Module._load;
Module._load = function (request, parent, isMain) {
  if (request === 'wx-server-sdk') return activeSdk;
  return origLoad.apply(this, arguments);
};
function loadIndex(sdk) {
  activeSdk = sdk;
  delete require.cache[require.resolve('../region-timer/index.js')];
  return require('../region-timer/index.js');
}

const ADMIN = 'o_admin_region_timer';
const USER = 'o_user_normal';
const DAY = 86400000;
const HOUR = 3600000;
const NOW = Date.now();
const BEIJING_OFF = 8 * HOUR;
const TODAY_START = Math.floor((NOW + BEIJING_OFF) / DAY) * DAY - BEIJING_OFF;
const YESTERDAY_START = TODAY_START - DAY;
const IN_PERIOD = TODAY_START - HOUR;

const REG_A = 'REGION_TEST_A';
const REG_B = 'REGION_TEST_B';
const REG_C = 'REGION_TEST_C';
const REG_D = 'REGION_TEST_D';

function makeStore() {
  return {
    admin_config: {
      global: { env: 'dev', admin_openids: [ADMIN], dev_until: NOW + 7200e3 }
    },
    region: {
      rg_a: { _id: 'rg_a', region_id: REG_A, status: 'active', is_deleted: false },
      rg_b: { _id: 'rg_b', region_id: REG_B, status: 'active', is_deleted: false },
      rg_c: { _id: 'rg_c', region_id: REG_C, status: 'disabled', is_deleted: false }
    },
    region_org_binding: {
      b_a1: { _id: 'b_a1', binding_id: 'BND_A1', region_id: REG_A, org_id: 'ORG_A1', status: 'active', capacity_quota: 100, quota_used: 20, is_deleted: false },
      b_a2: { _id: 'b_a2', binding_id: 'BND_A2', region_id: REG_A, org_id: 'ORG_A2', status: 'active', capacity_quota: 50, quota_used: 5, is_deleted: false },
      b_b1: { _id: 'b_b1', binding_id: 'BND_B1', region_id: REG_B, org_id: 'ORG_B1', status: 'active', capacity_quota: 100, quota_used: 95, is_deleted: false }
    },
    partner_org: {
      org_a1: { _id: 'org_a1', org_id: 'ORG_A1', status: 'active', qualification_status: 'approved', qualification_required: ['license'], is_deleted: false },
      org_a2: { _id: 'org_a2', org_id: 'ORG_A2', status: 'active', qualification_status: 'approved', qualification_required: [], is_deleted: false },
      org_b1: { _id: 'org_b1', org_id: 'ORG_B1', status: 'active', qualification_status: 'approved', qualification_required: [], is_deleted: false }
    },
    partner_qualification: {
      q_expiring: { _id: 'q_expiring', qual_id: 'q_expiring', org_id: 'ORG_A1', region_id: REG_A, type: 'license', status: 'approved', valid_to: NOW + 10 * DAY, is_deleted: false },
      q_expired: { _id: 'q_expired', qual_id: 'q_expired', org_id: 'ORG_A1', region_id: REG_A, type: 'insurance', status: 'approved', valid_to: NOW - HOUR, is_deleted: false }
    },
    order_main: {
      o_ok: {
        _id: 'o_ok', order_no: 'ORD-OK', region_id: REG_A, org_id: 'ORG_A1', status: 'S9', total_fen: 10000,
        fee_fen: 1000, partner_income_fen: 7000, fund: { paid_fen: 10000, refunded_fen: 500, settled_at: IN_PERIOD }, is_deleted: false
      },
      o_bad: {
        _id: 'o_bad', order_no: 'ORD-BAD', region_id: REG_A, org_id: 'ORG_A2', status: 'S9', total_fen: 5000,
        fee_fen: 500, fund: { paid_fen: 4000, refunded_fen: 0, settled_at: IN_PERIOD }, is_deleted: false
      }
    },
    settlement_ledger: {
      lg_a1_fee: { _id: 'lg_a1_fee', region_id: REG_A, org_id: 'ORG_A1', biz_type: 'platform_fee', direction: 'credit', amount_fen: 1000, status: 'settled_mock', occurred_at: IN_PERIOD, is_deleted: false },
      lg_a1_share: { _id: 'lg_a1_share', region_id: REG_A, org_id: 'ORG_A1', biz_type: 'partner_share', direction: 'credit', amount_fen: 2000, status: 'settled_mock', occurred_at: IN_PERIOD, is_deleted: false },
      lg_a1_refund: { _id: 'lg_a1_refund', region_id: REG_A, org_id: 'ORG_A1', biz_type: 'refund_reverse', direction: 'debit', target_biz_type: 'platform_fee', amount_fen: 500, status: 'settled_mock', occurred_at: IN_PERIOD, is_deleted: false }
    },
    settlement_statement: {
      st_a1: {
        _id: 'st_a1', statement_id: 'st_a1', region_id: REG_A, org_id: 'ORG_A1',
        period_start: YESTERDAY_START, period_end: TODAY_START, status: 'draft',
        platform_fee_fen: 500, partner_share_fen: 2000, payable_fen: 2000, is_deleted: false
      }
    },
    settlement_adjustment: {},
    complaint: {
      c_late: {
        _id: 'c_late', region_id: REG_A, ticket_status: 'assigned',
        sla: { first_response_due_at: NOW - HOUR, first_response_at: null, accept_due_at: NOW + HOUR, close_due_at: NOW + 10 * HOUR }, is_deleted: false
      },
      c_ok: {
        _id: 'c_ok', region_id: REG_A, ticket_status: 'resolved',
        sla: { resolved_at: NOW - 100, first_response_due_at: NOW - HOUR }, is_deleted: false
      }
    },
    export_task: {
      et_exp: {
        _id: 'et_exp', task_id: 'et_exp', region_id: REG_A, org_id: 'ORG_A1', requester: 'radm', status: 'success',
        expires_at: NOW - HOUR, result_preview: [{ a: 1 }], file_ref: 'export://p0-sim/et_exp', download_token: 'tok_exp',
        created_at: NOW - 2 * DAY, updated_at: NOW - 2 * DAY, is_deleted: false
      },
      et_old: {
        _id: 'et_old', task_id: 'et_old', region_id: REG_A, org_id: 'ORG_A1', requester: 'radm', status: 'cancelled',
        result_preview: [{ a: 2 }], file_ref: 'export://p0-sim/et_old', download_token: 'tok_old',
        created_at: NOW - 40 * DAY, updated_at: NOW - 40 * DAY, is_deleted: false
      },
      et_stuck: {
        _id: 'et_stuck', region_id: REG_A, requester: 'radm', status: 'pending', approve_status: 'pending',
        created_at: NOW - 2 * HOUR, updated_at: NOW - 2 * HOUR, is_deleted: false
      }
    },
    platform_event: {
      ev_old: { _id: 'ev_old', type: 'region_timer_run', level: 'P2', created_at: NOW - 40 * DAY, payload: {} }
    }
  };
}
function withCfg(store, cfg) {
  store.admin_config.region_timer = { _id: 'region_timer', version: 1, config: cfg, history: [], is_deleted: false };
  return store;
}
function boot(store) {
  const sdk = makeSdk({ openid: '', store, addWritesBack: true, docUpdateWritesBack: true, countFromStore: true });
  const { main } = loadIndex(sdk);
  return { sdk, main };
}
function timerEvent(extra) {
  return Object.assign({ Type: 'Timer', TriggerName: 'regionTimer', action: 'run' }, extra || {});
}
async function callAdmin(main, action, payload) {
  return main(Object.assign({ action, mock_openid: ADMIN }, payload || {}), {});
}

// ───────── 1. 鉴权 / 配置生命周期 / 停用 ─────────
test('鉴权与配置: 非管理员拒 rt_forbidden; 定时触发器放行; status 默认; config_set 原因/合法性/版本/审计; 总开关停用', async () => {
  const store = makeStore();
  const { sdk, main } = boot(store);
  const f0 = await main({ action: 'run' }, {});
  assert.strictEqual(f0.ok, false);
  assert.strictEqual(f0.code, 'rt_forbidden');
  const f1 = await main(Object.assign({ mock_openid: USER }, timerEvent()), {});
  assert.strictEqual(f1.ok, false);
  assert.strictEqual(f1.code, 'rt_forbidden');
  const f2 = await main({ Type: 'Timer', TriggerName: 'wrongTimer', action: 'run', mock_openid: USER }, {});
  assert.strictEqual(f2.code, 'rt_forbidden');
  // 正确触发器(无 OPENID, 无 mock_openid)放行; 默认区域白名单为空 -> 0 区域
  const rT = await main(timerEvent(), {});
  assert.strictEqual(rT.ok, true, rT.msg);
  assert.strictEqual(rT.data.regions_processed, 0);
  assert.strictEqual(rT.data.alerts, 0);
  // 管理员 status: 默认配置
  const st = await callAdmin(main, 'status', {});
  assert.strictEqual(st.ok, true);
  assert.strictEqual(st.data.is_default, true);
  assert.strictEqual(st.data.version, 0);
  assert.deepStrictEqual(st.data.gray_regions, []);
  assert.strictEqual(st.data.config.enabled, true);
  assert.strictEqual(st.data.state.heartbeat_at > 0, true);
  // config_set 校验
  const noReason = await callAdmin(main, 'config_set', { patch: { regions: { [REG_A]: { enabled: true } } } });
  assert.strictEqual(noReason.code, 'RT_CONFIG_REASON_REQUIRED');
  const badField = await callAdmin(main, 'config_set', { patch: { quota: { saturation_pct: 10 } }, reason: '越界测试' });
  assert.strictEqual(badField.code, 'RT_CONFIG_BAD_FIELD');
  const badKey = await callAdmin(main, 'config_set', { patch: { bogus: 1 }, reason: '未知字段' });
  assert.strictEqual(badKey.code, 'RT_CONFIG_BAD_FIELD');
  // 正常灰度
  const s1 = await callAdmin(main, 'config_set', { patch: { regions: { [REG_A]: { enabled: true }, [REG_B]: { enabled: true } } }, reason: '开通 A/B 演练灰度' });
  assert.strictEqual(s1.ok, true, s1.msg);
  assert.strictEqual(s1.data.version, 1);
  assert.deepStrictEqual(s1.data.gray_regions, [REG_A, REG_B]);
  const st1 = await callAdmin(main, 'config_get', {});
  assert.strictEqual(st1.data.version, 1);
  assert.strictEqual(st1.data.is_default, false);
  assert.strictEqual(st1.data.config.regions[REG_A].enabled, true);
  const audits = (sdk.writes.platform_event || []).filter((e) => e.add && e.data && e.data.type === 'region_timer_config_set');
  assert.ok(audits.length >= 1);
  // 定时器调用者不允许改配置(isTimer 但非 admin)
  const sdkTimer = makeSdk({ openid: '', store, addWritesBack: true, docUpdateWritesBack: true });
  const m2 = loadIndex(sdkTimer).main;
  const tSet = await m2(Object.assign(timerEvent(), { action: 'config_set', patch: { enabled: false }, reason: '定时器越权配置' }), {});
  assert.strictEqual(tSet.ok, false);
  assert.strictEqual(tSet.code, 'rt_forbidden');
  // 总开关停用(可停用): enabled=false -> skipped disabled
  const s2 = await callAdmin(main, 'config_set', { patch: { enabled: false }, reason: '演练停用总开关' });
  assert.strictEqual(s2.data.config.enabled, false);
  const rOff = await main(timerEvent(), {});
  assert.strictEqual(rOff.ok, true);
  assert.strictEqual(rOff.data.enabled, false);
  assert.strictEqual(rOff.data.skipped, 'disabled');
  assert.strictEqual(rOff.data.regions_processed, 0);
  const st2 = await callAdmin(main, 'status', {});
  assert.strictEqual(st2.data.state.last_status, 'disabled');
});

// ───────── 2. 区域灰度 / 停用区域 / 不存在的区域 ─────────
test('区域灰度: 仅白名单启用且 region 存续未停用的区域执行; 禁用/停用/不存在区域跳过; 区域级任务可关', async () => {
  const store = withCfg(makeStore(), {
    enabled: true,
    tasks: { reconcile: false, expire_remind: false, cleanup: false, quota_alert: false },
    regions: {
      [REG_A]: { enabled: true, tasks: { cleanup: true } },
      [REG_B]: { enabled: true },
      [REG_C]: { enabled: true, tasks: { cleanup: true } },
      [REG_D]: { enabled: true, tasks: { cleanup: true } }
    }
  });
  const { main } = boot(store);
  const r = await main(timerEvent(), {});
  assert.strictEqual(r.ok, true, r.msg);
  assert.strictEqual(r.data.regions_processed, 2); // A + B (C disabled, D 无 region 文档)
  const reasons = r.data.skipped_regions.map((x) => x.region_id + ':' + x.reason).sort();
  assert.deepStrictEqual(reasons, [REG_C + ':region_disabled', REG_D + ':region_not_found']);
  // 全局 tasks 全 false -> 即便区域任务 override true 也不执行(与门)
  assert.strictEqual((store.export_task.et_exp || {}).status, 'success');
  assert.strictEqual(store.platform_event.region_timer_quota_alert, undefined);
});

// ───────── 3. 周期对账(退款场景) + 差异入队 + 幂等 ─────────
test('周期对账(退款场景): 台账/对账单/退款反向核对平衡; 差异入队 settlement_adjustment + P1 告警; 重跑幂等', async () => {
  const store = withCfg(makeStore(), {
    enabled: true,
    tasks: { reconcile: true, expire_remind: false, cleanup: false, quota_alert: false },
    regions: { [REG_A]: { enabled: true } }
  });
  const { main } = boot(store);
  const r1 = await main(timerEvent(), {});
  assert.strictEqual(r1.ok, true, r1.msg);
  const tr = r1.data.tasks.reconcile[0];
  assert.strictEqual(tr.orgs_total, 2);
  assert.strictEqual(tr.processed, 2);
  assert.strictEqual(tr.skipped, 0);
  assert.strictEqual(tr.diffs, 1);
  assert.strictEqual(tr.queued, 1);
  assert.strictEqual(tr.alerts, 1);
  const reports = (sdkEvents(store)).filter((e) => e.type === 'region_timer_reconcile');
  assert.strictEqual(reports.length, 2);
  const repA1 = reports.find((e) => e.payload && e.payload.org_id === 'ORG_A1');
  assert.ok(repA1);
  assert.strictEqual(repA1.payload.refunded_fen, 500);
  assert.strictEqual(repA1.payload.refund_reverse_fen, 500);
  assert.strictEqual(repA1.payload.refund_ok, true);
  assert.strictEqual(repA1.payload.ledger_vs_statement_ok, true);
  assert.strictEqual(repA1.payload.diffs.length, 0);
  assert.strictEqual(repA1.payload.ledger_summary.platform_fee_fen, 500);
  assert.strictEqual(repA1.payload.ledger_summary.partner_share_fen, 2000);
  assert.strictEqual(repA1.payload.period_start, YESTERDAY_START);
  assert.strictEqual(repA1.payload.period_end, TODAY_START);
  assert.strictEqual(repA1.level, 'P2');
  const repA2 = reports.find((e) => e.payload && e.payload.org_id === 'ORG_A2');
  assert.ok(repA2);
  assert.strictEqual(repA2.level, 'P1');
  assert.strictEqual(repA2.payload.diffs.length, 1);
  assert.strictEqual(repA2.payload.diffs[0].type, 'ORDER_PAID_MISMATCH');
  assert.strictEqual(repA2.payload.diffs[0].order_id, 'o_bad');
  const adjs = Object.values(store.settlement_adjustment || {});
  assert.strictEqual(adjs.length, 1);
  assert.strictEqual(adjs[0].status, 'pending');
  assert.strictEqual(adjs[0].maker, 'system_reconcile');
  assert.strictEqual(adjs[0].source, 'reconcile_auto');
  assert.strictEqual(adjs[0].diff_key, 'order_paid:o_bad');
  assert.strictEqual(adjs[0].amount_fen, -1000);
  assert.strictEqual(adjs[0].region_id, REG_A);
  assert.strictEqual(adjs[0].org_id, 'ORG_A2');
  const diffAlerts = sdkEvents(store).filter((e) => e.type === 'region_timer_reconcile_diff');
  assert.strictEqual(diffAlerts.length, 1);
  assert.strictEqual(diffAlerts[0].level, 'P1');
  assert.strictEqual(diffAlerts[0].payload.diffs, 1);
  // 重跑(同周期): 幂等跳过, 不重复入队/告警
  const r2 = await main(timerEvent(), {});
  assert.strictEqual(r2.ok, true);
  const tr2 = r2.data.tasks.reconcile[0];
  assert.strictEqual(tr2.processed, 0);
  assert.strictEqual(tr2.skipped, 2);
  assert.strictEqual(tr2.diffs, 0);
  assert.strictEqual(Object.keys(store.settlement_adjustment).length, 1);
  assert.strictEqual(sdkEvents(store).filter((e) => e.type === 'region_timer_reconcile').length, 2);
  assert.strictEqual(sdkEvents(store).filter((e) => e.type === 'region_timer_reconcile_diff').length, 1);
  // 状态心跳落库
  const state = store.admin_config.region_timer_state;
  assert.ok(state && state.heartbeat_at > 0 && state.last_status === 'ok');
  assert.deepStrictEqual(state.last_summary.retries, { processed: 0, recovered: 0, requeued: 0, dead: 0, dropped: 0 });
});
function sdkEvents(store) {
  return Object.values(store.platform_event || {}).filter((e) => e && typeof e.type === 'string' && e.type.indexOf('region_timer_') === 0);
}

// ───────── 4. 到期提醒(资质到期/过期 + 工单 SLA 超时 + 终止冻结期届满) ─────────
test('到期提醒: 资质过期自动 expired+合作方 pending_renewal+绑定 suspended; 临期提醒; 工单 SLA 超时; 终止冻结期届满; 重跑幂等', async () => {
  const store = withCfg(makeStore(), {
    enabled: true,
    tasks: { reconcile: false, expire_remind: true, cleanup: false, quota_alert: false },
    regions: { [REG_A]: { enabled: true } }
  });
  store.partner_org.org_term = {
    _id: 'org_term', org_id: 'ORG_TERM', status: 'suspended', qualification_status: 'approved', is_deleted: false,
    termination: { status: 'in_progress', freeze_until: NOW - 1000, steps: { inflight: true, settlement_freeze: true } }
  };
  store.region_org_binding.b_term = { _id: 'b_term', binding_id: 'BND_TERM', region_id: REG_A, org_id: 'ORG_TERM', status: 'suspended', capacity_quota: 10, quota_used: 0, is_deleted: false };
  const { main } = boot(store);
  const r1 = await main(timerEvent(), {});
  assert.strictEqual(r1.ok, true, r1.msg);
  const te = r1.data.tasks.expire_remind[0];
  assert.strictEqual(te.quals_expired, 1);
  assert.strictEqual(te.quals_expiring, 1);
  assert.strictEqual(te.orgs_pending, 1);
  assert.strictEqual(te.sla_overdue_tickets, 1);
  assert.strictEqual(te.termination_due, 1);
  // 资质过期级联
  assert.strictEqual(store.partner_qualification.q_expired.status, 'expired');
  assert.ok(store.partner_qualification.q_expired.expired_at > 0);
  assert.strictEqual(store.partner_qualification.q_expiring.status, 'approved');
  assert.strictEqual(store.partner_org.org_a1.status, 'pending_renewal');
  assert.strictEqual(store.partner_org.org_a1.pending_renewal_reason, 'qualification_expired');
  assert.strictEqual(store.region_org_binding.b_a1.status, 'suspended');
  assert.strictEqual(store.region_org_binding.b_a1.suspended_by_org, true);
  const evs = sdkEvents(store);
  const evExpired = evs.filter((e) => e.type === 'region_timer_qualification_expired');
  assert.strictEqual(evExpired.length, 1);
  assert.strictEqual(evExpired[0].level, 'P1');
  assert.strictEqual(evExpired[0].payload.org_id, 'ORG_A1');
  const evExpiring = evs.filter((e) => e.type === 'region_timer_qualification_expiring');
  assert.strictEqual(evExpiring.length, 1);
  assert.strictEqual(evExpiring[0].level, 'P2');
  assert.ok(evExpiring[0].payload.days_left >= 9 && evExpiring[0].payload.days_left <= 10);
  const evSla = evs.filter((e) => e.type === 'region_timer_ticket_sla_overdue');
  assert.strictEqual(evSla.length, 1);
  assert.strictEqual(evSla[0].payload.ticket_id, 'c_late');
  assert.deepStrictEqual(evSla[0].payload.stages, ['first_response']);
  const evTerm = evs.filter((e) => e.type === 'region_timer_termination_freeze_due');
  assert.strictEqual(evTerm.length, 1);
  assert.strictEqual(evTerm[0].payload.org_id, 'ORG_TERM');
  assert.strictEqual(evTerm[0].payload.freeze_until, NOW - 1000);
  // 重跑: 幂等无新增
  const beforeCount = Object.keys(store.platform_event).length;
  const r2 = await main(timerEvent(), {});
  assert.strictEqual(r2.ok, true);
  assert.strictEqual(r2.data.alerts, 0);
  assert.ok(r2.data.alerts_deduped >= 3);
  assert.strictEqual(Object.keys(store.platform_event).length, beforeCount);
  assert.strictEqual(store.partner_qualification.q_expired.status, 'expired');
});

// ───────── 5. 清理批次(过期导出归档 / 终态清除 / 旧日志清理) ─────────
test('清理批次: 过期导出 success→expired; 终态超保留期清除结果快照/令牌; 清理旧 region_timer 事件; 重跑幂等', async () => {
  const store = withCfg(makeStore(), {
    enabled: true,
    tasks: { reconcile: false, expire_remind: false, cleanup: true, quota_alert: false },
    regions: { [REG_A]: { enabled: true } }
  });
  const { main } = boot(store);
  const r1 = await main(timerEvent(), {});
  assert.strictEqual(r1.ok, true, r1.msg);
  const tc = r1.data.tasks.cleanup[0];
  assert.strictEqual(tc.expired_tasks, 1);
  assert.strictEqual(tc.purged_tasks, 1);
  assert.strictEqual(tc.purged_events, 1);
  assert.strictEqual(store.export_task.et_exp.status, 'expired');
  assert.ok(store.export_task.et_exp.expired_at > 0);
  assert.deepStrictEqual(store.export_task.et_old.result_preview, []);
  assert.strictEqual(store.export_task.et_old.file_ref, '');
  assert.strictEqual(store.export_task.et_old.download_token, '');
  assert.ok(store.export_task.et_old.purged_at > 0);
  assert.strictEqual(store.export_task.et_stuck.status, 'pending'); // 非终态不动
  assert.strictEqual(store.platform_event.ev_old, undefined);
  const r2 = await main(timerEvent(), {});
  assert.strictEqual(r2.ok, true);
  const tc2 = r2.data.tasks.cleanup[0];
  assert.strictEqual(tc2.expired_tasks, 0);
  assert.strictEqual(tc2.purged_tasks, 0);
  assert.strictEqual(tc2.purged_events, 0);
});

// ───────── 6. 配额告警(饱和度 / 导出积压 / 日用量) ─────────
test('配额告警: 绑定饱和度≥阈值 + 导出 pending 超时积压 + 日用量超阈值 → P1 告警; 同日重跑幂等', async () => {
  const store = withCfg(makeStore(), {
    enabled: true,
    tasks: { reconcile: false, expire_remind: false, cleanup: false, quota_alert: true },
    regions: { [REG_B]: { enabled: true } },
    quota: { saturation_pct: 90, export_pending_max_age_min: 30, export_daily_max: 2 }
  });
  store.export_task.et_b_stuck = { _id: 'et_b_stuck', region_id: REG_B, requester: 'r', status: 'pending', approve_status: 'pending', created_at: NOW - 2 * HOUR, updated_at: NOW - 2 * HOUR, is_deleted: false };
  store.export_task.et_b_t1 = { _id: 'et_b_t1', region_id: REG_B, requester: 'r', status: 'success', expires_at: NOW + DAY, created_at: NOW - 1000, updated_at: NOW - 1000, is_deleted: false };
  store.export_task.et_b_t2 = { _id: 'et_b_t2', region_id: REG_B, requester: 'r', status: 'pending', approve_status: 'pending', created_at: NOW - 500, updated_at: NOW - 500, is_deleted: false };
  const { main } = boot(store);
  const r1 = await main(timerEvent(), {});
  assert.strictEqual(r1.ok, true, r1.msg);
  const tq = r1.data.tasks.quota_alert[0];
  assert.strictEqual(tq.binding_alerts, 1);
  assert.strictEqual(tq.export_stuck, 1);
  assert.strictEqual(tq.volume_alerts, 1);
  assert.strictEqual(tq.alerts, 3);
  const evs = sdkEvents(store);
  const qa = evs.find((e) => e.type === 'region_timer_quota_alert');
  assert.ok(qa && qa.level === 'P1');
  assert.strictEqual(qa.payload.saturation_bp, 9500);
  assert.strictEqual(qa.payload.org_id, 'ORG_B1');
  const st = evs.find((e) => e.type === 'region_timer_export_stuck');
  assert.ok(st && st.level === 'P1');
  assert.strictEqual(st.payload.task_id, 'et_b_stuck');
  const vol = evs.find((e) => e.type === 'region_timer_export_volume');
  assert.ok(vol && vol.level === 'P1');
  assert.strictEqual(vol.payload.count >= 2, true);
  assert.strictEqual(vol.payload.threshold, 2);
  const r2 = await main(timerEvent(), {});
  assert.strictEqual(r2.ok, true);
  assert.strictEqual(r2.data.alerts, 0);
  assert.strictEqual(r2.data.alerts_deduped, 3);
});

// ───────── 7. 重试队列(失败重入退避 + 恢复 + 达上限 dead 告警) ─────────
test('重试队列: 到期条目优先执行; 可恢复任务成功出队; 未知任务达上限转 P1 task_dead 并出队; 未到期条目保留', async () => {
  const store = withCfg(makeStore(), {
    enabled: true,
    tasks: { reconcile: false, expire_remind: false, cleanup: false, quota_alert: false },
    regions: { [REG_A]: { enabled: true } },
    retry: { max_attempts: 2, delay_ms: 600000 }
  });
  store.admin_config.region_timer_state = {
    _id: 'region_timer_state', heartbeat_at: NOW - HOUR, last_run_at: NOW - HOUR, last_status: 'ok',
    retry_queue: [
      { id: 'rtq_ghost', task: 'ghost_task', region_id: REG_A, attempts: 1, next_at: NOW - 1000, last_error: 'err' },
      { id: 'rtq_clean', task: 'cleanup', region_id: REG_A, attempts: 1, next_at: NOW - 1000, last_error: 'transient' },
      { id: 'rtq_future', task: 'cleanup', region_id: REG_A, attempts: 1, next_at: NOW + 9999999, last_error: 'later' }
    ],
    updated_at: NOW - HOUR
  };
  const { main } = boot(store);
  const r = await main(timerEvent(), {});
  assert.strictEqual(r.ok, true, r.msg);
  assert.strictEqual(r.data.retries.processed, 2);
  assert.strictEqual(r.data.retries.recovered, 1);
  assert.strictEqual(r.data.retries.dead, 1);
  assert.strictEqual(r.data.retries.requeued, 0);
  // 可恢复 cleanup 已执行并生效
  assert.strictEqual(store.export_task.et_exp.status, 'expired');
  // 未知任务 dead 告警 P1
  const dead = sdkEvents(store).filter((e) => e.type === 'region_timer_task_dead');
  assert.strictEqual(dead.length, 1);
  assert.strictEqual(dead[0].level, 'P1');
  assert.strictEqual(dead[0].payload.task, 'ghost_task');
  assert.strictEqual(dead[0].payload.attempts, 2);
  // 状态队列只剩未到期条目
  const st = store.admin_config.region_timer_state;
  assert.strictEqual(st.retry_queue.length, 1);
  assert.strictEqual(st.retry_queue[0].id, 'rtq_future');
  assert.strictEqual(st.last_status, 'ok');
});

// ───────── 8. dry-run 演练模式(零业务写入/零告警) ─────────
test('dry-run: 只统计计划量不写业务变更/告警, 仅更新心跳状态', async () => {
  const store = withCfg(makeStore(), {
    enabled: true, dry_run: true,
    regions: { [REG_A]: { enabled: true } }
  });
  const beforeEvents = Object.keys(store.platform_event).length;
  const { main } = boot(store);
  const r = await main(timerEvent(), {});
  assert.strictEqual(r.ok, true, r.msg);
  assert.strictEqual(r.data.dry_run, true);
  assert.strictEqual(r.data.regions_processed, 1);
  assert.ok(r.data.alerts > 0);
  assert.ok(r.data.tasks.reconcile[0].processed >= 1);
  // 业务数据零变更
  assert.strictEqual(store.partner_qualification.q_expired.status, 'approved');
  assert.strictEqual(store.partner_org.org_a1.status, 'active');
  assert.strictEqual(store.region_org_binding.b_a1.status, 'active');
  assert.strictEqual(store.export_task.et_exp.status, 'success');
  assert.strictEqual(store.export_task.et_old.file_ref, 'export://p0-sim/et_old');
  assert.ok(store.platform_event.ev_old);
  assert.strictEqual(Object.keys(store.settlement_adjustment || {}).length, 0);
  assert.strictEqual(Object.keys(store.platform_event).length, beforeEvents);
  // 状态心跳仍落库
  assert.ok(store.admin_config.region_timer_state && store.admin_config.region_timer_state.heartbeat_at > 0);
});

// ───────── 9. 区域灰度增删与配置回读 ─────────
test('配置变更: 区域 null 移除灰度, 任务子集覆盖, 配置回读一致', async () => {
  const store = makeStore();
  const { sdk, main } = boot(store);
  const s1 = await callAdmin(main, 'config_set', { patch: { regions: { [REG_A]: { enabled: true }, [REG_B]: { enabled: true, tasks: { cleanup: false } } } }, reason: '灰度 A/B' });
  assert.strictEqual(s1.ok, true, s1.msg);
  assert.strictEqual(s1.data.version, 1);
  const s2 = await callAdmin(main, 'config_set', { patch: { regions: { [REG_A]: null } }, reason: '下线 A 灰度' });
  assert.strictEqual(s2.ok, true, s2.msg);
  assert.strictEqual(s2.data.version, 2);
  assert.deepStrictEqual(s2.data.gray_regions, [REG_B]);
  assert.strictEqual(s2.data.config.regions[REG_A], undefined);
  assert.strictEqual(s2.data.config.regions[REG_B].tasks.cleanup, false);
  const g = await callAdmin(main, 'config_get', {});
  assert.strictEqual(g.data.version, 2);
  assert.deepStrictEqual(g.data.gray_regions, [REG_B]);
  // 真实 CloudBase update 对普通对象深层合并会保留被移除区域, config 必须以 _.set 整对象替换
  const cfgUpd = (sdk.writes.admin_config || []).filter((w) => w.where && w.where._id === 'region_timer').pop();
  assert.ok(cfgUpd && cfgUpd.data && cfgUpd.data.config && cfgUpd.data.config.__sentinel === 'set', 'config_set 须用 _.set 整对象替换 config');
  assert.strictEqual(cfgUpd.data.config.args[0].regions[REG_A], undefined);
  assert.ok(store.admin_config.region_timer.config.regions[REG_A] === undefined);
  const hist = store.admin_config.region_timer.history;
  assert.strictEqual(hist.length, 2);
  assert.strictEqual(hist[1].version, 2);
});
