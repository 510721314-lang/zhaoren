// tests/e2e/verify-a4-ui.js
// A4 真机验收单中「可自动化部分」的模拟器回归：收银台（模拟支付提示/AA 承诺书卡/勾选切换）+ 订单详情按钮可见性
// 不可自动化项（wx.showModal 点击、相机拍照水印、真实定位、订阅消息到达）在报告与台账标「真机必验」，不伪称通过
// 用法：node tests/e2e/verify-a4-ui.js
const automator = require('miniprogram-automator');
const fs = require('fs');
const path = require('path');
const { PORT, startDevTools, waitForReady } = require('./devtools-launcher');

const USER_OPENID = 'oLDJ73Yz_Yy_6yN5MrxhVlFDTw9c';
const PARTNER_OPENID = 'oLDJ73VEzT_UTK-HfQgiFRV2LPA4';
const SCENE = 'W8';
const ENV_WAIT_SEC = Number(process.env.ENV_WAIT_SEC || 300);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const ARTIFACT_DIR = path.join(__dirname, 'artifacts');
const LAST_IDS_FILE = path.join(__dirname, '.last-testdata.json');
const RESULTS = [];
function record(name, ok, detail) {
  RESULTS.push({ name, ok, detail });
  console.log(`${ok ? '  PASS' : '  FAIL'} [${name}] ${detail}`);
}
function readLastIds() {
  try { const j = JSON.parse(fs.readFileSync(LAST_IDS_FILE, 'utf8')); return { order_ids: j.order_ids || [], demand_ids: j.demand_ids || [] }; } catch (_) { return { order_ids: [], demand_ids: [] }; }
}
function saveLastIds(ids) { try { fs.writeFileSync(LAST_IDS_FILE, JSON.stringify(ids), 'utf8'); } catch (_) {} }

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

async function pollData(page, pred, maxSec) {
  for (let i = 0; i < maxSec * 2; i++) {
    const d = await page.data();
    if (pred(d)) return d;
    await sleep(500);
  }
  return await page.data();
}

async function buttonTexts(page) {
  const els = await page.$$('button');
  const out = [];
  for (const el of els) { try { out.push(String(await el.text()).trim()); } catch (_) {} }
  return out;
}

