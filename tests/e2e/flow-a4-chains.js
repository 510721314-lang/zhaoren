// tests/e2e/flow-a4-chains.js
// A4 订单状态机分链回归（成都试运营方案 §4-E）：支付 / 四确认 / 履约 / 改期 / 加时 / 取消协商 / SOS / 评价 / 退款
// 通道：DevTools 模拟器 AppService + mock_openid（env=dev），纯云函数调用链；UI 原生弹窗类动作不可自动化 → 标真机必验
// 用法：node tests/e2e/flow-a4-chains.js
// 前置：DevTools 已登录；admin_config.dev 开关由 init-db force_set_env 打开，脚本收尾强制切回 prod 并独立回读
const automator = require('miniprogram-automator');
const fs = require('fs');
const path = require('path');
const { PORT, startDevTools, waitForReady } = require('./devtools-launcher');

const USER_OPENID = 'oLDJ73Yz_Yy_6yN5MrxhVlFDTw9c';   // 需求方（admin 测试号，test_openids）
const PARTNER_OPENID = 'oLDJ73VEzT_UTK-HfQgiFRV2LPA4'; // 耍伴「松哥很忙」（approved、partner_credit 799、accept_scenes 含 W8；test_partner_001 partner_credit=500 低于接单门槛）
const SCENE = 'W8';
const ENV_WAIT_SEC = Number(process.env.ENV_WAIT_SEC || 300); // openid.js 进程缓存 5min，切换后须等过期
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const ARTIFACT_DIR = path.join(__dirname, 'artifacts');
const LAST_IDS_FILE = path.join(__dirname, '.last-testdata.json');
const RESULTS = [];
function record(chain, ok, detail, evidence) {
  RESULTS.push({ chain, ok, detail, evidence: evidence || null });
  console.log(`${ok ? '  PASS' : '  FAIL'} [${chain}] ${detail}`);
}

function readLastIds() {
  try { const j = JSON.parse(fs.readFileSync(LAST_IDS_FILE, 'utf8')); return { order_ids: j.order_ids || [], demand_ids: j.demand_ids || [] }; } catch (_) { return { order_ids: [], demand_ids: [] }; }
}
function saveLastIds(ids) { try { fs.writeFileSync(LAST_IDS_FILE, JSON.stringify(ids), 'utf8'); } catch (_) {} }

async function callCloud(mp, name, data, mockOpenid) {
  const payload = mockOpenid ? Object.assign({}, data, { mock_openid: mockOpenid }) : data;
  const r = await mp.evaluate(async (args) => {
    try {
      const res = await wx.cloud.callFunction({ name: args.name, data: args.data });
      const result = res.result || {};
      return { ok: !!result.ok, code: result.code, msg: result.msg || result.errMsg, data: result.data, raw: result };
    } catch (e) {
      return { ok: false, msg: e.message };
    }
  }, { name, data: payload });
  return r;
}

function fail(step, r) {
  throw new Error(`[${step}] ${r.code || ''} ${r.msg || ''} raw=${JSON.stringify(r.raw || {}).slice(0, 300)}`);
}
function mustOk(step, r) { if (!r.ok) fail(step, r); return r.data; }

// 北京时间「明天 HH:MM」的 epoch ms（云函数运行时为 UTC，故按 +8h 折算）
function nextDayAt(hour, minute) {
  const c = new Date(Date.now() + 8 * 3600000);
  return Date.UTC(c.getUTCFullYear(), c.getUTCMonth(), c.getUTCDate() + 1, hour, minute) - 8 * 3600000;
}

async function orderDetail(mp, orderId) {
  return mustOk('detail', await callCloud(mp, 'order-action', { action: 'detail', order_id: orderId }, USER_OPENID));
}

