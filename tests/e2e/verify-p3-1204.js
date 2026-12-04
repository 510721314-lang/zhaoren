// tests/e2e/verify-p3-1204.js
// v1.6.35 P3 两批修复回归（T-27.1）——Phase A：可脱离 DevTools 的纯逻辑真值断言
// 只覆盖能在 Node 中直接调用产品函数的异常路径；页面级/需真机项见报告。
// 失败即 process.exit(1)，禁止假通过。

const assert = require('assert');
const pv = require('../../miniprogram/utils/publish-validate.js');
const os = require('../../miniprogram/utils/order-submit.js');
const orderModal = require('../../miniprogram/utils/order-modal.js');

let pass = 0, fail = 0;
const results = [];
function check(name, fn) {
  try { fn(); pass++; results.push(`PASS  ${name}`); }
  catch (e) { fail++; results.push(`FAIL  ${name} :: ${e.message}`); }
}

// ── P3-05 publish-validate：代发字段 undefined 时 .trim() 不得抛 TypeError ──
check('P3-05 proxy 全空不抛错且返回正确提示', () => {
  const f = {
    scene_code: 'W1', content_options: ['x'], title: '帮忙取快递', description: '门口驿站取个件',
    service_date: '2026-12-10', service_time: '10:00', duration_hours: 1,
    location_name: '小区门口', service_address: '3栋1单元', project_attr: 'personal', aa_estimate: '0-50'
  };
  const ctx = {
    isEditMode: false, useAccountPhone: true, accountPhoneMasked: '138****0000',
    publishType: 'proxy', proxyName: undefined, proxyRelation: '其他',
    proxyRelationNote: undefined, proxyPhone: undefined, proxyAuthChecked: false
  };
  let errs;
  assert.doesNotThrow(() => { errs = pv.validatePublish(f, ctx); });
  assert(Array.isArray(errs), '应返回数组');
  assert(errs.includes('请填写被代发人姓名'), '缺姓名提示');
  assert(errs.includes('请填写关系补充说明（20 字内）'), '缺关系说明提示');
  assert(errs.includes('请填写被代发人电话'), '缺电话提示');
});

check('P3-05 proxy 字段正常时该段不误报', () => {
  const f = {
    scene_code: 'W1', content_options: ['x'], title: '帮忙取快递', description: '门口驿站取个件',
    service_date: '2026-12-10', service_time: '10:00', duration_hours: 1,
    location_name: '小区门口', service_address: '3栋1单元', project_attr: 'personal', aa_estimate: '0-50'
  };
  const ctx = {
    isEditMode: false, useAccountPhone: true, accountPhoneMasked: '138****0000',
    publishType: 'proxy', proxyName: '张三', proxyRelation: '家人',
    proxyRelationNote: '', proxyPhone: '13900000000', proxyAuthChecked: true
  };
  let errs;
  assert.doesNotThrow(() => { errs = pv.validatePublish(f, ctx); });
  assert(!errs.includes('请填写被代发人姓名'), '不该误报姓名');
  assert(!errs.includes('请填写被代发人电话'), '不该误报电话');
});

// ── P3-04 order-submit.onCancel：cancelTiers 缺失/越界不白屏，走默认规则文案 ──
function runOnCancel(pageData) {
  let captured = null;
  const page = { data: pageData, _modal: (o) => { captured = o; } };
  assert.doesNotThrow(() => os.onCancel(page), 'onCancel 不应抛错');
  assert(captured, '_modal 应被调用');
  return captured;
}

global.wx = { showToast() {}, showLoading() {}, hideLoading() {} };

check('P3-04 cancelTiers 缺失 → 不抛错且文案回落默认规则', () => {
  const cap = runOnCancel({ cancelTiers: undefined, currentCancelIdx: 0, order: { _id: 'o1' } });
  assert(cap.content.includes('默认规则'), '应含默认规则');
  assert(/退款0%/.test(cap.content), '应含退款0%');
  assert(!/undefined/.test(cap.content), '不得出现 undefined');
});

check('P3-04 cancelTiers 越界索引 → 不抛错', () => {
  const cap = runOnCancel({ cancelTiers: [{ label: '全额', rate: 1 }], currentCancelIdx: 5, order: { _id: 'o1' } });
  assert(cap.content.includes('默认规则'), '越界应回落默认规则');
  assert(!/undefined/.test(cap.content), '不得出现 undefined');
});

check('P3-04 cancelTiers 正常 → 文案显示梯度', () => {
  const cap = runOnCancel({ cancelTiers: [{ label: '全额', rate: 1 }], currentCancelIdx: 0, order: { _id: 'o1' } });
  assert(cap.content.includes('全额'), '应显示梯度标签');
  assert(/退款100%/.test(cap.content), '应显示退款比例');
});

// ── P3-03 order-modal 页级互斥锁：连点只弹一次，fail 后放锁可再弹 ──
check('P3-03 连续两次 _modal 只弹一次（互斥）', () => {
  let calls = 0, lastOpts = null;
  global.wx.showModal = (o) => { calls++; lastOpts = o; };
  const page = {};
  orderModal.showModal(page, { title: 'A', success: () => {} });
  orderModal.showModal(page, { title: 'B', success: () => {} });
  assert.strictEqual(calls, 1, '第二次应被互斥拦截，只弹一次');
  assert.strictEqual(page._acting, true, '弹窗期应持锁');
  // 模拟弹窗失败 → 放锁 → 可再次弹窗
  lastOpts.fail();
  assert.strictEqual(page._acting, false, 'fail 后应放锁');
  orderModal.showModal(page, { title: 'C', success: () => {} });
  assert.strictEqual(calls, 2, '放锁后可再次弹窗');
});

// ── P3-20 nearby-list.resetLoadMore：调 loadMore 前必须已复位 loading（否则被 loading 守卫拦截丢页）──
check('P3-20 resetLoadMore 调 loadMore 前已复位 loading 且页码归零', () => {
  const savedPage = global.Page;
  let pageOpts = null;
  global.Page = (o) => { pageOpts = o; };
  const nlPath = require.resolve('../../miniprogram/pages-v2/nearby-list/nearby-list.js');
  delete require.cache[nlPath];
  require(nlPath);
  global.Page = savedPage;
  assert(pageOpts && typeof pageOpts.resetLoadMore === 'function', '应捕获到 resetLoadMore');
  const ctx = {
    data: { loading: true, page: 3, hasMore: true, list: [{ _id: 'x' }] },
    __loadToken: 7,
    setData(p) { Object.assign(this.data, p); },
    loadMore() { this.__calledWithLoading = this.data.loading; }
  };
  pageOpts.resetLoadMore.call(ctx, null);
  assert.strictEqual(ctx.__calledWithLoading, false, '调 loadMore 时 loading 应为 false（修复点）');
  assert.strictEqual(ctx.data.page, 0, '页码应复位为 0');
  assert.strictEqual(ctx.data.loading, false, 'loading 应复位');
  assert.strictEqual(ctx.__loadToken, 8, '__loadToken 应 +1 丢弃在途旧请求');
});

console.log('\n===== Phase A 纯逻辑回归（P3-03 / P3-04 / P3-05 / P3-20）=====');
results.forEach((r) => console.log(r));
console.log(`\nSUMMARY: ${pass} PASS / ${fail} FAIL`);
process.exit(fail === 0 ? 0 : 1);
