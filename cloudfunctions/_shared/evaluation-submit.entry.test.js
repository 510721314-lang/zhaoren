// evaluation-submit 入口层契约测试（submit 评价 S5→S8 / get_default_star）
// 覆盖点：身份 / 非法输入 / 订单归属 / 冻结位 / 状态门 / 成功(信用分+落库+状态流水)
// 该函数未参与 index.js 拆分，故用契约测试(mock SDK)而非 A/B 等价证明。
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
function loadIndex(sdk) {
  activeSdk = sdk;
  delete require.cache[require.resolve('../evaluation-submit/index.js')];
  return require('../evaluation-submit/index.js');
}

const USER = 'o_user_1';
const PARTNER = 'o_partner_1';
const OID = 'a'.repeat(32);

function baseStore(orderExtra = {}, extra = {}) {
  return Object.assign({
    admin_config: { global: { env: 'dev', dev_until: Date.now() + 2 * 3600 * 1000 } },
    order_main: { [OID]: Object.assign({ _id: OID, order_no: 'ORD-1', status: 'S5', user_openid: USER, partner_openid: PARTNER, total_fen: 1000 }, orderExtra) },
    user_account: { u1: { _id: 'u1', openid: PARTNER, partner_credit_score: 800 } },
    evaluation: {}, credit_score_log: {}, order_status_log: {}, system_notice: {}
  }, extra);
}

// 1. 默认星数
test('get_default_star: → ok + default_star=4', async () => {
  const sdk = makeSdk({ openid: USER, store: baseStore() });
  const { main } = loadIndex(sdk);
  const r = await main({ action: 'get_default_star', mock_openid: USER }, {});
  assert.strictEqual(r.ok, true);
  assert.strictEqual(r.data.default_star, 4);
});

// 2. 缺 order_id
test('submit: 缺 order_id → ev_no_order', async () => {
  const sdk = makeSdk({ openid: USER, store: baseStore() });
  const { main } = loadIndex(sdk);
  const r = await main({ action: 'submit', star: 5, mock_openid: USER }, {});
  assert.strictEqual(r.ok, false);
  assert.strictEqual(r.code, 'ev_no_order');
});

// 3. 非法 order_id（订单号而非 _id）
test('submit: 非法 order_id → ev_bad_order_id', async () => {
  const sdk = makeSdk({ openid: USER, store: baseStore() });
  const { main } = loadIndex(sdk);
  const r = await main({ action: 'submit', order_id: 'ORD123', star: 5, mock_openid: USER }, {});
  assert.strictEqual(r.ok, false);
  assert.strictEqual(r.code, 'ev_bad_order_id');
});

// 4. 非法星数
test('submit: star=6 → ev_star_invalid', async () => {
  const sdk = makeSdk({ openid: USER, store: baseStore() });
  const { main } = loadIndex(sdk);
  const r = await main({ action: 'submit', order_id: OID, star: 6, mock_openid: USER }, {});
  assert.strictEqual(r.ok, false);
  assert.strictEqual(r.code, 'ev_star_invalid');
});

// 5. 订单不存在
test('submit: 订单不存在 → ev_not_found', async () => {
  const sdk = makeSdk({ openid: USER, store: baseStore({}, { order_main: {} }) });
  const { main } = loadIndex(sdk);
  const r = await main({ action: 'submit', order_id: OID, star: 5, mock_openid: USER }, {});
  assert.strictEqual(r.ok, false);
  assert.strictEqual(r.code, 'ev_not_found');
});

// 6. 非下单用户
test('submit: 非下单用户 → ev_not_owner', async () => {
  const sdk = makeSdk({ openid: PARTNER, store: baseStore() });
  const { main } = loadIndex(sdk);
  const r = await main({ action: 'submit', order_id: OID, star: 5, mock_openid: PARTNER }, {});
  assert.strictEqual(r.ok, false);
  assert.strictEqual(r.code, 'ev_not_owner');
});

// 7. 冻结位（争议处理中）
test('submit: 订单冻结 → ev_order_frozen', async () => {
  const sdk = makeSdk({ openid: USER, store: baseStore({ frozen: true }) });
  const { main } = loadIndex(sdk);
  const r = await main({ action: 'submit', order_id: OID, star: 5, mock_openid: USER }, {});
  assert.strictEqual(r.ok, false);
  assert.strictEqual(r.code, 'ev_order_frozen');
});