// 发布 → 接单 → 双方四确认 → 支付，返回 S2 订单
async function buildS2Order(mp, startTs, label) {
  const loc = { name: '测试地点', address: '测试地点', latitude: 39.9042, longitude: 116.4074, city: '成都' };
  const pub = mustOk('publish', await callCloud(mp, 'demand-publish', {
    action: 'publish', scene: SCENE, title: `A4链${label}${String(Date.now()).slice(-8)}`,
    description: 'A4 状态机分链回归', pricing_type: 'fixed', fixed_price_fen: 3000,
    content_options: ['排队代办'], start_time: startTs, duration_h: 1,
    location: loc, service_address: '测试地点',
    publish_location: { latitude: 39.9042, longitude: 116.4074 },
    project_attr: 'commercial', match_mode: 'broadcast',
    aa_tier: '0-50', aa_promise_checked: true, disclaimer_signed: true,
    headcount: 1, gender_pref: '不限',
    contact_phone: '13800000000', contact_phone_source: 'custom',
  }, USER_OPENID));
  const demandId = pub && pub._id;
  saveLastIds({ order_ids: readLastIds().order_ids, demand_ids: readLastIds().demand_ids.concat([demandId]) });
  await sleep(1500);

  const take = mustOk('take', await callCloud(mp, 'order-create', {
    action: 'create_from_take', demand_id: demandId,
    partner_location: { latitude: 39.9042, longitude: 116.4074, accuracy: 10 },
  }, PARTNER_OPENID));
  const orderId = take.order_id;
  saveLastIds({ order_ids: readLastIds().order_ids.concat([orderId]), demand_ids: readLastIds().demand_ids });

  const c1 = mustOk('confirm(partner)', await callCloud(mp, 'order-action', { action: 'confirm_all', order_id: orderId }, PARTNER_OPENID));
  if (Number(c1.confirmed_count) !== 4) throw new Error(`confirm(partner) 期望 4/8，实得 ${c1.confirmed_count}`);
  const c2 = mustOk('confirm(user)', await callCloud(mp, 'order-action', { action: 'confirm_all', order_id: orderId }, USER_OPENID));
  if (c2.status !== 'S0') throw new Error(`四确认完成后期望 S0，实得 ${c2.status}`);

  const pay = mustOk('mock_pay', await callCloud(mp, 'payment-mock', { action: 'mock_pay', order_id: orderId, aa_promise_checked: true }, USER_OPENID));
  if (pay.status !== 'S2') throw new Error(`支付后期望 S2，实得 ${pay.status}`);
  return { orderId, demandId };
}

