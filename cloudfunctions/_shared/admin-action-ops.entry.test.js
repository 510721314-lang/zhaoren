// admin-action 入口契约测试 · 批3 运营族（notice/kefu/im/dispute/noshow/audit/report）
// 只增不改：拦截 wx-server-sdk，断言「event 输入 → 返回 code」契约，零运行时改动。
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
  for (const f of ['../admin-action/index.js', '../admin-action/openid.js', '../admin-action/logger.js']) {
    delete require.cache[require.resolve(f)];
  }
  return require('../admin-action/index.js');
}

const ADMIN = 'o_admin_1';
const DOC = 'a'.repeat(32); // 合法 docId（32 hex）

function baseStore(env, adminOpenids) {
  const global = { env, admin_openids: adminOpenids };
  if (env === 'dev') global.dev_until = Date.now() + 2 * 3600 * 1000;
  return { admin_config: { global } };
}

// ── notice_send ──
test('notice_send: 空标题 → notice_bad_title', async () => {
  const sdk = makeSdk({ openid: '', store: baseStore('dev', [ADMIN]) });
  const { main } = loadIndex(sdk);
  const r = await main({ action: 'notice_send', title: '', body: 'b', audience: 'all', mock_openid: ADMIN }, {});
  assert.strictEqual(r.ok, false);
  assert.strictEqual(r.code, 'notice_bad_title');
});

test('notice_send: 空正文 → notice_bad_body', async () => {
  const sdk = makeSdk({ openid: '', store: baseStore('dev', [ADMIN]) });
  const { main } = loadIndex(sdk);
  const r = await main({ action: 'notice_send', title: 't', body: '', audience: 'all', mock_openid: ADMIN }, {});
  assert.strictEqual(r.ok, false);
  assert.strictEqual(r.code, 'notice_bad_body');
});

test('notice_send: audience 非法 → notice_bad_audience', async () => {
  const sdk = makeSdk({ openid: '', store: baseStore('dev', [ADMIN]) });
  const { main } = loadIndex(sdk);
  const r = await main({ action: 'notice_send', title: 't', body: 'b', audience: 'xxx', mock_openid: ADMIN }, {});
  assert.strictEqual(r.ok, false);
  assert.strictEqual(r.code, 'notice_bad_audience');
});

test('notice_send: audience=one 但 openid 非法 → notice_bad_openid', async () => {
  const sdk = makeSdk({ openid: '', store: baseStore('dev', [ADMIN]) });
  const { main } = loadIndex(sdk);
  const r = await main({ action: 'notice_send', title: 't', body: 'b', audience: 'one', target_openid: 'bad', mock_openid: ADMIN }, {});
  assert.strictEqual(r.ok, false);
  assert.strictEqual(r.code, 'notice_bad_openid');
});

test('notice_send: audience=all 无目标用户 → notice_no_target', async () => {
  const store = baseStore('dev', [ADMIN]);
  store.user_account = {};
  const sdk = makeSdk({ openid: '', store });
  const { main } = loadIndex(sdk);
  const r = await main({ action: 'notice_send', title: 't', body: 'b', audience: 'all', mock_openid: ADMIN }, {});
  assert.strictEqual(r.ok, false);
  assert.strictEqual(r.code, 'notice_no_target');
});

test('notice_send: 10 分钟内重复群发 → notice_too_frequent', async () => {
  const store = baseStore('dev', [ADMIN]);
  store.user_account = { u1: { _id: 'u1', openid: 'o1' }, u2: { _id: 'u2', openid: 'o2' } };
  store.platform_event = {
    e1: { _id: 'e1', type: 'notice_send', openid: ADMIN, created_at: Date.now() - 60000 }
  };
  const sdk = makeSdk({ openid: '', store, countFromStore: true });
  const { main } = loadIndex(sdk);
  const r = await main({ action: 'notice_send', title: 't', body: 'b', audience: 'all', mock_openid: ADMIN }, {});
  assert.strictEqual(r.ok, false);
  assert.strictEqual(r.code, 'notice_too_frequent');
});

// ── kefu_conv_reply ──
test('kefu_conv_reply: conv_id 非法 → kefu_bad_conv', async () => {
  const sdk = makeSdk({ openid: '', store: baseStore('dev', [ADMIN]) });
  const { main } = loadIndex(sdk);
  const r = await main({ action: 'kefu_conv_reply', conv_id: 'bad', text: 'hi', mock_openid: ADMIN }, {});
  assert.strictEqual(r.ok, false);
  assert.strictEqual(r.code, 'kefu_bad_conv');
});

