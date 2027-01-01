// tests/e2e/flow-tp3-region-fixture.js
// TP-1 夹具费率隔离补测（2027-01-01）: REGION_TEST_A/B rate≠global, 闭环 TP-3 门禁⑤遗留项
// 前置: TP-1 夹具已注册(fx_region_a/b, fx_org_1/2, fx_binding_a/b, fx_rule_a_v1=800bp, fx_rule_b_v1=1200bp, fx_cfg_*_v1)
// 用例:
//   A1. A 区(800bp) 发布→接单: fee=240/3000(8%), 快照 5 字段非空(region_id=REGION_TEST_A/org_id=ORG_TEST_1/cfg_v=1/rule_v=1)
//   A2. change fee 3500 → 按订单快照 v1(800bp) 重算 fee=280(7%…3500×0.08=280)
//   A3. 规则演化: 插 v2(900bp, active)+v1→archived → 新单 fee=270(9%), settlement_rule_version=2(改规则只影响新单)
//   A4. order1 继续走 confirm→mock_pay: 支付环节金额保持 280/3500(老单快照不变)
//   B1. B 区(1200bp): fee=360/3000(12%), org_id=ORG_TEST_2
// 清理: 订单/需求 purge 点名; 夹具保留(登记于 tp1 夹具台账), 规则终态 v2 active(900bp)
const automator = require('miniprogram-automator');
const fs = require('fs');
const path = require('path');
const { execTcbCommands } = require('../../scripts/tcb-exec');
const { PORT, startDevTools, waitForReady } = require('./devtools-launcher');

const USER_OPENID = 'oLDJ73Yz_Yy_6yN5MrxhVlFDTw9c';
const PARTNER_OPENID = 'test_partner_001';
const SCENE = 'W8';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const NOW = Date.now();

const LAST_IDS_FILE = path.join(__dirname, '.last-testdata.json');
function readLastIds() {
  try { const j = JSON.parse(fs.readFileSync(LAST_IDS_FILE, 'utf8')); return { order_ids: j.order_ids || [], demand_ids: j.demand_ids || [] }; } catch (_) { return { order_ids: [], demand_ids: [] }; }
}
function saveLastIds(ids) { try { fs.writeFileSync(LAST_IDS_FILE, JSON.stringify(ids), 'utf8'); } catch (_) {} }

function num(v) { if (v && typeof v === 'object') { const k = ['$numberInt', '$numberLong', '$numberDouble'].find((x) => x in v); if (k) return +v[k]; } return v; }
function dbFindDoc(col, filter) {
  const r = execTcbCommands([{ TableName: col, CommandType: 'COMMAND', Command: JSON.stringify({ find: col, filter, limit: 1 }) }]);
  if (r.status !== 0) throw new Error(`dbFind(${col}) fail: ${(r.stderr || r.stdout).slice(0, 150)}`);
  return ((r.parsed || [])[0]) || null;
}
function dbExec(cmd, table) {
  const r = execTcbCommands([{ TableName: table, CommandType: 'COMMAND', Command: JSON.stringify(cmd) }]);
  if (r.status !== 0) throw new Error(`dbExec(${table}) fail: ${(r.stderr || r.stdout).slice(0, 200)}`);
  return r.parsed;
}

async function callCloud(mp, name, data, mockOpenid) {
  const payload = mockOpenid ? Object.assign({}, data, { mock_openid: mockOpenid }) : data;
  return mp.evaluate(async (args) => {
    try {
      const res = await wx.cloud.callFunction({ name: args.name, data: args.data });
      const result = res.result || {};
      return { ok: !!result.ok, code: result.code, msg: result.msg || result.errMsg, data: result.data, raw: result };
    } catch (e) { return { ok: false, msg: e.message }; }
  }, { name, data: payload });
}
function assertOk(step, r, extra) {
  if (!r.ok) throw new Error(`[${step}] ${r.code || ''} ${r.msg || ''}` + (r.raw ? ` | raw: ${JSON.stringify(r.raw).slice(0, 300)}` : ''));
  console.log(`  PASS [${step}]${extra ? ' ' + extra : ''}`);
  return r.data;
}