// 8. 状态门（非 S5 且无评价记录）
test('submit: 状态非 S5 无评价 → ev_status', async () => {
  const sdk = makeSdk({ openid: USER, store: baseStore({ status: 'S2' }) });
  const { main } = loadIndex(sdk);
  const r = await main({ action: 'submit', order_id: OID, star: 5, mock_openid: USER }, {});
  assert.strictEqual(r.ok, false);
  assert.strictEqual(r.code, 'ev_status');
});

// 9. 成功：S5→S8 + 信用分 +2 + 落 evaluation/信用流水/状态流水
test('submit: 成功 S5→S8 star=5 → 信用分+2 且四个集合落库', async () => {
  const sdk = makeSdk({ openid: USER, store: baseStore() });
  const { main } = loadIndex(sdk);
  const r = await main({ action: 'submit', order_id: OID, star: 5, mock_openid: USER }, {});
  assert.strictEqual(r.ok, true);
  assert.strictEqual(r.data.status, 'S8');
  assert.strictEqual(r.data.credit_delta, 2);
  // 订单 CAS 更新
  const upd = (sdk.writes.order_main || []).find((w) => w.where && w.where._id === OID);
  assert.ok(upd, '应对 order_main 做状态更新');
  assert.strictEqual(upd.data.status, 'S8');
  // fund 正交位: 点路径更新 settle_state=ready, 不整体覆盖 fund, 不触碰 refunded_fen
  assert.strictEqual(upd.data['fund.settle_state'], 'ready');
  assert.strictEqual(upd.data['fund.paid_fen'], 1000);
  assert.strictEqual(upd.data['fund.settled_at'], 0);
  assert.strictEqual(upd.data.fund, undefined, '不应整体覆盖 fund 对象');
  assert.strictEqual(upd.data['fund.refunded_fen'], undefined, '点路径不应触碰 refunded_fen');
  // 事务内三类落库
  assert.ok((sdk.writes.evaluation || []).some((w) => w.add), '应写 evaluation');
  assert.ok((sdk.writes.credit_score_log || []).some((w) => w.add), '应写 credit_score_log');
  assert.ok((sdk.writes.order_status_log || []).some((w) => w.add), '应写 order_status_log');
});

// 9b. fund 正交位: 预置 refunded_fen>0 的 S5 订单评价后不被清零
test('submit: 预置 fund.refunded_fen=2000 → 评价后不触碰 refunded_fen', async () => {
  const sdk = makeSdk({ openid: USER, store: baseStore({ fund: { paid_fen: 1000, refunded_fen: 2000, settle_state: 'pending', settled_at: 0 } }) });
  const { main } = loadIndex(sdk);
  const r = await main({ action: 'submit', order_id: OID, star: 5, mock_openid: USER }, {});
  assert.strictEqual(r.ok, true);
  const upd = (sdk.writes.order_main || []).find((w) => w.where && w.where._id === OID);
  assert.ok(upd);
  assert.strictEqual(upd.data['fund.settle_state'], 'ready');
  assert.strictEqual(upd.data['fund.refunded_fen'], undefined, '评价不应清零历史 refunded_fen');
  assert.strictEqual(upd.data.fund, undefined, '不应整体覆盖 fund');
});

// 9c. 实付口径: 加时/补付后 total_fen > fund.paid_fen, 用户评价不得把 paid_fen 覆盖为 total_fen
test('submit: total_fen=12000/fund.paid_fen=10000 → 评价保留既有实付 paid_fen', async () => {
  const sdk = makeSdk({ openid: USER, store: baseStore({ total_fen: 12000, fund: { paid_fen: 10000, refunded_fen: 0, settle_state: 'pending', settled_at: 0 } }) });
  const { main } = loadIndex(sdk);
  const r = await main({ action: 'submit', order_id: OID, star: 5, mock_openid: USER }, {});
  assert.strictEqual(r.ok, true, JSON.stringify(r));
  const upd = (sdk.writes.order_main || []).find((w) => w.where && w.where._id === OID);
  assert.ok(upd);
  assert.strictEqual(upd.data['fund.paid_fen'], 10000, '不得用 total_fen 覆盖既有实付');
  assert.strictEqual(upd.data['fund.settle_state'], 'ready');
  assert.strictEqual(upd.data.status, 'S8');
});

