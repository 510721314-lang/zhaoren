// tests/e2e/flow-tp3-regression.js
// TP-3 门禁⑤ 真机回归（2027-01-01）→ TP-4 后新常态复跑（2027-01-01）: 成都旧链路全流程 + 默认区域快照口径
// 基于 flow-full-chain.js 主链路骨架, TP-3 断言组(2027-01-01 TP-4 存量回填后升级为"默认区域已启用"口径):
//   A. 创建快照: 新单 5 字段 = region_default 快照(region_id='region_default'/city_code='成都'/org_id='ORG_PLATFORM_SELF'/
//      config_version=1/settlement_rule_version=1) + 费率拆分等价(fee=total×10%, rule v1 1000bp=全局 1000, 数学恒等)
//   B. 变更重算: change fee 发起→接受, 按订单快照(rule v1)重拆 total/fee/income
//   C. 补付闸门: extend_pay 返回 real_pay_disabled(real_pay_enabled=0, 注入点不可达=零行为变化)
//   D. 终态一致性: S8 时快照仍为 region_default 值、金额与变更后一致
//   E. 休眠链: update_item 墓碑 oa_legacy_retired(confirm fee 注入点入口已下线, 不可达)
// 用法: node tests/e2e/flow-tp3-regression.js  (需 DevTools 已配置, 见 check:devtools)
// 口径沿革: TP-3 时 region 未建→断言"全 null 恒全局"; TP-4 建 region_default(成都)+rule v1(1000bp=全局等价)后,
//       成都新单走区域路径但费率数学恒等, 存量单(无 settlement_rule_version)守卫恒全局零影响。
const automator = require('miniprogram-automator');
const fs = require('fs');
const path = require('path');
const { execTcbCommands } = require('../../scripts/tcb-exec');
const { PORT, startDevTools, waitForReady } = require('./devtools-launcher');

const USER_OPENID = 'oLDJ73Yz_Yy_6yN5MrxhVlFDTw9c';   // admin openid (test_openids + admin_openids)
const PARTNER_OPENID = 'test_partner_001';              // 测试耍伴 (test_openids)
const SCENE = 'W8';
const GLOBAL_FEE = 1000;   // admin_config.global.platform_fee_rate_fen (2027-01-01 云端实测)
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const LAST_IDS_FILE = path.join(__dirname, '.last-testdata.json');
function readLastIds() {
  try { const j = JSON.parse(fs.readFileSync(LAST_IDS_FILE, 'utf8')); return { order_ids: j.order_ids || [], demand_ids: j.demand_ids || [] }; } catch (_) { return { order_ids: [], demand_ids: [] }; }
}
function saveLastIds(ids) { try { fs.writeFileSync(LAST_IDS_FILE, JSON.stringify(ids), 'utf8'); } catch (_) {} }

// Extended JSON 数字解包(tcb nosql 3.8.5 回包: {$numberInt/$numberLong/$numberDouble})
function num(v) {
  if (v && typeof v === 'object') {
    const k = ['$numberInt', '$numberLong', '$numberDouble'].find((x) => x in v);
    if (k) return +v[k];
  }
  return v;
}

// DB 直读(单命令; 只读 find, 不写库) — R-11 允许范围内的只读核验
function dbFindDoc(col, filter) {
  const r = execTcbCommands([{ TableName: col, CommandType: 'COMMAND',
    Command: JSON.stringify({ find: col, filter, limit: 1 }) }]);
  if (r.status !== 0) throw new Error(`dbFind(${col}) fail: ${(r.stderr || r.stdout).slice(0, 150)}`);
  return ((r.parsed || [])[0]) || null;
}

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

function assertOk(step, r, extra) {
  if (!r.ok) throw new Error(`[${step}] ${r.code || ''} ${r.msg || ''}` + (r.raw ? ` | raw: ${JSON.stringify(r.raw).slice(0, 300)}` : ''));
  console.log(`  PASS [${step}]${extra ? ' ' + extra : ''}`);
  return r.data;
}
// 期望被拒的步骤(零行为变化断言)
function assertRejected(step, r, expectCode) {
  if (r.ok || r.code !== expectCode) {
    throw new Error(`[${step}] 期望 ok:false code=${expectCode}, 实际 ok:${r.ok} code=${r.code || '-'} msg=${r.msg || ''}`);
  }
  console.log(`  PASS [${step}] code=${expectCode} ✓`);
}