// 区域单快照断言: 5 字段全非空 + 费率按 region bp 拆分
function assertSnapshotRegion(step, order, expectTotal, expectBp, expectRegionId, expectOrgId, expectRuleV) {
  const snap = { region_id: order.region_id, city_code: order.city_code, org_id: order.org_id,
    config_version: num(order.config_version), settlement_rule_version: num(order.settlement_rule_version) };
  for (const [k, v] of Object.entries(snap)) {
    if (v === null || v === undefined) throw new Error(`[${step}] 快照字段 ${k} 为空(期望区域单非空)`);
  }
  if (snap.region_id !== expectRegionId) throw new Error(`[${step}] region_id=${snap.region_id} 期望 ${expectRegionId}`);
  if (snap.org_id !== expectOrgId) throw new Error(`[${step}] org_id=${snap.org_id} 期望 ${expectOrgId}`);
  if (snap.settlement_rule_version !== expectRuleV) throw new Error(`[${step}] settlement_rule_version=${snap.settlement_rule_version} 期望 ${expectRuleV}`);
  const total = num(order.total_fen), fee = num(order.fee_fen), income = num(order.partner_income_fen);
  const expFee = Math.floor(total * expectBp / 10000);
  if (total !== expectTotal) throw new Error(`[${step}] total_fen=${total} 期望 ${expectTotal}`);
  if (fee !== expFee) throw new Error(`[${step}] fee_fen=${fee} 期望 ${expFee}(${expectBp}bp)`);
  if (income !== total - expFee) throw new Error(`[${step}] partner_income_fen=${income} 期望 ${total - expFee}`);
  console.log(`  PASS [${step}] 快照(${expectRegionId}/org=${expectOrgId}/rule_v${expectRuleV}) ✓ fee/total=${fee}/${total}(${expectBp}bp) ✓`);
}

async function publishDemand(mp, city, name, nextDayHour) {
  // 服务时间固定「明天 nextDayHour 点整」: 夜间触发 start=now+2h 会落入 publish_redline(00:00-06:00 休息窗)
  const d = new Date(); d.setDate(d.getDate() + 1); d.setHours(nextDayHour, 0, 0, 0);
  return callCloud(mp, 'demand-publish', {
    action: 'publish', scene: SCENE, title: `${city.slice(-1)}fx_${Date.now().toString().slice(-8)}`,
    description: 'tp1夹具费率隔离测试',
    pricing_type: 'fixed', fixed_price_fen: 3000,
    content_options: ['排队代办'],
    start_time: d.getTime(), duration_h: 1,
    location: { name, address: name, latitude: 39.9042, longitude: 116.4074, city },
    service_address: name,
    publish_location: { latitude: 39.9042, longitude: 116.4074, city },
    project_attr: 'commercial', match_mode: 'broadcast',
    aa_tier: '0-50', aa_promise_checked: true, disclaimer_signed: true,
    headcount: 1, gender_pref: '不限',
    contact_phone: '13800000000', contact_phone_source: 'custom',
  }, USER_OPENID);
}
async function takeOrder(mp, demandId) {
  return callCloud(mp, 'order-create', {
    action: 'create_from_take', demand_id: demandId,
    partner_location: { latitude: 39.9042, longitude: 116.4074, accuracy: 10 },
  }, PARTNER_OPENID);
}