(async () => {
  let mp;
  const startedAt = new Date();
  try {
    console.log('=== A4 订单状态机分链回归 ===\n');
    console.log('[0] 启动 DevTools...');
    await startDevTools();
    mp = await automator.connect({ wsEndpoint: `ws://127.0.0.1:${PORT}` });
    if (!await waitForReady(mp, 30)) throw new Error('30s 内编译未完成');
    console.log('  OK: DevTools 就绪\n');

    console.log('[1] force_set_env → dev ...');
    mustOk('force_set_env', await callCloud(mp, 'init-db', { action: 'force_set_env', env: 'dev', reason: 'a4-chains', confirm: true }, USER_OPENID));
    console.log(`  等待 env 进程缓存过期 ${ENV_WAIT_SEC}s ...`);
    await sleep(ENV_WAIT_SEC * 1000);

    console.log('[1.5] 点名清理上次残留 ...');
    const lastIds = readLastIds();
    if (lastIds.order_ids.length || lastIds.demand_ids.length) {
      mustOk('purge_pre', await callCloud(mp, 'init-db', {
        action: 'purge_test_data', confirm: 'PURGE', order_ids: lastIds.order_ids, demand_ids: lastIds.demand_ids,
      }, USER_OPENID));
      saveLastIds({ order_ids: [], demand_ids: [] });
    } else {
      console.log('  无残留，跳过');
    }

    console.log('[2] 耍伴实名 + W8 免责声明（已具备时幂等返回）...');
    const rnR = await callCloud(mp, 'user-login', { action: 'simulate_realname' }, PARTNER_OPENID);
    console.log(`  simulate_realname ok=${rnR.ok} code=${rnR.code || ''}`);
    const sdR = await callCloud(mp, 'order-create', { action: 'sign_disclaimer', scene: SCENE }, PARTNER_OPENID);
    console.log(`  sign_disclaimer ok=${sdR.ok} code=${sdR.code || ''}`);

    // ── O1：支付 / 四确认 / 改期 / 履约 / SOS / 加时 / 评价 ──
    const baseA = nextDayAt(15, 0);
    const newA = baseA + 2 * 3600000;
    console.log('\n[3] O1 造单 S2（含四确认+支付链路）...');
    const o1 = await buildS2Order(mp, baseA, 'O1');
    record('链1 S0→S2 支付', true, `order=${o1.orderId} 状态 S2`, { order_id: o1.orderId });
    record('链2 四确认', true, 'partner 4/8 + user 4/8 全齐后转 S0', null);

    console.log('[4] 链4a 改期：user 申请 → partner 确认 ...');
    const mod = mustOk('modify', await callCloud(mp, 'order-action', {
      action: 'modify', order_id: o1.orderId, new_start_time: newA,
      reason: '临时有事需调整服务时间', reason_type: 'time_conflict',
    }, USER_OPENID));
    if (mod.status !== 'S2_5') throw new Error(`改期申请后期望 S2_5，实得 ${mod.status}`);
    const modC = mustOk('modify_confirm', await callCloud(mp, 'order-action', { action: 'modify_confirm', order_id: o1.orderId }, PARTNER_OPENID));
    if (modC.status !== 'S2') throw new Error(`改期确认后期望 S2，实得 ${modC.status}`);
    const afterMod = await orderDetail(mp, o1.orderId);
    if (Number(afterMod.start_time) !== newA) throw new Error(`改期后 start_time 期望 ${newA}，实得 ${afterMod.start_time}`);
    record('链4a 改期', true, `S2→S2_5→S2，start_time 已更新为 ${new Date(newA).toISOString()}`, null);

    console.log('[5] 链3 S2→S3 履约 ...');
    mustOk('start_apply', await callCloud(mp, 'order-action', {
      action: 'start_apply', order_id: o1.orderId,
      start_location: { latitude: 39.9042, longitude: 116.4074, accuracy: 10 },
      start_evidence: { photos: [{ file_id: 'cloud://e2e-mock-start-1.jpg', kind: 'scene' }, { file_id: 'cloud://e2e-mock-start-2.jpg', kind: 'closeup' }] },
    }, PARTNER_OPENID));
    const sc = mustOk('start_confirm', await callCloud(mp, 'order-action', { action: 'start_confirm', order_id: o1.orderId }, USER_OPENID));
    if (sc.status !== 'S3') throw new Error(`确认开始后期望 S3，实得 ${sc.status}`);
    record('链3 S2→S3 履约', true, 'start_apply → start_confirm → S3', null);

    console.log('[6] 链6 SOS：sos → S3.5/help_flag → resolve → resume ...');
    const sos = mustOk('sos', await callCloud(mp, 'safety-report', {
      action: 'sos', order_id: o1.orderId, note: '',
      location: { latitude: 39.9042, longitude: 116.4074, accuracy: 10 },
    }, PARTNER_OPENID));
    if (!sos.report_id) throw new Error('sos 未返回 report_id');
    const dSos = await orderDetail(mp, o1.orderId);
    if (dSos.status !== 'S3.5' || !(dSos.safety && dSos.safety.help_flag)) {
      throw new Error(`SOS 后期望 S3.5 + help_flag，实得 status=${dSos.status} help_flag=${dSos.safety && dSos.safety.help_flag}`);
    }
    const rv = mustOk('resolve', await callCloud(mp, 'safety-report', { action: 'resolve', order_id: o1.orderId }, PARTNER_OPENID));
    if (rv.help_flag !== false) throw new Error('resolve 后 help_flag 未清');
    const rs = mustOk('resume_service', await callCloud(mp, 'order-action', { action: 'resume_service', order_id: o1.orderId }, USER_OPENID));
    if (rs.status !== 'S3') throw new Error(`恢复履约后期望 S3，实得 ${rs.status}`);
    record('链6 SOS', true, 'S3→S3.5（help_flag=true）→ resolve → resume_service → S3', { report_id: sos.report_id });

    console.log('[7] 链4b 加时：partner 申请 → user 确认 ...');
    mustOk('extend', await callCloud(mp, 'order-action', {
      action: 'extend', order_id: o1.orderId, add_hours: 1,
      reason: '现场服务耗时超出原预估，需要延长一小时完成', reason_type: 'content_adjust',
    }, PARTNER_OPENID));
    const ex = mustOk('extend_confirm', await callCloud(mp, 'order-action', { action: 'extend_confirm', order_id: o1.orderId }, USER_OPENID));
    if (Number(ex.duration_h) !== 2) throw new Error(`加时确认后期望 duration_h=2，实得 ${ex.duration_h}`);
    record('链4b 加时', true, 'add_hours=1 确认后 duration_h=2（加时暂不计费）', null);

    console.log('[8] 履约收尾：里程碑×3 → 完毕申请/确认 → 评价 ...');
    for (let i = 1; i <= 3; i++) {
      const ms = mustOk(`milestone_${i}`, await callCloud(mp, 'order-action', { action: 'milestone_submit', order_id: o1.orderId }, PARTNER_OPENID));
      if (Number(ms.milestone) !== i) throw new Error(`里程碑期望 ${i}，实得 ${ms.milestone}`);
    }
    const fa = mustOk('finish_apply', await callCloud(mp, 'order-action', {
      action: 'finish_apply', order_id: o1.orderId,
      finish_evidence: {
        photos: [{ file_id: 'cloud://e2e-mock-finish-1.jpg', kind: 'scene' }, { file_id: 'cloud://e2e-mock-finish-2.jpg', kind: 'closeup' }],
        partner_location: { latitude: 39.9042, longitude: 116.4074, accuracy: 10 },
      },
    }, PARTNER_OPENID));
    if (fa.status !== 'S3_6') throw new Error(`完毕申请后期望 S3_6，实得 ${fa.status}`);
    const fc = mustOk('finish_confirm', await callCloud(mp, 'order-action', { action: 'finish_confirm', order_id: o1.orderId }, USER_OPENID));
    if (fc.status !== 'S5') throw new Error(`确认完毕后期望 S5，实得 ${fc.status}`);
    mustOk('evaluation', await callCloud(mp, 'evaluation-submit', {
      action: 'submit', order_id: o1.orderId, star: 5, content: 'A4 分链回归评价',
    }, USER_OPENID));
    const dEnd = await orderDetail(mp, o1.orderId);
    if (dEnd.status !== 'S8') throw new Error(`评价后期望 S8，实得 ${dEnd.status}`);
    record('链5 履约完成→评价', true, 'S3→S3_6→S5→S8', { final_status: dEnd.status });

    // ── O2：取消协商 ──
    console.log('\n[9] 链5 取消协商：O2 造单 S2 → cancel_request → cancel_confirm ...');
    const o2 = await buildS2Order(mp, nextDayAt(18, 0), 'O2');
    const cr = mustOk('cancel_request', await callCloud(mp, 'order-action', { action: 'cancel_request', order_id: o2.orderId, reason: '行程变动' }, USER_OPENID));
    if (!cr.pending) throw new Error('cancel_request 未挂起');
    const dCr = await orderDetail(mp, o2.orderId);
    if (!(dCr.cancel_request && dCr.cancel_request.status === 'pending')) throw new Error('取消申请未落 pending');
    const cc = mustOk('cancel_confirm', await callCloud(mp, 'order-action', { action: 'cancel_confirm', order_id: o2.orderId }, PARTNER_OPENID));
    if (cc.status !== 'S7') throw new Error(`取消确认后期望 S7，实得 ${cc.status}`);
    record('链5 取消协商', true, 'S2 pending → 对方确认 → S7（梯度退款）', { order_id: o2.orderId });

    // ── O3：退款 ──
    console.log('\n[10] 链7 退款：O3 造单 S2 → mock_refund ...');
    const o3 = await buildS2Order(mp, nextDayAt(21, 0), 'O3');
    const rf = mustOk('mock_refund', await callCloud(mp, 'payment-mock', { action: 'mock_refund', order_id: o3.orderId }, USER_OPENID));
    if (rf.status !== 'S7') throw new Error(`退款后期望 S7，实得 ${rf.status}`);
    record('链7 退款', true, 'S2 → mock_refund → S7', { order_id: o3.orderId });

    // ── 清理 ──
    console.log('\n[11] 点名清理本次三单 ...');
    const all = readLastIds();
    const purgeR = await callCloud(mp, 'init-db', {
      action: 'purge_test_data', confirm: 'PURGE', order_ids: all.order_ids, demand_ids: all.demand_ids,
    }, USER_OPENID);
    if (!purgeR.ok) fail('purge', purgeR);
    const purge = purgeR.raw || {};
    console.log('  removed=' + JSON.stringify(purge.removed || null));
    saveLastIds({ order_ids: [], demand_ids: [] });

    console.log('[12] force_set_env → prod + 独立回读 ...');
    mustOk('force_set_env(prod)', await callCloud(mp, 'init-db', { action: 'force_set_env', env: 'prod', reason: 'a4-chains done', confirm: true }, USER_OPENID));
    const qc = mustOk('quick_check', await callCloud(mp, 'init-db', { action: 'quick_check' }, USER_OPENID));
    const envNow = (qc.config && qc.config.env) || null;
    const gateEnv = (qc.mock_gate && qc.mock_gate.env) || null;
    console.log(`  回读 env=${envNow} mock_gate=${gateEnv}`);
    if (envNow !== 'prod' || gateEnv !== 'prod') throw new Error(`环境未切回 prod：env=${envNow} mock_gate=${gateEnv}`);
    record('收尾环境', true, `env=${envNow} / mock_gate=${gateEnv}（已切回 prod）`, null);

    await writeArtifact();
    const failed = RESULTS.filter((x) => !x.ok).length;
    console.log(`\n=== SUMMARY total=${RESULTS.length} pass=${RESULTS.length - failed} fail=${failed} ===`);
    process.exit(failed ? 1 : 0);
  } catch (e) {
    console.error('FATAL:', e.message);
    record('异常中断', false, e.message, null);
    if (mp) {
      try {
        await callCloud(mp, 'init-db', { action: 'force_set_env', env: 'prod', reason: 'a4-chains error revert', confirm: true }, USER_OPENID);
        console.log('已尝试切回 prod（须独立回读确认）');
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
      const f = path.join(ARTIFACT_DIR, `a4-chains-${startedAt.toISOString().replace(/[:.]/g, '-')}.json`);
      fs.writeFileSync(f, JSON.stringify({ started_at: startedAt.toISOString(), results: RESULTS, last_ids: readLastIds() }, null, 2), 'utf8');
      console.log('artifact: ' + f);
    } catch (_) {}
  }
})();
