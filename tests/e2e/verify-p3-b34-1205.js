// tests/e2e/verify-p3-b34-1205.js
// P3 第三/四批逻辑层自动化验证（不依赖 DevTools）。真机物理操作仍需人工。
const assert = require('assert');
const fs = require('fs');
const path = require('path');

let pass = 0, fail = 0; const res = [];
function check(n, fn) { try { fn(); pass++; res.push('PASS ' + n); } catch (e) { fail++; res.push('FAIL ' + n + ' :: ' + e.message); } }

// 全局桩
global.wx = { getStorageSync: () => null, setStorageSync: () => {}, removeStorageSync: () => {}, showToast: () => {}, showLoading: () => {}, hideLoading: () => {}, getSystemInfoSync: () => ({}), navigateTo: () => {}, switchTab: () => {}, redirectTo: () => {}, navigateBack: () => {}, vibrateShort: () => {}, getSetting: () => ({}) };
global.getApp = () => ({ cloudCall: () => Promise.resolve({ ok: true, data: {} }), globalData: {} });

const realSI = global.setInterval, realCI = global.clearInterval, realST = global.setTimeout, realCT = global.clearTimeout;
function fakeIntervals() { global.setInterval = () => ({ id: Math.random(), __cleared: false }); global.clearInterval = (t) => { if (t) t.__cleared = true; }; }
function fakeTimeouts() { global.setTimeout = () => ({ id: Math.random(), __cleared: false }); global.clearTimeout = (t) => { if (t) t.__cleared = true; }; }
function restoreTimers() { global.setInterval = realSI; global.clearInterval = realCI; global.setTimeout = realST; global.clearTimeout = realCT; }
function load(rel) { const p = require.resolve(path.join('../../miniprogram', rel)); delete require.cache[p]; let opts = null; const sp = global.Page; global.Page = (o) => { opts = o; }; require(p); global.Page = sp; if (!opts) throw new Error('Page() 未捕获'); return opts; }

// P3-12 normalizeStatus 行为 + chat 调用点
check('P3-12 normalizeStatus 点号→下划线', () => {
  const { normalizeStatus } = require('../../miniprogram/config/enums.js');
  assert.strictEqual(normalizeStatus('S3.5'), 'S3_5');
  assert.strictEqual(normalizeStatus('S10.5'), 'S10_5');
  assert.strictEqual(normalizeStatus('S2'), 'S2');
});
check('P3-12 chat 两处 status 已归一', () => {
  const src = fs.readFileSync(path.join(__dirname, '../../miniprogram/pages-v2/chat/chat.js'), 'utf8');
  assert(/orderStatus:\s*normalizeStatus\(d\.status\)/.test(src), 'fetchData 未归一');
  assert(/normalizeStatus\(r\.data\.status\)/.test(src), 'refreshConfirmation 未归一');
});

// P3-02 pay.onShow 首次跳过, 之后 reload
check('P3-02 pay onShow 首次跳过/再次 reload', () => {
  const opts = load('pages-v2/pay/pay.js');
  const ctx = { data: {}, setData(p) { Object.assign(this.data, p); }, __reloaded: 0, reload() { this.__reloaded++; } };
  ctx.__skipNextShow = true; opts.onShow.call(ctx);
  assert.strictEqual(ctx.__reloaded, 0, '首次应跳过');
  opts.onShow.call(ctx);
  assert.strictEqual(ctx.__reloaded, 1, '二次应 reload');
});

// P3-06 chat scrollBottom 跟踪 + onHide 清频控
check('P3-06 scrollBottom 复用单一定时器 + onHide 清频控', () => {
  const opts = load('pages-v2/chat/chat.js');
  fakeTimeouts();
  try {
    const ctx = { data: { messages: [{ _id: 'm1' }] }, setData(p) { Object.assign(this.data, p); } };
    opts.scrollBottom.call(ctx); const t1 = ctx.__scrollTimer;
    opts.scrollBottom.call(ctx);
    assert(t1 && t1.__cleared, '第二次应清理旧 scroll 定时器');
    assert(ctx.__scrollTimer !== t1, '应生成新定时器');
  } finally { restoreTimers(); }
  const ctx2 = { stopPolling() { this.__stop = true; }, clearRateTimer() { this.__rate = true; } };
  opts.onHide.call(ctx2);
  assert(ctx2.__stop && ctx2.__rate, 'onHide 应 stopPolling + clearRateTimer');
});

// P3-13 safety startTimers 幂等
check('P3-13 startTimers 二次调用清理旧 A1/A3 定时器', () => {
  const opts = load('pages-v2/pkg-low/safety/safety.js');
  fakeIntervals();
  try {
    const ctx = { data: { checkinStartedAt: Date.now(), nextCheckinSec: 10 }, setData() {} };
    opts.startTimers.call(ctx); const e1 = ctx._elapsedTimer, c1 = ctx._checkinTimer;
    opts.startTimers.call(ctx);
    assert(e1.__cleared && c1.__cleared, '旧 elapsed/checkin 应被清');
    assert(ctx._elapsedTimer !== e1, 'elapsed 应重建');
    assert(ctx._checkinTimer !== c1, 'checkin 应重建');
  } finally { restoreTimers(); }
});

// P3-17 service onShow 非首次刷新
check('P3-17 service onShow 非首次 fetchList(activeChip)', () => {
  const opts = load('pages-v2/service/service.js');
  const mk = (skip) => ({ data: { activeChip: 'all' }, __skipNextShow: skip, __fetched: undefined, setData() {}, getSearchPhStyle() { return ''; }, getTabBar() { return { setData() {} }; }, fetchList(c) { this.__fetched = c; } });
  const c1 = mk(false); opts.onShow.call(c1);
  assert.strictEqual(c1.__fetched, 'all', '非首次应 fetchList');
  const c2 = mk(true); opts.onShow.call(c2);
  assert.strictEqual(c2.__fetched, undefined, '首次应跳过');
});

console.log('\n===== P3 第三/四批 逻辑层自动化 =====');
res.forEach(r => console.log(r));
console.log(`\nSUMMARY: ${pass} PASS / ${fail} FAIL`);
process.exit(fail === 0 ? 0 : 1);