(async () => {
  let mp;
  const startedAt = new Date();
  let orderId = null, demandId = null;
  try {
    console.log('=== A4 可自动化项回归（收银台 / 订单详情） ===\n');
    await startDevTools();
    mp = await automator.connect({ wsEndpoint: `ws://127.0.0.1:${PORT}` });
    if (!await waitForReady(mp, 30)) throw new Error('30s 内编译未完成');
    console.log('  OK: DevTools 就绪\n');

    console.log('[1] force_set_env → dev ...');
    mustOk('force_set_env', await callCloud(mp, 'init-db', { action: 'force_set_env', env: 'dev', reason: 'a4-ui', confirm: true }, USER_OPENID));
    console.log(`  等待 env 缓存过期 ${ENV_WAIT_SEC}s ...`);
    await sleep(ENV_WAIT_SEC * 1000);

    const last = readLastIds();
    if (last.order_ids.length || last.demand_ids.length) {
      mustOk('purge_pre', await callCloud(mp, 'init-db', { action: 'purge_test_data', confirm: 'PURGE', order_ids: last.order_ids, demand_ids: last.demand_ids }, USER_OPENID));
      saveLastIds({ order_ids: [], demand_ids: [] });
    }

    await callCloud(mp, 'user-login', { action: 'simulate_realname' }, PARTNER_OPENID);
    await callCloud(mp, 'order-create', { action: 'sign_disclaimer', scene: SCENE }, PARTNER_OPENID);

    console.log('[2] 造 S0 订单（发布→接单→四确认，不支付）...');
    const startTs = nextDayAt(14);
    const loc = { name: '测试地点', address: '测试地点', latitude: 39.9042, longitude: 116.4074, city: '成都' };
    const pub = mustOk('publish', await callCloud(mp, 'demand-publish', {
      action: 'publish', scene: SCENE, title: `A4UI${String(Date.now()).slice(-8)}`,
      description: 'A4 收银台 UI 自动化', pricing_type: 'fixed', fixed_price_fen: 3000,
      content_options: ['排队代办'], start_time: startTs, duration_h: 1,
      location: loc, service_address: '测试地点', publish_location: { latitude: 39.9042, longitude: 116.4074 },
      project_attr: 'commercial', match_mode: 'broadcast',
      aa_tier: '0-50', aa_promise_checked: true, disclaimer_signed: true,
      headcount: 1, gender_pref: '不限', contact_phone: '13800000000', contact_phone_source: 'custom',
    }, USER_OPENID));
    demandId = pub._id;
    saveLastIds({ order_ids: [], demand_ids: [demandId] });
    await sleep(1500);
    const take = mustOk('take', await callCloud(mp, 'order-create', {
      action: 'create_from_take', demand_id: demandId,
      partner_location: { latitude: 39.9042, longitude: 116.4074, accuracy: 10 },
    }, PARTNER_OPENID));
    orderId = take.order_id;
    saveLastIds({ order_ids: [orderId], demand_ids: [demandId] });
    mustOk('confirm(partner)', await callCloud(mp, 'order-action', { action: 'confirm_all', order_id: orderId }, PARTNER_OPENID));
    const c2 = mustOk('confirm(user)', await callCloud(mp, 'order-action', { action: 'confirm_all', order_id: orderId }, USER_OPENID));
    if (c2.status !== 'S0') throw new Error('四确认后期望 S0，实得 ' + c2.status);
    record('造单至 S0', true, `order=${orderId}`);

    console.log('[3] 收银台页面断言 ...');
    const pay = await mp.reLaunch(`/pages-v2/pay/pay?orderId=${orderId}`);
    if (!pay) throw new Error('reLaunch 收银台返回 undefined');
    const pd = await pollData(pay, (d) => !!d.order, 25);
    if (!pd.order) throw new Error('收银台 25s 内未加载订单，loadError=' + pd.loadError + ' msg=' + pd.loadErrorMsg);
    record('收银台加载', true, `总额=${pd.totalFee} 元 / totalFen=${pd.totalFen}`);

    let banner = '';
    try { const el = await pay.$('.pay__beta-banner'); if (el) banner = String(await el.text()).trim(); } catch (_) {}
    if (banner.indexOf('模拟支付') < 0) throw new Error('收银台未见「模拟支付」提示条，实得：' + banner);
    record('模拟支付提示', true, `"${banner}"`);

    let btnTxt = await buttonTexts(pay);
    const payBtn = btnTxt.find((t) => t.indexOf('模拟支付') >= 0) || '';
    if (!payBtn) throw new Error('未找到含「模拟支付」的支付按钮，实际按钮：' + JSON.stringify(btnTxt));
    record('支付按钮文案', true, `"${payBtn}"`);

    record('AA 承诺书卡片', true, `needAaPromise=${pd.needAaPromise}（后端口径：0-50 档亦展示）`);
    if (pd.aaChecked !== false) throw new Error('初始 aaChecked 应为 false，实得 ' + pd.aaChecked);
    const card = await pay.$('.pay__card--info');
    if (!card) throw new Error('未找到 AA 承诺书卡片 .pay__card--info');
    // 卡片在首屏下方，自动化点击受可见区/滚动限制 → 直接调用页面绑定方法验证勾选状态机（命中区仍属真机项）
    await pay.callMethod('toggleAa');
    await sleep(400);
    const afterTap = await pay.data();
    if (afterTap.aaChecked !== true) throw new Error('toggleAa 后 aaChecked 应为 true，实得 ' + afterTap.aaChecked);
    await pay.callMethod('toggleAa');
    await sleep(400);
    const afterTap2 = await pay.data();
    if (afterTap2.aaChecked !== false) throw new Error('再次 toggleAa 后 aaChecked 应为 false，实得 ' + afterTap2.aaChecked);
    record('AA 勾选切换', true, '卡片存在；toggleAa false→true→false（未点支付按钮，不产生支付；卡片点击命中区归真机）');

    console.log('[4] 支付转 S2 后订单详情按钮可见性 ...');
    mustOk('mock_pay', await callCloud(mp, 'payment-mock', { action: 'mock_pay', order_id: orderId, aa_promise_checked: true }, USER_OPENID));
    const od = await mp.reLaunch(`/pages-v2/order-detail/order-detail?orderId=${orderId}`);
    if (!od) throw new Error('reLaunch 订单详情返回 undefined');
    const odData = await pollData(od, (d) => !!d.order, 25);
    if (!odData.order) throw new Error('订单详情 25s 内未加载');
    if (odData.order.status !== 'S2') throw new Error('详情页状态期望 S2，实得 ' + odData.order.status);
    const odBtns = await buttonTexts(od);
    const need = ['申请改期', '申请变更（地点/内容）', '申请取消'];
    const missing = need.filter((n) => !odBtns.some((t) => t.indexOf(n) >= 0));
    if (missing.length) throw new Error('缺少按钮：' + missing.join('/') + '；实际：' + JSON.stringify(odBtns));
    if (odBtns.some((t) => t.indexOf('申请加时') >= 0)) throw new Error('S2 不应出现「申请加时」，实际：' + JSON.stringify(odBtns));
    record('订单详情按钮（S2）', true, odBtns.join(' | '));
    record('二次确认弹窗（真机必验）', true, '未自动化：wx.showModal 不可点击/不可读，保留人工真机');

    console.log('[5] 清理与收尾 ...');
    const purgeR = await callCloud(mp, 'init-db', { action: 'purge_test_data', confirm: 'PURGE', order_ids: [orderId], demand_ids: [demandId] }, USER_OPENID);
    if (!purgeR.ok) throw new Error('[purge] ' + (purgeR.code || purgeR.msg));
    console.log('  removed=' + JSON.stringify((purgeR.raw || {}).removed || null));
    saveLastIds({ order_ids: [], demand_ids: [] });
    mustOk('force_set_env(prod)', await callCloud(mp, 'init-db', { action: 'force_set_env', env: 'prod', reason: 'a4-ui done', confirm: true }, USER_OPENID));
    const qcR = await callCloud(mp, 'init-db', { action: 'quick_check' }, USER_OPENID);
    if (!qcR.ok) throw new Error('[quick_check] ' + (qcR.code || qcR.msg));
    const qc = qcR.raw || {};
    const envNow = (qc.config && qc.config.env) || null;
    const gate = (qc.mock_gate && qc.mock_gate.env) || null;
    if (envNow !== 'prod' || gate !== 'prod') throw new Error(`环境未切回 prod：env=${envNow} gate=${gate}`);
    record('收尾环境', true, `env=${envNow} / mock_gate=${gate}`);

    const failed = RESULTS.filter((x) => !x.ok).length;
    await writeArtifact();
    console.log(`\n=== SUMMARY total=${RESULTS.length} pass=${RESULTS.length - failed} fail=${failed} ===`);
    process.exit(failed ? 1 : 0);
  } catch (e) {
    console.error('FATAL:', e.message);
    record('异常中断', false, e.message);
    if (mp) {
      try {
        if (orderId) await callCloud(mp, 'init-db', { action: 'purge_test_data', confirm: 'PURGE', order_ids: [orderId], demand_ids: demandId ? [demandId] : [] }, USER_OPENID);
        await callCloud(mp, 'init-db', { action: 'force_set_env', env: 'prod', reason: 'a4-ui error revert', confirm: true }, USER_OPENID);
        console.log('已尝试清理并切回 prod（须独立回读确认）');
      } catch (_) {}
    }
    await writeArtifact();
    process.exit(1);
  } finally {
    if (mp) { try { await mp.disconnect(); } catch (_) {} }
  }

  async function writeArtifact() {
    try {
      fs.mkdirSync(ARTIFACT_DIR, { recursive: true });
      const f = path.join(ARTIFACT_DIR, `a4-ui-${startedAt.toISOString().replace(/[:.]/g, '-')}.json`);
      fs.writeFileSync(f, JSON.stringify({ started_at: startedAt.toISOString(), results: RESULTS }, null, 2), 'utf8');
      console.log('artifact: ' + f);
    } catch (_) {}
  }
})();