test('kefu_conv_reply: 空文本 → kefu_empty', async () => {
  const sdk = makeSdk({ openid: '', store: baseStore('dev', [ADMIN]) });
  const { main } = loadIndex(sdk);
  const r = await main({ action: 'kefu_conv_reply', conv_id: DOC, text: '', mock_openid: ADMIN }, {});
  assert.strictEqual(r.ok, false);
  assert.strictEqual(r.code, 'kefu_empty');
});

test('kefu_conv_reply: 文本超长 → kefu_too_long', async () => {
  const sdk = makeSdk({ openid: '', store: baseStore('dev', [ADMIN]) });
  const { main } = loadIndex(sdk);
  const r = await main({ action: 'kefu_conv_reply', conv_id: DOC, text: 'x'.repeat(501), mock_openid: ADMIN }, {});
  assert.strictEqual(r.ok, false);
  assert.strictEqual(r.code, 'kefu_too_long');
});

test('kefu_conv_reply: 会话不存在 → kefu_conv_not_found', async () => {
  const store = baseStore('dev', [ADMIN]);
  store.im_conversation = {};
  const sdk = makeSdk({ openid: '', store });
  const { main } = loadIndex(sdk);
  const r = await main({ action: 'kefu_conv_reply', conv_id: DOC, text: 'hi', mock_openid: ADMIN }, {});
  assert.strictEqual(r.ok, false);
  assert.strictEqual(r.code, 'kefu_conv_not_found');
});

test('kefu_conv_reply: 引用消息 ID 非法 → kefu_bad_quote', async () => {
  const store = baseStore('dev', [ADMIN]);
  store.im_conversation = { [DOC]: { _id: DOC, is_deleted: false } };
  const sdk = makeSdk({ openid: '', store });
  const { main } = loadIndex(sdk);
  const r = await main({ action: 'kefu_conv_reply', conv_id: DOC, text: 'hi', quote: { msg_id: 'bad' }, mock_openid: ADMIN }, {});
  assert.strictEqual(r.ok, false);
  assert.strictEqual(r.code, 'kefu_bad_quote');
});

// ── im_message_admin_list ──
test('im_message_admin_list: 无目标 → im_no_target', async () => {
  const sdk = makeSdk({ openid: '', store: baseStore('dev', [ADMIN]) });
  const { main } = loadIndex(sdk);
  const r = await main({ action: 'im_message_admin_list', mock_openid: ADMIN }, {});
  assert.strictEqual(r.ok, false);
  assert.strictEqual(r.code, 'im_no_target');
});

test('im_message_admin_list: order_no 不存在 → im_conv_not_found', async () => {
  const store = baseStore('dev', [ADMIN]);
  store.order_main = {};
  const sdk = makeSdk({ openid: '', store });
  const { main } = loadIndex(sdk);
  const r = await main({ action: 'im_message_admin_list', order_no: 'NO999', mock_openid: ADMIN }, {});
  assert.strictEqual(r.ok, false);
  assert.strictEqual(r.code, 'im_conv_not_found');
});

// ── dispute_handle ──
test('dispute_handle: order_id 非法 → dispute_bad_id', async () => {
  const sdk = makeSdk({ openid: '', store: baseStore('dev', [ADMIN]) });
  const { main } = loadIndex(sdk);
  const r = await main({ action: 'dispute_handle', order_id: 'bad', decision: 'open', note: 'n', mock_openid: ADMIN }, {});
  assert.strictEqual(r.ok, false);
  assert.strictEqual(r.code, 'dispute_bad_id');
});

test('dispute_handle: 订单不存在 → dispute_not_found', async () => {
  const store = baseStore('dev', [ADMIN]);
  store.order_main = {};
  const sdk = makeSdk({ openid: '', store });
  const { main } = loadIndex(sdk);
  const r = await main({ action: 'dispute_handle', order_id: DOC, decision: 'open', note: 'n', mock_openid: ADMIN }, {});
  assert.strictEqual(r.ok, false);
  assert.strictEqual(r.code, 'dispute_not_found');
});

test('dispute_handle: decision 非法 → dispute_bad_decision', async () => {
  const store = baseStore('dev', [ADMIN]);
  store.order_main = { [DOC]: { _id: DOC, status: 'S10' } };
  const sdk = makeSdk({ openid: '', store });
  const { main } = loadIndex(sdk);
  const r = await main({ action: 'dispute_handle', order_id: DOC, decision: 'xxx', note: 'n', mock_openid: ADMIN }, {});
  assert.strictEqual(r.ok, false);
  assert.strictEqual(r.code, 'dispute_bad_decision');
});