// TP-4 后核心断言: 默认区域快照 5 字段精确值 + 费率拆分等价(rule v1 1000bp = 全局 1000, 数学恒等)
// 注: dbFindDoc 直读云端可能返回 Extended JSON($numberInt 包装), 数值比较前归一化
function assertSnapshotRegionDefault(step, order, expectTotal) {
  const norm = (v) => (v && typeof v === 'object' && v.$numberInt !== undefined) ? Number(v.$numberInt)
    : (v && typeof v === 'object' && v.$numberLong !== undefined) ? Number(v.$numberLong) : v;
  const expectSnap = {
    region_id: 'region_default', city_code: '成都', org_id: 'ORG_PLATFORM_SELF',
    config_version: 1, settlement_rule_version: 1
  };
  const bad = Object.keys(expectSnap).filter((f) => norm(order[f]) !== expectSnap[f]);
  if (bad.length) throw new Error(`[${step}] 快照字段不符: ${bad.map((f) => `${f}=${JSON.stringify(order[f])} 期望 ${JSON.stringify(expectSnap[f])}`).join(', ')}`);
  const total = num(order.total_fen), fee = num(order.fee_fen), income = num(order.partner_income_fen);
  const expFee = Math.floor(total * GLOBAL_FEE / 10000); // rule v1 platform_fee_rate_bp=1000 与全局同刻度同值
  if (total !== expectTotal) throw new Error(`[${step}] total_fen=${total} 期望 ${expectTotal}`);
  if (fee !== expFee) throw new Error(`[${step}] fee_fen=${fee} 期望 ${expFee}(rule v1 ${GLOBAL_FEE}bp 等价拆分)`);
  if (income !== total - expFee) throw new Error(`[${step}] partner_income_fen=${income} 期望 ${total - expFee}`);
  console.log(`  PASS [${step}] region_default 快照5字段 ✓ fee/total=${fee}/${total}(rule v1 ${(GLOBAL_FEE / 100)}% 等价拆分) ✓`);
}

// 服务时间取 now+2h; 若落入 00:00-06:00 休息红线(publish_redline)则顺延至当日 06:30(深夜跑回归时防拦)
function nextServiceTime() {
  const t = Date.now() + 2 * 3600 * 1000;
  const d = new Date(t);
  if (d.getHours() < 6) d.setHours(6, 30, 0, 0);
  return d.getTime();
}

