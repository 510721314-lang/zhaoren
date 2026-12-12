// tests/e2e/a4-device-modify.js
// 真机协作分段脚本（设备当前登录 B 端「松哥很忙」oLDJ73VEzT_…，用于验 B 侧 wx.showModal 二次确认）：
//   open  = 切 dev → 造两单（A=需求方 / B=耍伴）：
//             ①S2 后由 A 发起改期 → 停在 S2_5（B 侧需点「同意改期」弹窗，10 分钟窗）
//             ②S2 后由 A 发起取消 → pending（B 侧需点「同意取消」弹窗）
//           输出 ids 后退出，保持 dev 供真机点击
//   close = 按 _id 点名清理两单 → 切回 prod → 回读
// 用法：node tests/e2e/a4-device-modify.js open | close
const automator = require('miniprogram-automator');
const fs = require('fs');
const path = require('path');
const { PORT, startDevTools, waitForReady } = require('./devtools-launcher');

const USER_OPENID = 'oLDJ73Yz_Yy_6yN5MrxhVlFDTw9c';   // A 端（mock）
const PARTNER_OPENID = 'oLDJ73VEzT_UTK-HfQgiFRV2LPA4'; // B 端「松哥很忙」（设备登录）
const SCENE = 'W8';
const ENV_WAIT_SEC = Number(process.env.ENV_WAIT_SEC || 120); // 仅等 5min 缓存过期；上一轮已切 dev
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const STAGE_FILE = path.join(__dirname, '.a4-stage.json');

async function callCloud(mp, name, data, mockOpenid) {
  const payload = mockOpenid ? Object.assign({}, data, { mock_openid: mockOpenid }) : data;
  return await mp.evaluate(async (args) => {
    try {
      const res = await wx.cloud.callFunction({ name: args.name, data: args.data });
      const r = res.result || {};
      return { ok: !!r.ok, code: r.code, msg: r.msg || r.errMsg, data: r.data, raw: r };
    } catch (e) { return { ok: false, msg: e.message }; }
  }, { name, data: payload });
}
function mustOk(step, r) { if (!r.ok) throw new Error(`[${step}] ${r.code || ''} ${r.msg || ''}`); return r.data; }

function nextDayAt(hour) {
  const c = new Date(Date.now() + 8 * 3600000);
  return Date.UTC(c.getUTCFullYear(), c.getUTCMonth(), c.getUTCDate() + 1, hour, 0) - 8 * 3600000;
}

async function connect() {
  await startDevTools();
  const mp = await automator.connect({ wsEndpoint: `ws://127.0.0.1:${PORT}` });
  if (!await waitForReady(mp, 30)) throw new Error('30s 内编译未完成');
  return mp;
}

async function buildS2(mp, kind, startTs) {
  const loc = { name: '测试地点', address: '测试地点', latitude: 39.9042, longitude: 116.4074, city: '成都' };
  const pub = mustOk(`publish(${kind})`, await callCloud(mp, 'demand-publish', {
    action: 'publish', scene: SCENE, title: `A4${kind}${String(Date.now()).slice(-7)}`,
    description: 'A4 真机 B 侧弹窗验收', pricing_type: 'fixed', fixed_price_fen: 3000,
    content_options: ['排队代办'], start_time: startTs, duration_h: 1,
    location: loc, service_address: '测试地点', publish_location: { latitude: 39.9042, longitude: 116.4074 },
    project_attr: 'commercial', match_mode: 'broadcast',
    aa_tier: '0-50', aa_promise_checked: true, disclaimer_signed: true,
    headcount: 1, gender_pref: '不限', contact_phone: '13800000000', contact_phone_source: 'custom',
  }, USER_OPENID));
  await sleep(1500);
  const take = mustOk(`take(${kind})`, await callCloud(mp, 'order-create', {
    action: 'create_from_take', demand_id: pub._id,
    partner_location: { latitude: 39.9042, longitude: 116.4074, accuracy: 10 },
  }, PARTNER_OPENID));
  mustOk(`confirm(${kind})`, await callCloud(mp, 'order-action', { action: 'confirm_all', order_id: take.order_id }, PARTNER_OPENID));
  mustOk(`confirm2(${kind})`, await callCloud(mp, 'order-action', { action: 'confirm_all', order_id: take.order_id }, USER_OPENID));
  mustOk(`pay(${kind})`, await callCloud(mp, 'payment-mock', { action: 'mock_pay', order_id: take.order_id, aa_promise_checked: true }, USER_OPENID));
  const det = mustOk(`detail(${kind})`, await callCloud(mp, 'order-action', { action: 'detail', order_id: take.order_id }, USER_OPENID));
  return { order_id: take.order_id, demand_id: pub._id, order_no: det.order_no, start_time: Number(det.start_time) };
}