test('dispute_handle: 状态流转非法 → dispute_bad_transition', async () => {
  const store = baseStore('dev', [ADMIN]);
  store.order_main = { [DOC]: { _id: DOC, status: 'S5' } };
  const sdk = makeSdk({ openid: '', store });
  const { main } = loadIndex(sdk);
  const r = await main({ action: 'dispute_handle', order_id: DOC, decision: 'open', note: 'n', mock_openid: ADMIN }, {});
  assert.strictEqual(r.ok, false);
  assert.strictEqual(r.code, 'dispute_bad_transition');
});

test('dispute_handle: 无处置说明 → dispute_no_note', async () => {
  const store = baseStore('dev', [ADMIN]);
  store.order_main = { [DOC]: { _id: DOC, status: 'S10' } };
  const sdk = makeSdk({ openid: '', store });
  const { main } = loadIndex(sdk);
  const r = await main({ action: 'dispute_handle', order_id: DOC, decision: 'open', mock_openid: ADMIN }, {});
  assert.strictEqual(r.ok, false);
  assert.strictEqual(r.code, 'dispute_no_note');
});

// ── dispute_detail ──
test('dispute_detail: order_id 非法 → dispute_bad_id', async () => {
  const sdk = makeSdk({ openid: '', store: baseStore('dev', [ADMIN]) });
  const { main } = loadIndex(sdk);
  const r = await main({ action: 'dispute_detail', order_id: 'bad', mock_openid: ADMIN }, {});
  assert.strictEqual(r.ok, false);
  assert.strictEqual(r.code, 'dispute_bad_id');
});

test('dispute_detail: 订单不存在 → dispute_not_found', async () => {
  const store = baseStore('dev', [ADMIN]);
  store.order_main = {};
  const sdk = makeSdk({ openid: '', store });
  const { main } = loadIndex(sdk);
  const r = await main({ action: 'dispute_detail', order_id: DOC, mock_openid: ADMIN }, {});
  assert.strictEqual(r.ok, false);
  assert.strictEqual(r.code, 'dispute_not_found');
});

// 售后全链路口径: 纠纷列表/详情的可退上限=实付−成功退款流水(与 dispute_handle 后端一致), 不以 total_fen 虚高
test('dispute_list/detail: 按实付与成功退款流水计算 refundable_fen(含部分退款)', async () => {
  const store = baseStore('dev', [ADMIN]);
  store.order_main = {
    [DOC]: {
      _id: DOC, order_no: 'ORD-REFUNDABLE', status: 'S10.5', scene: 'W1',
      total_fen: 12000, tip_total_fen: 0, fund: { paid_fen: 10000, refunded_fen: 0 },
      updated_at: Date.now(), created_at: 100, is_deleted: false
    }
  };
  store.pay_transaction = {
    t1: { _id: 't1', order_id: DOC, pay_no: 'REF-1', type: 'refund', status: 'success', amount_fen: 3000, source: 'dispute', created_at: 200, is_deleted: false }
  };
  const sdk = makeSdk({ openid: '', store, countFromStore: true });
  const { main } = loadIndex(sdk);
  const lr = await main({ action: 'dispute_list', scope: 'active', mock_openid: ADMIN }, {});
  assert.strictEqual(lr.ok, true, JSON.stringify(lr));
  const row = (lr.data.list || []).find((x) => x.order_id === DOC);
  assert.ok(row, '应返回争议订单');
  assert.strictEqual(row.paid_fen, 10000);
  assert.strictEqual(row.refunded_fen, 3000);
  assert.strictEqual(row.refundable_fen, 7000);
  assert.strictEqual(row.refund_fen, 3000);
  const dr = await main({ action: 'dispute_detail', order_id: DOC, mock_openid: ADMIN }, {});
  assert.strictEqual(dr.ok, true, JSON.stringify(dr));
  assert.strictEqual(dr.data.order.paid_fen, 10000);
  assert.strictEqual(dr.data.order.refunded_fen, 3000);
  assert.strictEqual(dr.data.order.refundable_fen, 7000);
  assert.strictEqual(dr.data.order.refund_fen, 3000);
  assert.strictEqual(dr.data.transactions[0].amount_fen, 3000);
});