(async () => {
  let mp;
  let demandId = null;
  let orderId = null;
  try {
    console.log('=== TP-3/TP-4 真机回归: 成都旧链路全流程 + 默认区域快照口径(TP-4 后新常态) ===\n');

    console.log('[0] 启动 DevTools...');
    await startDevTools();
    mp = await automator.connect({ wsEndpoint: `ws://127.0.0.1:${PORT}` });
    if (!await waitForReady(mp, 30)) throw new Error('30s 内未编译完成');
    console.log('  OK: DevTools 就绪\n');

    console.log('[1] force_set_env → dev (mock_openid 放行)...');
    const envR = await callCloud(mp, 'init-db', { action: 'force_set_env', env: 'dev', reason: 'tp3-regression-20270101', confirm: true }, USER_OPENID);
    assertOk('force_set_env', envR, `from=${envR.raw && envR.raw.from} to=${envR.raw && envR.raw.to} 4h自动切回`);
    console.log('  等待 env 缓存过期(60s)...');
    await sleep(60000);

    console.log('[1.5] purge_test_data (点名清理上次残留)...');
    const lastIds = readLastIds();
    if (lastIds.order_ids.length || lastIds.demand_ids.length) {
      const purgePre = await callCloud(mp, 'init-db', {
        action: 'purge_test_data', confirm: 'PURGE', order_ids: lastIds.order_ids, demand_ids: lastIds.demand_ids,
      }, USER_OPENID);
      assertOk('purge_pre', purgePre);
      saveLastIds({ order_ids: [], demand_ids: [] });
    } else {
      console.log('  无残留清单, 跳过');
    }

    console.log('[1.7] 夹具自愈: partner 信用分低于接单门槛时经 admin-action 补足(留审计)...');
    {
      const ua = dbFindDoc('user_account', { openid: PARTNER_OPENID });
      const score = num(ua && ua.partner_credit_score);
      const cfgDoc = dbFindDoc('admin_config', { _id: 'global' });
      const gate = num(cfgDoc && cfgDoc.min_credit_take_order) || 600;
      const target = gate + 50;   // 补到门槛+50, 留余量
      if (score == null || score >= target) {
        console.log(`  信用分=${score} 门槛=${gate} → 无需修复`);
      } else {
        let need = target - score;
        let cur = score;
        while (need > 0) {
          const delta = Math.min(100, need);
          const adj = await callCloud(mp, 'admin-action', {
            action: 'user_credit_adjust', target_openid: PARTNER_OPENID,
            score_type: 'partner', delta, reason: 'tp3回归夹具自愈(信用分低于接单门槛)',
          }, USER_OPENID);
          cur += delta;
          assertOk(`user_credit_adjust(+${delta})`, adj, `→${cur}`);
          need -= delta;
        }
        console.log(`  信用分已补至 ≥${target}`);
      }
    }

    console.log('[2] simulate_realname (partner)...');
    assertOk('simulate_realname', await callCloud(mp, 'user-login', { action: 'simulate_realname' }, PARTNER_OPENID));

    console.log('[3] sign_disclaimer W8 (partner)...');
    assertOk('sign_disclaimer', await callCloud(mp, 'order-create', { action: 'sign_disclaimer', scene: SCENE }, PARTNER_OPENID));

    console.log('[4] publish demand (user, 成都/fixed 30元)...');
    const title = `tp3回归_${Date.now()}`;
    const pubR = await callCloud(mp, 'demand-publish', {
      action: 'publish', scene: SCENE, title,
      description: 'tp3真机回归测试',
      pricing_type: 'fixed', fixed_price_fen: 3000,
      content_options: ['排队代办'],
      start_time: nextServiceTime(), duration_h: 1,
      location: { name: '测试地点', address: '测试地点', latitude: 39.9042, longitude: 116.4074, city: '成都' },
      service_address: '测试地点',
      publish_location: { latitude: 39.9042, longitude: 116.4074 },
      project_attr: 'commercial', match_mode: 'broadcast',
      aa_tier: '0-50', aa_promise_checked: true, disclaimer_signed: true,
      headcount: 1, gender_pref: '不限',
      contact_phone: '13800000000', contact_phone_source: 'custom',
    }, USER_OPENID);
    const pubData = assertOk('publish', pubR);
    demandId = pubData && pubData._id;
    saveLastIds({ order_ids: [], demand_ids: [demandId] });   // 发布即登记(中断残留可点名清理)
    console.log(`  demand_id=${demandId}`);
    await sleep(2000);

    console.log('[5] create_from_take (partner)...');
    const takeR = await callCloud(mp, 'order-create', {
      action: 'create_from_take', demand_id: demandId,
      partner_location: { latitude: 39.9042, longitude: 116.4074, accuracy: 10 },
    }, PARTNER_OPENID);
    const takeData = assertOk('take', takeR);
    orderId = takeData && takeData.order_id;
    console.log(`  order_id=${orderId} status=${takeData && takeData.status}`);
    saveLastIds({ order_ids: [orderId], demand_ids: [demandId] });
    // ── TP-4 断言 A: 创建时区域快照(首写点, 默认区域口径) ──
    console.log('[A] TP-4 断言: 创建快照 region_default 5 字段 + rule v1 等价拆分...');
    await sleep(1500);
    const o1 = dbFindDoc('order_main', orderId.match(/^[0-9a-f]{32}$/) ? { _id: orderId } : { order_no: orderId });
    if (!o1) throw new Error('[A] order_main 未查到新单');
    assertSnapshotRegionDefault('A.创建快照', o1, 3000);

    // ── TP-3 断言 E: update_item 墓碑(confirm fee 注入点入口已下线=休眠链不可达) ──
    console.log('[E] TP-3 断言: update_item 墓碑 oa_legacy_retired...');
    const legacy = await callCloud(mp, 'order-action', { action: 'update_item', order_id: orderId, item: 'fee', value: 3500 }, USER_OPENID);
    assertRejected('E.休眠链墓碑', legacy, 'oa_legacy_retired');

    // ── TP-3 断言 B: change fee 发起(S1) → 接受 → 按快照(=全局)重拆 ──
    console.log('[6] change_apply fee=3500 (partner 发起, S1)...');
    const caR = await callCloud(mp, 'order-action', { action: 'change_apply', order_id: orderId, field: 'fee', value: 3500, reason: 'tp3回归变更' }, PARTNER_OPENID);
    assertOk('change_apply', caR);
    await sleep(1000);
    console.log('[7] change_respond accept (user)...');
    const crR = await callCloud(mp, 'order-action', { action: 'change_respond', order_id: orderId, decision: 'accept' }, USER_OPENID);
    assertOk('change_respond', crR, `field=fee → total 3000→3500`);
    await sleep(1500);
    const o2 = dbFindDoc('order_main', { _id: orderId });
    assertSnapshotRegionDefault('B.变更重算', o2, 3500);

    console.log('[8] confirm_all (partner)...');
    const c1R = await callCloud(mp, 'order-action', { action: 'confirm_all', order_id: orderId }, PARTNER_OPENID);
    assertOk('confirm_all(partner)', c1R, `confirmed=${c1R.data && c1R.data.confirmed_count}/8`);
    console.log('[9] confirm_all (user) → S0...');
    const c2R = await callCloud(mp, 'order-action', { action: 'confirm_all', order_id: orderId }, USER_OPENID);
    const c2Data = assertOk('confirm_all(user)', c2R, `status=${c2R.data && c2R.data.status}`);
    if (c2Data.status !== 'S0') throw new Error(`[confirm_all user] 期望 S0, 实际 ${c2Data.status}`);

    console.log('[10] mock_pay (user) → S2...');
    const payR = await callCloud(mp, 'payment-mock', { action: 'mock_pay', order_id: orderId, aa_promise_checked: true }, USER_OPENID);
    const payData = assertOk('mock_pay', payR, `status=${payR.data && payR.data.status}`);
    if (payData.status !== 'S2') throw new Error(`[mock_pay] 期望 S2, 实际 ${payData.status}`);

    // ── TP-3 断言 C: 加时补付闸门(real_pay_enabled=0, 注入点不可达=零行为变化) ──
    console.log('[C] TP-3 断言: extend_pay 闸门 real_pay_disabled...');
    const epR = await callCloud(mp, 'payment-mock', { action: 'extend_pay', order_id: orderId }, USER_OPENID);
    assertRejected('C.补付闸门', epR, 'real_pay_disabled');

    console.log('[11] start_apply (partner) → S2_6 / start_confirm (user) → S3...');
    const saR = await callCloud(mp, 'order-action', {
      action: 'start_apply', order_id: orderId,
      start_location: { latitude: 39.9042, longitude: 116.4074, accuracy: 10 },
      start_evidence: { photos: [{ file_id: 'cloud://e2e-mock-start-1.jpg' }, { file_id: 'cloud://e2e-mock-start-2.jpg' }] },
    }, PARTNER_OPENID);
    assertOk('start_apply', saR, `status=${saR.data && saR.data.status}`);
    const scR = await callCloud(mp, 'order-action', { action: 'start_confirm', order_id: orderId }, USER_OPENID);
    const scData = assertOk('start_confirm', scR, `status=${scR.data && scR.data.status}`);
    if (scData.status !== 'S3') throw new Error(`[start_confirm] 期望 S3, 实际 ${scData.status}`);

    console.log('[12] milestone_submit ×3 (partner)...');
    for (let i = 1; i <= 3; i++) {
      const msR = await callCloud(mp, 'order-action', { action: 'milestone_submit', order_id: orderId }, PARTNER_OPENID);
      const msData = assertOk(`milestone_${i}`, msR, `milestone=${msR.data && msR.data.milestone}`);
      if (msData.milestone !== i) throw new Error(`[milestone_${i}] 期望 ${i}, 实际 ${msData.milestone}`);
    }

    console.log('[13] finish_apply (partner) → S3_6 / finish_confirm (user) → S5...');
    const faR = await callCloud(mp, 'order-action', {
      action: 'finish_apply', order_id: orderId,
      finish_evidence: {
        photos: [{ file_id: 'cloud://e2e-mock-finish-1.jpg' }, { file_id: 'cloud://e2e-mock-finish-2.jpg' }],
        partner_location: { latitude: 39.9042, longitude: 116.4074, accuracy: 10 },
      },
    }, PARTNER_OPENID);
    assertOk('finish_apply', faR, `status=${faR.data && faR.data.status}`);
    const fcR = await callCloud(mp, 'order-action', { action: 'finish_confirm', order_id: orderId }, USER_OPENID);
    const fcData = assertOk('finish_confirm', fcR, `status=${fcR.data && fcR.data.status}`);
    if (fcData.status !== 'S5') throw new Error(`[finish_confirm] 期望 S5, 实际 ${fcData.status}`);

    console.log('[14] evaluation submit (user) → S8...');
    const evR = await callCloud(mp, 'evaluation-submit', { action: 'submit', order_id: orderId, star: 5, content: 'tp3真机回归测试评价' }, USER_OPENID);
    assertOk('evaluation', evR, `star=${evR.data && evR.data.star}`);

    // ── TP-4 断言 D: 终态一致性(快照仍为 region_default 值, 金额与变更后一致) ──
    console.log('[D] TP-4 断言: S8 终态快照/金额一致性...');
    await sleep(2000);
    const o3 = dbFindDoc('order_main', { _id: orderId });
    if (o3.status !== 'S8') throw new Error(`[D] 期望最终 S8, 实际 ${o3.status}`);
    assertSnapshotRegionDefault('D.终态一致性', o3, 3500);
    console.log(`  PASS [D] status=S8, milestone=3/3`);

    console.log('[15] purge_test_data (点名本次造单)...');
    const purgeR = await callCloud(mp, 'init-db', {
      action: 'purge_test_data', confirm: 'PURGE', order_ids: [orderId], demand_ids: [demandId],
    }, USER_OPENID);
    assertOk('purge', purgeR);
    saveLastIds({ order_ids: [], demand_ids: [] });

    console.log('[16] force_set_env → prod...');
    const prodR = await callCloud(mp, 'init-db', { action: 'force_set_env', env: 'prod', reason: 'tp3-regression done', confirm: true }, USER_OPENID);
    assertOk('force_set_env(prod)', prodR);

    console.log('\n=== TP-3/TP-4 全链路回归 ALL PASS ===');
    console.log('  成都旧链路: S1→(change fee 3500)→S0→S2→S2_6→S3→S3_6→S5→S8 全流转 ✓');
    console.log('  默认区域: region_default 快照 5 字段 + rule v1 费率等价拆分 + 变更/终态一致 + 补付闸门/休眠链不可达 ✓');
    process.exit(0);
  } catch (e) {
    console.error('\nFATAL:', e.message);
    if (mp) {
      try {
        await callCloud(mp, 'init-db', { action: 'force_set_env', env: 'prod', reason: 'tp3-regression-error-revert', confirm: true }, USER_OPENID);
        console.log('已切回 prod');
      } catch (_) { console.log('⚠ 切回 prod 失败(4h 自动切回兜底)'); }
    }
    process.exit(1);
  } finally {
    if (mp) { try { await mp.disconnect(); } catch (_) {} }
  }
})();
