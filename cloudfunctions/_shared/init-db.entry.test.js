// init-db 入口契约测试(2026-10-13)
// 覆盖: force_set_env 高危开关的 confirm 门 / 管理员身份门(网关代理密钥) /
//       切 dev 同刻写 dev_until(openid.js 规范源 fail-closed 判定依据, 2026-10-13 收敛)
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
function loadInitDb(sdk) {
  activeSdk = sdk;
  // 清 index + openid 模块级缓存(env 缓存会跨用例残留)
  for (const f of ['../init-db/index.js', '../init-db/openid.js']) {
    delete require.cache[require.resolve(f)];
  }
  return require('../init-db/index.js');
}

const ADMIN = 'o_admin_1';
const WK = 'WK-init-1';
const store = () => ({
  admin_config: { global: { env: 'prod', admin_openids: [ADMIN], admin_web_key: WK } }
});
const proxyEvent = (extra) => Object.assign({
  __admin_web_proxy: true, _admin_web_proxy_key: WK, _admin_web_proxy_openid: ADMIN
}, extra);

test('force_set_env: 缺 confirm → need_confirm', async () => {
  const sdk = makeSdk({ openid: '', store: store() });
  const { main } = loadInitDb(sdk);
  const r = await main(proxyEvent({ action: 'force_set_env', env: 'dev', reason: 't' }), {});
  assert.strictEqual(r.ok, false);
  assert.strictEqual(r.code, 'need_confirm');
});

test('force_set_env: 代理密钥不匹配 → no_identity(fail-closed)', async () => {
  const sdk = makeSdk({ openid: '', store: store() });
  const { main } = loadInitDb(sdk);
  const r = await main({ action: 'force_set_env', env: 'dev', reason: 't', confirm: true, __admin_web_proxy: true, _admin_web_proxy_key: 'WRONG', _admin_web_proxy_openid: ADMIN }, {});
  assert.strictEqual(r.ok, false);
  assert.strictEqual(r.code, 'no_identity');
});

test('force_set_env: 切 dev → 同刻写 dev_until(=force_expire_at, 约4h 自毁)', async () => {
  const sdk = makeSdk({ openid: '', store: store() });
  const { main } = loadInitDb(sdk);
  const t0 = Date.now();
  const r = await main(proxyEvent({ action: 'force_set_env', env: 'dev', reason: 't', confirm: true }), {});
  assert.strictEqual(r.ok, true);
  const w = (sdk.writes.admin_config || []).find((x) => x.data && x.data.env === 'dev');
  assert.ok(w, '应写 admin_config.env=dev');
  assert.strictEqual(w.data.dev_until, w.data.force_expire_at, 'dev_until 与 force_expire_at 同刻到期');
  assert.ok(w.data.dev_until > t0 + 3.9 * 3600 * 1000, '窗口约 4 小时');
});

test('force_set_env: 切回 prod → dev_until 归零(不再被判定为 dev)', async () => {
  const sdk = makeSdk({ openid: '', store: (() => {
    const s = store();
    s.admin_config.global.env = 'dev';
    s.admin_config.global.dev_until = Date.now() + 3600 * 1000;
    return s;
  })() });
  const { main } = loadInitDb(sdk);
  const r = await main(proxyEvent({ action: 'force_set_env', env: 'prod', reason: 't', confirm: true }), {});
  assert.strictEqual(r.ok, true);
  const w = (sdk.writes.admin_config || []).find((x) => x.data && x.data.env === 'prod');
  assert.ok(w, '应写 admin_config.env=prod');
  assert.strictEqual(w.data.dev_until, 0, 'dev_until 归零');
  assert.strictEqual(w.data.force_expire_at, null, 'force_expire_at 清空');
});

// C-P2-4(2026-12-03): 首次建钥死锁回归 —— admin_web_key 为空时, init-db 代理校验原 fail-closed 恒返回 null,
// 经网关的 generate_admin_web_key 永远失败。修复: 网关 bootstrap 态注入 __bootstrap_first_key, init-db 在
// stored 为空时认代理 openid 作建钥身份; stored 非空时旁路自动失效(安全不倒退)。
test('generate_admin_web_key: stored空 + __bootstrap_first_key → 建钥成功(旁路)', async () => {
  const emptyKeyStore = () => ({ admin_config: { global: { env: 'prod', admin_openids: [ADMIN] } } }); // 无 admin_web_key
  const sdk = makeSdk({ openid: '', store: emptyKeyStore() });
  const { main } = loadInitDb(sdk);
  const r = await main({
    action: 'generate_admin_web_key', reason: 'c-p2-4 test',
    __admin_web_proxy: true, _admin_web_proxy_key: '', _admin_web_proxy_openid: ADMIN,
    __bootstrap_first_key: true
  }, {});
  assert.strictEqual(r.ok, true, 'stored 空 + 标记应建钥成功');
  assert.ok(r.key && /^AWK-/.test(r.key), '应返回 AWK- 前缀 key');
  const w = (sdk.writes.admin_config || []).find((x) => x.data && x.data.admin_web_key);
  assert.ok(w, '应写入 admin_config.admin_web_key');
});

test('generate_admin_web_key: stored空 无标记 → 拒绝(fail-closed 旧行为不变)', async () => {
  const emptyKeyStore = () => ({ admin_config: { global: { env: 'prod', admin_openids: [ADMIN] } } });
  const sdk = makeSdk({ openid: '', store: emptyKeyStore() });
  const { main } = loadInitDb(sdk);
  const r = await main({
    action: 'generate_admin_web_key', reason: 'c-p2-4 test',
    __admin_web_proxy: true, _admin_web_proxy_key: '', _admin_web_proxy_openid: ADMIN
  }, {});
  assert.strictEqual(r.ok, false, 'stored 空 但无标记应拒绝(旧行为)');
});

test('generate_admin_web_key: stored非空 + 标记 + 错密钥 → 旁路失效拒绝(安全不倒退)', async () => {
  const sdk = makeSdk({ openid: '', store: store() }); // admin_web_key: WK
  const { main } = loadInitDb(sdk);
  const r = await main({
    action: 'generate_admin_web_key', reason: 'c-p2-4 test',
    __admin_web_proxy: true, _admin_web_proxy_key: 'WRONG', _admin_web_proxy_openid: ADMIN,
    __bootstrap_first_key: true
  }, {});
  assert.strictEqual(r.ok, false, 'stored 非空时标记应失效, 错密钥须拒绝');
});

test.after(() => { Module._load = origLoad; });