// 退款裁决闭环: 流水补 refund_fen 统一字段 + 保留既有 fund 字段 + 实付上限口径(不按 total_fen 虚高)
test('dispute_handle refund: 写流水 refund_fen 且保留既有实付/fund 字段', async () => {
  const store = baseStore('dev', [ADMIN]);
  store.order_main = {
    [DOC]: {
      _id: DOC, order_no: 'ORD-REF1', status: 'S10.5', total_fen: 12000, tip_total_fen: 0,
      user_openid: 'o_user_1', partner_openid: 'o_partner_1', complaint_from_status: 'S3',
      fund: { paid_fen: 10000, refunded_fen: 2000, settle_state: 'pending', settled_at: 0, extra_flag: 'keep' }
    }
  };
  store.pay_transaction = {
    t1: { _id: 't1', order_id: DOC, type: 'refund', status: 'success', amount_fen: 2000, refund_fen: 2000, is_deleted: false }
  };
  store.complaint = { c1: { _id: 'c1', order_id: DOC, status: 'pending', is_deleted: false } };
  const sdk = makeSdk({ openid: '', store });
  const { main } = loadIndex(sdk);
  const r = await main({ action: 'dispute_handle', order_id: DOC, decision: 'refund', refund_fen: 3000, note: '部分退款', mock_openid: ADMIN }, {});
  assert.strictEqual(r.ok, true, JSON.stringify(r));
  assert.strictEqual(r.data.after, 'S7');
  assert.strictEqual(r.data.refund_fen, 3000);
  const upd = (sdk.writes.order_main || []).find((w) => w.where && w.where._id === DOC);
  assert.ok(upd);
  assert.strictEqual(upd.data.status, 'S7');
  assert.strictEqual(upd.data.refund_fen, 3000);
  assert.strictEqual(upd.data.refund_source, 'dispute');
  assert.strictEqual(upd.data.refund_by, ADMIN);
  assert.strictEqual(upd.data.fund.paid_fen, 10000, '保留实付不按 total_fen 虚高');
  assert.strictEqual(upd.data.fund.refunded_fen, 5000, '历史已退 2000 + 本次 3000');
  assert.strictEqual(upd.data.fund.extra_flag, 'keep', '应保留既有 fund 字段');
  const tx = (sdk.writes.pay_transaction || []).find((w) => w.add && w.data.type === 'refund');
  assert.ok(tx);
  assert.strictEqual(tx.data.amount_fen, 3000);
  assert.strictEqual(tx.data.refund_fen, 3000);
  assert.strictEqual(tx.data.source, 'dispute');
  assert.strictEqual(tx.data.operator_openid, ADMIN);
  assert.ok((sdk.writes.complaint || []).some((w) => w.data && w.data.status === 'resolved' && w.data.verdict === 'upheld'));
});

// 退款流水写失败: 全量回滚订单争议/退款摘要/fund 与投诉 pending, 避免假性结案与残留退款摘要
test('dispute_handle refund: 流水写失败 → 全量回滚并返回 refund_db_fail', async () => {
  const store = baseStore('dev', [ADMIN]);
  const prevFund = { paid_fen: 12000, refunded_fen: 2000, settle_state: 'ready', settled_at: 999, extra_flag: 'keep' };
  store.order_main = {
    [DOC]: {
      _id: DOC, order_no: 'ORD-REF2', status: 'S10.5', total_fen: 12000,
      user_openid: 'o_user_1', partner_openid: 'o_partner_1',
      admin_note: '原说明', dispute_state: 'open', frozen: true,
      dispute_handled_by: '', dispute_handled_at: 0,
      refund_fen: 2000, refund_no: 'REF-OLD', refund_source: 'dispute', refund_by: 'o_old_admin', refunded_at: 111,
      fund: prevFund
    }
  };
  store.pay_transaction = {
    t1: { _id: 't1', order_id: DOC, type: 'refund', status: 'success', amount_fen: 2000, is_deleted: false }
  };
  store.complaint = { c1: { _id: 'c1', order_id: DOC, status: 'pending', is_deleted: false } };
  const sdk = makeSdk({
    openid: '', store,
    addReject: (name, payload) => (name === 'pay_transaction' && payload && payload.data && payload.data.type === 'refund') ? new Error('txn write fail') : null
  });
  const { main } = loadIndex(sdk);
  const r = await main({ action: 'dispute_handle', order_id: DOC, decision: 'refund', refund_fen: 3000, note: '部分退款', mock_openid: ADMIN }, {});
  assert.strictEqual(r.ok, false);
  assert.strictEqual(r.code, 'refund_db_fail');
  const orderWrites = (sdk.writes.order_main || []).filter((w) => w.where && w.where._id === DOC);
  assert.strictEqual(orderWrites.length, 2, '应 CAS + 补偿两次更新');
  const comp = orderWrites[1];
  assert.strictEqual(comp.data.status, 'S10.5', '回到争议处理中');
  assert.strictEqual(comp.data.admin_note, '原说明');
  assert.strictEqual(comp.data.dispute_handled_by, '');
  assert.strictEqual(comp.data.dispute_handled_at, 0);
  assert.strictEqual(comp.data.dispute_state, 'open');
  assert.strictEqual(comp.data.frozen, true);
  assert.strictEqual(comp.data.refund_fen, 2000);
  assert.strictEqual(comp.data.refund_no, 'REF-OLD');
  assert.strictEqual(comp.data.refund_source, 'dispute');
  assert.strictEqual(comp.data.refund_by, 'o_old_admin');
  assert.strictEqual(comp.data.refunded_at, 111);
  assert.deepStrictEqual(comp.data.fund, prevFund);
  const complaintWrites = sdk.writes.complaint || [];
  assert.ok(complaintWrites.some((w) => w.data && w.data.status === 'resolved'), '先回写裁决');
  assert.ok(complaintWrites.some((w) => w.data && w.data.status === 'pending' && w.data.decision === ''), '补偿应回退投诉为 pending');
});