(async () => {
  let mp;
  const demandIds = [], orderIds = [];
  try {
    console.log('=== TP-1 夹具费率隔离补测: REGION_TEST_A/B rate≠global ===\n');

    console.log('[0] 启动 DevTools...');
    await startDevTools();
    mp = await automator.connect({ wsEndpoint: `ws://127.0.0.1:${PORT}` });
    if (!await waitForReady(mp, 30)) throw new Error('30s 内未编译完成');

    console.log('[1] force_set_env → dev...');
    const envR = await callCloud(mp, 'init-db', { action: 'force_set_env', env: 'dev', reason: 'tp1-fixture-regression', confirm: true }, USER_OPENID);
    assertOk('force_set_env', envR);
    console.log('  等待 env 缓存过期(60s)...');
    await sleep(60000);

    console.log('[1.5] purge 上次残留...');
    const lastIds = readLastIds();
    if (lastIds.order_ids.length || lastIds.demand_ids.length) {
      assertOk('purge_pre', await callCloud(mp, 'init-db', { action: 'purge_test_data', confirm: 'PURGE', order_ids: lastIds.order_ids, demand_ids: lastIds.demand_ids }, USER_OPENID));
      saveLastIds({ order_ids: [], demand_ids: [] });
    } else console.log('  无残留, 跳过');

    // ── A1: A 区 800bp 创建 ──
    console.log('[A1] A 区(800bp) 发布→接单...');
    const p1 = assertOk('publish(A)', await publishDemand(mp, 'REGION_TEST_A', '成都夹具测试地点A', 10));
    demandIds.push(p1._id);
    saveLastIds({ order_ids: orderIds, demand_ids: demandIds });
    await sleep(1500);
    const t1 = assertOk('take(A)', await takeOrder(mp, p1._id));
    const order1 = t1.order_id; orderIds.push(order1);
    saveLastIds({ order_ids: orderIds, demand_ids: demandIds });
    await sleep(1500);
    const o1 = dbFindDoc('order_main', { _id: order1 });
    assertSnapshotRegion('A1.创建快照(区域单)', o1, 3000, 800, 'REGION_TEST_A', 'ORG_TEST_1', 1);

    // ── A2: change fee 按快照 v1(800bp) 重算 ──
    console.log('[A2] change fee 3500 (partner 发起→user 接受, 按快照 v1 800bp)...');
    assertOk('change_apply', await callCloud(mp, 'order-action', { action: 'change_apply', order_id: order1, field: 'fee', value: 3500, reason: 'tp1夹具变更' }, PARTNER_OPENID));
    assertOk('change_respond', await callCloud(mp, 'order-action', { action: 'change_respond', order_id: order1, decision: 'accept' }, USER_OPENID));
    await sleep(1500);
    const o1b = dbFindDoc('order_main', { _id: order1 });
    assertSnapshotRegion('A2.变更重算(快照v1)', o1b, 3500, 800, 'REGION_TEST_A', 'ORG_TEST_1', 1);

    // ── A3: 规则演化 v2(900bp) → 新单走新版本 ──
    console.log('[A3] 规则演化: 插 v2(900bp,active)+v1→archived → 新单 fee=270(9%)...');
    dbExec({ insert: 'region_settlement_rule', documents: [{
      _id: 'fx_rule_a_v2', rule_id: 'RULE_TEST_A', region_id: 'REGION_TEST_A', org_id: 'ORG_TEST_1', version: 2,
      rule_name: '夹具规则A-v2(平台费率900bp, TP-1 演化测试)', platform_fee_rate_bp: 900, partner_share_rate_bp: 0,
      provider_share_mode: 'remainder', provider_rate_bp: 0, share_base: 'gmv', settlement_cycle_type: 'month',
      cycle_day: 1, fee_base: 'gmv', rounding_mode: 'partner', tax_rate_bp: 0, tax_bearer: 'platform',
      invoice_issuer: 'platform', invoice_type: 'none', refund_offset_policy: 'proportional',
      cancel_penalty_policy: 'none', penalty_allocation: 'platform', effective_from: null, effective_to: null,
      status: 'active', contract_ref: 'FIXTURE', created_by: 'tp1-fixture-20270101',
      created_at: NOW, updated_at: NOW, is_test: true }] }, 'region_settlement_rule');
    dbExec({ update: 'region_settlement_rule', updates: [
      { q: { _id: 'fx_rule_a_v1' }, u: { $set: { status: 'archived', updated_at: NOW } }, multi: false, upsert: false }
    ] }, 'region_settlement_rule');
    const v1check = dbFindDoc('region_settlement_rule', { _id: 'fx_rule_a_v1' });
    if (v1check.status !== 'archived') throw new Error('[A3] v1 归档失败: ' + v1check.status);
    console.log('  PASS [A3.0] v1→archived, v2→active');

    const p2 = assertOk('publish(A-v2)', await publishDemand(mp, 'REGION_TEST_A', '成都夹具测试地点A2', 11));
    demandIds.push(p2._id); saveLastIds({ order_ids: orderIds, demand_ids: demandIds });
    await sleep(1500);
    const t2 = assertOk('take(A-v2)', await takeOrder(mp, p2._id));
    const order2 = t2.order_id; orderIds.push(order2);
    saveLastIds({ order_ids: orderIds, demand_ids: demandIds });
    await sleep(1500);
    const o2 = dbFindDoc('order_main', { _id: order2 });
    assertSnapshotRegion('A3.新单快照(v2)', o2, 3000, 900, 'REGION_TEST_A', 'ORG_TEST_1', 2);
    console.log('  PASS [A3] 改规则只影响新单: order1 保持 v1(800bp), order2=v2(900bp)');

    // ── A4: order1 四确认→mock_pay(老单快照贯穿支付) ──
    console.log('[A4] order1 confirm_all×2 → S0 → mock_pay → S2(金额 3500/280 不变)...');
    assertOk('confirm_all(partner)', await callCloud(mp, 'order-action', { action: 'confirm_all', order_id: order1 }, PARTNER_OPENID));
    const c2 = assertOk('confirm_all(user)', await callCloud(mp, 'order-action', { action: 'confirm_all', order_id: order1 }, USER_OPENID));
    if (c2.status !== 'S0') throw new Error('[A4] 期望 S0, 实际 ' + c2.status);
    const pay1 = assertOk('mock_pay', await callCloud(mp, 'payment-mock', { action: 'mock_pay', order_id: order1, aa_promise_checked: true }, USER_OPENID));
    if (pay1.status !== 'S2') throw new Error('[A4] 期望 S2, 实际 ' + pay1.status);
    const o1c = dbFindDoc('order_main', { _id: order1 });
    assertSnapshotRegion('A4.支付后快照(v1)', o1c, 3500, 800, 'REGION_TEST_A', 'ORG_TEST_1', 1);

    // ── B1: B 区 1200bp ──
    console.log('[B1] B 区(1200bp) 发布→接单 → fee=360(12%)...');
    const p3 = assertOk('publish(B)', await publishDemand(mp, 'REGION_TEST_B', '成都夹具测试地点B', 12));
    demandIds.push(p3._id); saveLastIds({ order_ids: orderIds, demand_ids: demandIds });
    await sleep(1500);
    const t3 = assertOk('take(B)', await takeOrder(mp, p3._id));
    const order3 = t3.order_id; orderIds.push(order3);
    saveLastIds({ order_ids: orderIds, demand_ids: demandIds });
    await sleep(1500);
    const o3 = dbFindDoc('order_main', { _id: order3 });
    assertSnapshotRegion('B1.创建快照(B区)', o3, 3000, 1200, 'REGION_TEST_B', 'ORG_TEST_2', 1);

    // ── 清理 ──
    console.log('[15] purge_test_data (点名 3 单 3 需求)...');
    assertOk('purge', await callCloud(mp, 'init-db', { action: 'purge_test_data', confirm: 'PURGE', order_ids: orderIds, demand_ids: demandIds }, USER_OPENID));
    saveLastIds({ order_ids: [], demand_ids: [] });

    console.log('[16] force_set_env → prod...');
    assertOk('force_set_env(prod)', await callCloud(mp, 'init-db', { action: 'force_set_env', env: 'prod', reason: 'tp1-fixture-regression done', confirm: true }, USER_OPENID));

    console.log('\n=== TP-1 夹具费率隔离补测 ALL PASS ===');
    console.log('  A 区: 800bp 创建/变更重算 + v2(900bp) 演化只影响新单 + 老单快照贯穿支付 ✓');
    console.log('  B 区: 1200bp 独立费率+独立合作方绑定 ✓');
    console.log('  TP-3 门禁⑤ REGION_TEST_A/B 完整费率用例闭环 ✓');
    process.exit(0);
  } catch (e) {
    console.error('\nFATAL:', e.message);
    if (mp) {
      try {
        await callCloud(mp, 'init-db', { action: 'force_set_env', env: 'prod', reason: 'tp1-fixture-error-revert', confirm: true }, USER_OPENID);
        console.log('已切回 prod');
      } catch (_) { console.log('⚠ 切回 prod 失败(4h 自动切回兜底)'); }
    }
    process.exit(1);
  } finally {
    if (mp) { try { await mp.disconnect(); } catch (_) {} }
  }
})();