async function open() {
  const mp = await connect();
  try {
    mustOk('force_set_env(dev)', await callCloud(mp, 'init-db', { action: 'force_set_env', env: 'dev', reason: 'a4-device-b', confirm: true }, USER_OPENID));
    console.log(`等待 env 缓存过期 ${ENV_WAIT_SEC}s ...`);
    await sleep(ENV_WAIT_SEC * 1000);
    await callCloud(mp, 'user-login', { action: 'simulate_realname' }, PARTNER_OPENID);
    await callCloud(mp, 'order-create', { action: 'sign_disclaimer', scene: SCENE }, PARTNER_OPENID);

    const oCancel = await buildS2(mp, 'CXL', nextDayAt(14));
    const cr = mustOk('cancel_request(A)', await callCloud(mp, 'order-action', {
      action: 'cancel_request', order_id: oCancel.order_id, reason: '行程变动',
    }, USER_OPENID));

    const oMod = await buildS2(mp, 'MOD', nextDayAt(17));
    const newStart = oMod.start_time + 2 * 3600000;
    const mod = mustOk('modify(A)', await callCloud(mp, 'order-action', {
      action: 'modify', order_id: oMod.order_id, new_start_time: newStart,
      reason: '临时有事需调整服务时间', reason_type: 'time_conflict',
    }, USER_OPENID));

    const stage = {
      cancel: { order_id: oCancel.order_id, demand_id: oCancel.demand_id, order_no: oCancel.order_no, pending: !!cr.pending },
      modify: { order_id: oMod.order_id, demand_id: oMod.demand_id, order_no: oMod.order_no, new_start_time: newStart, status: mod.status },
      at: Date.now(),
    };
    fs.writeFileSync(STAGE_FILE, JSON.stringify(stage, null, 2), 'utf8');
    console.log(`STAGE_READY cancel=${oCancel.order_no}(pending) modify=${oMod.order_no}(${mod.status}) new_start=${newStart}`);
  } catch (e) {
    try { await callCloud(mp, 'init-db', { action: 'force_set_env', env: 'prod', reason: 'a4-device-b error revert', confirm: true }, USER_OPENID); } catch (_) {}
    throw e;
  } finally { try { await mp.disconnect(); } catch (_) {} }
}

async function close() {
  const stage = JSON.parse(fs.readFileSync(STAGE_FILE, 'utf8'));
  const orderIds = [stage.cancel.order_id, stage.modify.order_id].filter(Boolean);
  const demandIds = [stage.cancel.demand_id, stage.modify.demand_id].filter(Boolean);
  const mp = await connect();
  try {
    const p = await callCloud(mp, 'init-db', { action: 'purge_test_data', confirm: 'PURGE', order_ids: orderIds, demand_ids: demandIds }, USER_OPENID);
    console.log('purge ok=' + p.ok + ' removed=' + JSON.stringify((p.raw || {}).removed || null));
    mustOk('force_set_env(prod)', await callCloud(mp, 'init-db', { action: 'force_set_env', env: 'prod', reason: 'a4-device-b close', confirm: true }, USER_OPENID));
    const qc = await callCloud(mp, 'init-db', { action: 'quick_check' }, USER_OPENID);
    const raw = qc.raw || {};
    const envNow = (raw.config && raw.config.env) || null;
    const gate = (raw.mock_gate && raw.mock_gate.env) || null;
    console.log(`READBACK env=${envNow} mock_gate=${gate}`);
    if (envNow !== 'prod' || gate !== 'prod') throw new Error('环境未切回 prod');
    try { fs.unlinkSync(STAGE_FILE); } catch (_) {}
    console.log('STAGE_CLOSED');
  } finally { try { await mp.disconnect(); } catch (_) {} }
}

const mode = process.argv[2];
(async () => {
  try {
    if (mode === 'open') await open();
    else if (mode === 'close') await close();
    else { console.log('usage: node tests/e2e/a4-device-modify.js open|close'); process.exit(1); }
    process.exit(0);
  } catch (e) {
    console.error('FATAL:', e.message);
    process.exit(1);
  }
})();