// ── no_show_decide ──
test('no_show_decide: report_id 非法 → ns_bad_id', async () => {
  const sdk = makeSdk({ openid: '', store: baseStore('dev', [ADMIN]) });
  const { main } = loadIndex(sdk);
  const r = await main({ action: 'no_show_decide', report_id: 'bad', verdict: 'upheld', note: 'n', mock_openid: ADMIN }, {});
  assert.strictEqual(r.ok, false);
  assert.strictEqual(r.code, 'ns_bad_id');
});

test('no_show_decide: verdict 非法 → ns_bad_verdict', async () => {
  const sdk = makeSdk({ openid: '', store: baseStore('dev', [ADMIN]) });
  const { main } = loadIndex(sdk);
  const r = await main({ action: 'no_show_decide', report_id: DOC, verdict: 'xxx', note: 'n', mock_openid: ADMIN }, {});
  assert.strictEqual(r.ok, false);
  assert.strictEqual(r.code, 'ns_bad_verdict');
});

test('no_show_decide: 无裁定说明 → ns_no_note', async () => {
  const sdk = makeSdk({ openid: '', store: baseStore('dev', [ADMIN]) });
  const { main } = loadIndex(sdk);
  const r = await main({ action: 'no_show_decide', report_id: DOC, verdict: 'upheld', mock_openid: ADMIN }, {});
  assert.strictEqual(r.ok, false);
  assert.strictEqual(r.code, 'ns_no_note');
});

test('no_show_decide: 申诉不存在 → ns_not_found', async () => {
  const store = baseStore('dev', [ADMIN]);
  store.no_show_report = {};
  const sdk = makeSdk({ openid: '', store });
  const { main } = loadIndex(sdk);
  const r = await main({ action: 'no_show_decide', report_id: DOC, verdict: 'upheld', note: 'n', mock_openid: ADMIN }, {});
  assert.strictEqual(r.ok, false);
  assert.strictEqual(r.code, 'ns_not_found');
});

// ── no_show_report_list ──
test('no_show_report_list: report_id 非法 → ns_bad_id', async () => {
  const sdk = makeSdk({ openid: '', store: baseStore('dev', [ADMIN]) });
  const { main } = loadIndex(sdk);
  const r = await main({ action: 'no_show_report_list', report_id: 'bad', mock_openid: ADMIN }, {});
  assert.strictEqual(r.ok, false);
  assert.strictEqual(r.code, 'ns_bad_id');
});

test('no_show_report_list: 申诉不存在 → ns_not_found', async () => {
  const store = baseStore('dev', [ADMIN]);
  store.no_show_report = {};
  const sdk = makeSdk({ openid: '', store });
  const { main } = loadIndex(sdk);
  const r = await main({ action: 'no_show_report_list', report_id: DOC, mock_openid: ADMIN }, {});
  assert.strictEqual(r.ok, false);
  assert.strictEqual(r.code, 'ns_not_found');
});

