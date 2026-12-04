// tests/e2e/verify-p3-1204-fault.js
// v1.6.35 P3 修复回归（T-27.1）——Phase C：异常分支补充验证
// [RUN] 运行时故障注入（patch utils/cloud.js 的 callCloud，真实调用页面方法）
// [STATIC] 静态契约断言（仅证明修复代码在，非运行时行为，单独标注不作"已验证"依据）
const assert = require('assert');
const fs = require('fs');
const path = require('path');

let pass = 0, fail = 0;
const results = [];
function check(name, fn) {
  try { fn(); pass++; results.push(`PASS  ${name}`); }
  catch (e) { fail++; results.push(`FAIL  ${name} :: ${e.message}`); }
}
const unhandled = [];
process.on('unhandledRejection', (e) => { unhandled.push(String(e && e.message || e)); });

// 统一的云端调用桩（在 require 页面之前设置，页面加载时解构取值）
const cloudPath = require.resolve('../../miniprogram/utils/cloud.js');
const cloudMod = require(cloudPath);

function loadPage(relPath) {
  const p = require.resolve(path.join('../../miniprogram', relPath));
  delete require.cache[p];
  let opts = null;
  const savedPage = global.Page;
  global.Page = (o) => { opts = o; };
  require(p);
  global.Page = savedPage;
  return opts;
}
const tick = () => new Promise(r => setTimeout(r, 20));

(async () => {

  // ── [RUN] P3-01 my-demands.loadList：接口失败不得把列表清空/标 loaded ──
  {
    cloudMod.callCloud = () => Promise.resolve({ ok: false, msg: 'network' }); // 注入失败
    const opts = loadPage('pages-v2/my-demands/my-demands.js');
    const ctx = {
      data: { list: [{ _id: 'keep' }], loading: false, loaded: false },
      setData(patch) { Object.assign(this.data, patch); }
    };
    let threw = false;
    try { opts.loadList.call(ctx, null); } catch (e) { threw = true; }
    await tick();
    check('[RUN] P3-01 接口失败不清空列表/不标 loaded', () => {
      assert.strictEqual(threw, false, 'loadList 不应抛错');
      assert.strictEqual(ctx.data.loading, false, 'loading 应复位');
      assert.strictEqual(ctx.data.loaded, false, '失败不得把 loaded 置 true（否则误判空列表）');
      assert.strictEqual(ctx.data.list.length, 1, '原列表不得被清空');
      assert.strictEqual(ctx.data.list[0]._id, 'keep', '列表内容应保留');
    });
  }

  // ── [RUN] P3-16 login.peekExistingUser：found=true 但 user 缺失不得抛错/设 age ──
  {
    cloudMod.callCloud = () => Promise.resolve({ ok: true, data: { found: true } }); // 注入 user 缺失
    const opts = loadPage('pages-v2/login/login.js');
    const ctx = { data: { age: null }, setData(patch) { Object.assign(this.data, patch); } };
    let threw = false;
    try { opts.peekExistingUser.call(ctx); } catch (e) { threw = true; }
    await tick();
    check('[RUN] P3-16 user 缺失不抛错且不设 age', () => {
      assert.strictEqual(threw, false, 'peekExistingUser 不应抛错');
      assert.strictEqual(ctx.data.age, null, 'age 应保持 null');
      assert.strictEqual(unhandled.length, 0, '不得产生未捕获 Promise 异常：' + unhandled.join(';'));
    });
  }

  // ── [STATIC] 异常兜底代码契约（仅证明代码在位，非运行时行为）──
  const pub = fs.readFileSync(path.join(__dirname, '../../miniprogram/pages-v2/publish/publish.js'), 'utf8');
  const dd = fs.readFileSync(path.join(__dirname, '../../miniprogram/pages-v2/demand-detail/demand-detail.js'), 'utf8');
  const pe = fs.readFileSync(path.join(__dirname, '../../miniprogram/pages-v2/pkg-low/partner-profile-edit/partner-profile-edit.js'), 'utf8');

  check('[STATIC] P3-08 publish 跳转失败分支含 publishing:false 复位', () => {
    assert(/fail:\s*\(\)\s*=>\s*\{[\s\S]{0,220}?publishing:\s*false/.test(pub), '应有 fail 分支内 publishing:false');
    assert(pub.includes('navigateBack({ fail'), '跳转应带 fail 兜底');
  });
  check('[STATIC] P3-09 demand-detail navigateBack 带 fail→redirectTo 兜底', () => {
    assert(/navigateBack\(\{\s*fail:\s*\(\)\s*=>\s*wx\.redirectTo/.test(dd), '应 navigateBack fail→redirectTo');
  });
  check('[STATIC] P3-18 partner-profile-edit pick 对 {} 兜底', () => {
    assert(/pending\s*\|\|\s*\{\}/.test(pe), 'pending 应 || {}');
    assert(/snap\s*\|\|\s*\{\}/.test(pe), 'snap 应 || {}');
  });

  console.log('\n===== Phase C 异常分支补充 =====');
  results.forEach(r => console.log(r));
  console.log(`\nSUMMARY: ${pass} PASS / ${fail} FAIL`);
  process.exit(fail === 0 ? 0 : 1);
})();