// 9d. 事务失败补偿: 订单回 S5 并恢复 CAS 前 eval_state / fund 正交位, 不清空既有实付
test('submit: 事务失败补偿 → 回 S5 并恢复 eval_state/fund 原值', async () => {
  const sdk = makeSdk({
    openid: USER,
    store: baseStore({ total_fen: 12000, fund: { paid_fen: 10000, refunded_fen: 0, settle_state: 'pending', settled_at: 0 } }),
    txReject: new Error('txn boom')
  });
  const { main } = loadIndex(sdk);
  const r = await main({ action: 'submit', order_id: OID, star: 5, mock_openid: USER }, {});
  assert.strictEqual(r.ok, false);
  assert.strictEqual(r.code, 'ev_submit_fail');
  const writes = (sdk.writes.order_main || []).filter((w) => w.where && w.where._id === OID);
  assert.strictEqual(writes.length, 2, '应有 CAS 抢占 + 补偿两次更新');
  const comp = writes[1];
  assert.strictEqual(comp.data.status, 'S5');
  assert.strictEqual(comp.data.eval_state, '');
  assert.strictEqual(comp.data.evaluated_at, null);
  assert.strictEqual(comp.data['fund.settle_state'], 'pending');
  assert.strictEqual(comp.data['fund.settled_at'], 0);
  assert.strictEqual(comp.data['fund.paid_fen'], 10000);
});

// 9e. 自动评价统一落 S8+auto_done: 无评价记录时提交仍按已默认评价拒绝(兼容存量 S9)
test('submit: S8 auto_done 无评价记录 → ev_auto_evaluated', async () => {
  const sdk = makeSdk({ openid: USER, store: baseStore({ status: 'S8', eval_state: 'auto_done' }) });
  const { main } = loadIndex(sdk);
  const r = await main({ action: 'submit', order_id: OID, star: 5, mock_openid: USER }, {});
  assert.strictEqual(r.ok, false);
  assert.strictEqual(r.code, 'ev_auto_evaluated');
});

// 10. 幂等：已有评价记录 → 直接返回 idempotent
test('submit: 已有评价 → 幂等返回 idempotent', async () => {
  const sdk = makeSdk({ openid: USER, store: baseStore({}, { evaluation: { e1: { _id: 'e1', order_id: OID, star: 4, is_deleted: false } } }) });
  const { main } = loadIndex(sdk);
  const r = await main({ action: 'submit', order_id: OID, star: 5, mock_openid: USER }, {});
  assert.strictEqual(r.ok, true);
  assert.strictEqual(r.data.idempotent, true);
  assert.strictEqual(r.data.star, 4);
});

// 11. CAS 未抢到(并发竞争落败, 且无重复评价记录) → ev_status_conflict
test('submit: CAS 未抢到且无重复评价 → ev_status_conflict', async () => {
  const sdk = makeSdk({ openid: USER, store: baseStore(), updateCount: 0 });
  const { main } = loadIndex(sdk);
  const r = await main({ action: 'submit', order_id: OID, star: 5, mock_openid: USER }, {});
  assert.strictEqual(r.ok, false);
  assert.strictEqual(r.code, 'ev_status_conflict');
});

// 12. 评价激励(需求D 2026-10-14): 配置非 0 → 评价成功后双方分别发放(现金 mock + 信用分) + 幂等标记 + 通知
test('submit: 配置评价激励 → 双方各发一笔(mock) + 幂等标记 + 通知', async () => {
  const sdk = makeSdk({ openid: USER, store: baseStore({}, {
    admin_config: { global: { env: 'dev', dev_until: Date.now() + 3600000,
      eval_reward_user_fen: 100, eval_reward_user_credit: 2,
      eval_reward_partner_fen: 200, eval_reward_partner_credit: 5 } }
  }) });
  const { main } = loadIndex(sdk);
  const r = await main({ action: 'submit', order_id: OID, star: 5, mock_openid: USER }, {});
  assert.strictEqual(r.ok, true);
  const rewards = (sdk.writes.pay_transaction || []).filter((w) => w.add && w.data.type === 'eval_reward');
  assert.strictEqual(rewards.length, 2, '双方各一笔现金激励');
  assert.ok(rewards.every((w) => w.data.is_mock === true), '现金激励必须 is_mock');
  assert.ok((sdk.writes.order_main || []).some((w) => w.data && w.data.eval_reward_at), '应写幂等标记 eval_reward_at');
  assert.ok((sdk.writes.system_notice || []).some((w) => w.add && w.data.type === 'eval_reward'), '应通知激励发放');
});

