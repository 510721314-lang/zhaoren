// tests/e2e/verify-p3-1204-ui.js
// v1.6.35 P3 两批修复回归（T-27.1）——Phase B：模拟器页面级正常路径不回归
// 只做页面可打开 + 关键字段断言；异常路径（接口失败/跳转失败）需真机，见报告。
const automator = require('miniprogram-automator');
const { PORT, startDevTools, waitForReady } = require('./devtools-launcher');

function withTimeout(promise, ms, label) {
  return Promise.race([
    promise,
    new Promise((_, reject) => setTimeout(() => reject(new Error(`timeout ${ms}ms: ${label}`)), ms))
  ]);
}

async function waitLoaded(page, key, ms) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    const d = await page.data();
    if (d && d[key] === false) return d;
    await new Promise(r => setTimeout(r, 500));
  }
  return await page.data();
}

const results = [];
let pass = 0, fail = 0;
function ok(name, cond, detail) {
  if (cond) { pass++; results.push(`PASS  ${name}${detail ? ' :: ' + detail : ''}`); }
  else { fail++; results.push(`FAIL  ${name}${detail ? ' :: ' + detail : ''}`); }
}

(async () => {
  let mp;
  try {
    await startDevTools();
    try {
      mp = await automator.connect({ wsEndpoint: `ws://127.0.0.1:${PORT}` });
    } catch (e) {
      console.error(`FAIL: 无法连接自动化端口 ${PORT}: ${e.message}`);
      process.exit(1);
    }
    if (!await waitForReady(mp, 30)) {
      console.error('FAIL: 30s 内项目未编译完成');
      process.exit(1);
    }
    console.log('已连接，开始页面回归 ...\n');

    // P3-16 登录页加载
    try {
      const p = await withTimeout(mp.reLaunch('/pages-v2/login/login'), 15000, 'login');
      const d = await withTimeout(p.data(), 10000, 'login.data');
      ok('P3-16 登录页可加载且含 age 字段', typeof d.age !== 'undefined', `age=${JSON.stringify(d.age)}`);
    } catch (e) { ok('P3-16 登录页可加载', false, e.message.slice(0, 80)); }

    // P3-01 我的需求列表加载
    try {
      const p = await withTimeout(mp.reLaunch('/pages-v2/my-demands/my-demands'), 15000, 'my-demands');
      const d = await waitLoaded(p, 'loading', 8000);
      ok('P3-01 我的需求加载完成且 list 为数组', Array.isArray(d.list), `len=${(d.list || []).length} loaded=${d.loaded}`);
    } catch (e) { ok('P3-01 我的需求页可加载', false, e.message.slice(0, 80)); }

    // P3-20 附近列表初始态
    try {
      const p = await withTimeout(mp.reLaunch('/pages-v2/nearby-list/nearby-list'), 15000, 'nearby-list');
      const d = await p.data();
      ok('P3-20 附近列表初始 page=0 且 list 为数组', d.page === 0 && Array.isArray(d.list), `page=${d.page} len=${(d.list || []).length}`);
    } catch (e) { ok('P3-20 附近列表页可加载', false, e.message.slice(0, 80)); }

    // P3-18 资料编辑回显（非耍伴身份可能被门禁拦，仅断言不崩 + 数组字段存在）
    try {
      const p = await withTimeout(mp.reLaunch('/pages-v2/pkg-low/partner-profile-edit/partner-profile-edit'), 15000, 'profile-edit');
      const d = await p.data();
      ok('P3-18 资料编辑页可加载且回显字段为数组', Array.isArray(d.qualTitles) && Array.isArray(d.honTitles), `qual=${(d.qualTitles || []).length} hon=${(d.honTitles || []).length}`);
    } catch (e) { ok('P3-18 资料编辑页可加载', false, e.message.slice(0, 80)); }

    // P3-08 发布页初始 publishing=false
    try {
      const p = await withTimeout(mp.reLaunch('/pages-v2/publish/publish'), 15000, 'publish');
      const d = await p.data();
      ok('P3-08 发布页初始 publishing=false', d.publishing === false, `publishing=${d.publishing}`);
    } catch (e) { ok('P3-08 发布页可加载', false, e.message.slice(0, 80)); }

    // P3-09 需求详情可打开（假 id）
    try {
      const p = await withTimeout(mp.reLaunch('/pages-v2/demand-detail/demand-detail?id=test'), 15000, 'demand-detail');
      ok('P3-09 需求详情页可打开不崩', !!p && typeof p.path === 'string', `path=${p && p.path}`);
    } catch (e) { ok('P3-09 需求详情页可打开', false, e.message.slice(0, 80)); }

    // P3-03 订单详情可打开（假 id，弹窗互斥逻辑已由 Phase A 真值覆盖）
    try {
      const p = await withTimeout(mp.reLaunch('/pages-v2/order-detail/order-detail?id=test'), 15000, 'order-detail');
      ok('P3-03 订单详情页可打开不崩', !!p && typeof p.path === 'string', `path=${p && p.path}`);
    } catch (e) { ok('P3-03 订单详情页可打开', false, e.message.slice(0, 80)); }

  } catch (e) {
    console.error('FATAL:', e.message);
    fail++;
  } finally {
    if (mp) { try { await mp.disconnect(); } catch (_) {} }
  }

  console.log('\n===== Phase B 模拟器页面回归 =====');
  results.forEach(r => console.log(r));
  console.log(`\nSUMMARY: ${pass} PASS / ${fail} FAIL`);
  process.exit(fail === 0 ? 0 : 1);
})();