// ── audit_query ──
test('audit_query: openid 非法 → aq_bad_openid', async () => {
  const sdk = makeSdk({ openid: '', store: baseStore('dev', [ADMIN]) });
  const { main } = loadIndex(sdk);
  const r = await main({ action: 'audit_query', openid: 'bad', mock_openid: ADMIN }, {});
  assert.strictEqual(r.ok, false);
  assert.strictEqual(r.code, 'aq_bad_openid');
});

// ── audit_verify ──
test('audit_verify: openid 非法 → av_bad_openid', async () => {
  const sdk = makeSdk({ openid: '', store: baseStore('dev', [ADMIN]) });
  const { main } = loadIndex(sdk);
  const r = await main({ action: 'audit_verify', openid: 'bad', mock_openid: ADMIN }, {});
  assert.strictEqual(r.ok, false);
  assert.strictEqual(r.code, 'av_bad_openid');
});

// ── report_handle ──
test('report_handle: report_id 非法 → report_bad_id', async () => {
  const sdk = makeSdk({ openid: '', store: baseStore('dev', [ADMIN]) });
  const { main } = loadIndex(sdk);
  const r = await main({ action: 'report_handle', report_id: 'bad', note: 'n', mock_openid: ADMIN }, {});
  assert.strictEqual(r.ok, false);
  assert.strictEqual(r.code, 'report_bad_id');
});

test('report_handle: 无处理说明 → report_no_note', async () => {
  const sdk = makeSdk({ openid: '', store: baseStore('dev', [ADMIN]) });
  const { main } = loadIndex(sdk);
  const r = await main({ action: 'report_handle', report_id: DOC, mock_openid: ADMIN }, {});
  assert.strictEqual(r.ok, false);
  assert.strictEqual(r.code, 'report_no_note');
});

test('report_handle: 举报不存在 → report_not_found', async () => {
  const store = baseStore('dev', [ADMIN]);
  store.safety_report = {};
  const sdk = makeSdk({ openid: '', store });
  const { main } = loadIndex(sdk);
  const r = await main({ action: 'report_handle', report_id: DOC, note: 'n', mock_openid: ADMIN }, {});
  assert.strictEqual(r.ok, false);
  assert.strictEqual(r.code, 'report_not_found');
});

// ── sop_project_*（批1，feature-plan-service-sop-20261121）：入参校验在查库前返回，零副作用 ──
test('sop_project_save: scene_code 空 → sop_bad_scene', async () => {
  const store = baseStore('dev', [ADMIN]);
  store.admin_config.global.scene_list = [{ code: 'W1', name: '测试' }];
  const sdk = makeSdk({ openid: '', store });
  const { main } = loadIndex(sdk);
  const r = await main({ action: 'sop_project_save', name: 'n', mock_openid: ADMIN }, {});
  assert.strictEqual(r.ok, false);
  assert.strictEqual(r.code, 'sop_bad_scene');
});

test('sop_project_save: scene_code 不在白名单 → sop_scene_not_found', async () => {
  const store = baseStore('dev', [ADMIN]);
  store.admin_config.global.scene_list = [{ code: 'W1', name: '测试' }];
  const sdk = makeSdk({ openid: '', store });
  const { main } = loadIndex(sdk);
  const r = await main({ action: 'sop_project_save', scene_code: 'W999', name: 'n', mock_openid: ADMIN }, {});
  assert.strictEqual(r.ok, false);
  assert.strictEqual(r.code, 'sop_scene_not_found');
});

test('sop_project_delete: _id 空 → sop_bad_id', async () => {
  const sdk = makeSdk({ openid: '', store: baseStore('dev', [ADMIN]) });
  const { main } = loadIndex(sdk);
  const r = await main({ action: 'sop_project_delete', mock_openid: ADMIN }, {});
  assert.strictEqual(r.ok, false);
  assert.strictEqual(r.code, 'sop_bad_id');
});

test('sop_project_status: status 非法 → sop_bad_status', async () => {
  const sdk = makeSdk({ openid: '', store: baseStore('dev', [ADMIN]) });
  const { main } = loadIndex(sdk);
  const r = await main({ action: 'sop_project_status', _id: DOC, status: 'xxx', mock_openid: ADMIN }, {});
  assert.strictEqual(r.ok, false);
  assert.strictEqual(r.code, 'sop_bad_status');
});

test.after(() => { Module._load = origLoad; });