// 13. 评价激励缺省(全 0) → 不发放
test('submit: 评价激励缺省 0 → 不发放(无 eval_reward 流水)', async () => {
  const sdk = makeSdk({ openid: USER, store: baseStore() });
  const { main } = loadIndex(sdk);
  const r = await main({ action: 'submit', order_id: OID, star: 5, mock_openid: USER }, {});
  assert.strictEqual(r.ok, true);
  const rewards = (sdk.writes.pay_transaction || []).filter((w) => w.add && w.data.type === 'eval_reward');
  assert.strictEqual(rewards.length, 0);
});

// C-P2-5 层1(2026-12-03): 评价激励幂等 — 已发放侧(信用分+现金)不重复发, 未发放侧正常发
// (索引实证: pay_transaction.uk_pay_no 唯一索引已建; credit_score_log 无唯一索引 → 靠 grantOne 判重)
test('submit: C-P2-5 评价激励幂等 — 已发放侧不重复写, 未发放侧正常写', async () => {
  const preCs = { _id: 'pre_cs', order_id: OID, openid: USER, type: 'eval_reward', score: 802, delta: 2, is_deleted: false };
  const prePt = { _id: 'pre_pt', order_id: OID, openid: USER, type: 'eval_reward', is_mock: true, is_deleted: false };
  const sdk = makeSdk({ openid: USER, store: baseStore({}, {
    admin_config: { global: { env: 'dev', dev_until: Date.now() + 3600000,
      eval_reward_user_fen: 100, eval_reward_user_credit: 2,
      eval_reward_partner_fen: 200, eval_reward_partner_credit: 5 } },
    credit_score_log: { pre_cs: preCs },
    pay_transaction: { pre_pt: prePt }
  }) });
  const { main } = loadIndex(sdk);
  const r = await main({ action: 'submit', order_id: OID, star: 5, mock_openid: USER }, {});
  assert.strictEqual(r.ok, true, JSON.stringify(r));
  // USER 侧已完全发放(预置) → 不重复写
  const csUser = (sdk.writes.credit_score_log || []).filter((w) => w.add && w.data.type === 'eval_reward' && w.data.openid === USER);
  assert.strictEqual(csUser.length, 0, 'USER 已有 credit_score_log 不应重复发');
  const ptUser = (sdk.writes.pay_transaction || []).filter((w) => w.add && w.data.type === 'eval_reward' && w.data.openid === USER);
  assert.strictEqual(ptUser.length, 0, 'USER 已有 pay_transaction 不应重复发');
  // PARTNER 侧未发放 → 正常各写 1 条
  const csPartner = (sdk.writes.credit_score_log || []).filter((w) => w.add && w.data.type === 'eval_reward' && w.data.openid === PARTNER);
  assert.strictEqual(csPartner.length, 1, 'PARTNER 应正常发信用分');
  const ptPartner = (sdk.writes.pay_transaction || []).filter((w) => w.add && w.data.type === 'eval_reward' && w.data.openid === PARTNER);
  assert.strictEqual(ptPartner.length, 1, 'PARTNER 应正常发现金');
});

// 14. 批5(2026-11-01): 被评价站内信文案须与星级口径一致(1~2 星=差评, 不得再写"好评") + 低分附客服复核引导
test('submit: star=1 → 被评价通知为「差评」并提示客服复核', async () => {
  const sdk = makeSdk({ openid: USER, store: baseStore() });
  const { main } = loadIndex(sdk);
  const r = await main({ action: 'submit', order_id: OID, star: 1, mock_openid: USER }, {});
  assert.strictEqual(r.ok, true);
  const n = (sdk.writes.system_notice || []).find((w) => w.add && w.data.type === 'evaluated');
  assert.ok(n, '应写 type=evaluated 站内信');
  assert.strictEqual(n.data.to_openid, PARTNER);
  assert.ok(/差评/.test(n.data.body), 'body 应含「差评」');
  assert.ok(!/好评/.test(n.data.body), 'body 不得出现「好评」');
  assert.ok(/客服/.test(n.data.body), '低分应提示联系客服复核');
});

test('submit: star=5 → 被评价通知为「好评」', async () => {
  const sdk = makeSdk({ openid: USER, store: baseStore() });
  const { main } = loadIndex(sdk);
  const r = await main({ action: 'submit', order_id: OID, star: 5, mock_openid: USER }, {});
  assert.strictEqual(r.ok, true);
  const n = (sdk.writes.system_notice || []).find((w) => w.add && w.data.type === 'evaluated');
  assert.ok(n, '应写 type=evaluated 站内信');
  assert.ok(/5 星好评/.test(n.data.body), 'body 应为 5 星好评');
});

test.after(() => { Module._load = origLoad; });
