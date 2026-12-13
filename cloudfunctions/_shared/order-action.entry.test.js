// order-action 入口层契约测试（mock wx-server-sdk，仅测「输入 → 返回码」，不改运行逻辑）
// 覆盖点：nudge_partner 的越权/归属/准入校验 —— 评审指出的最脆弱入口之一。
const test = require('node:test');
const assert = require('node:assert');
const Module = require('module');
const { makeSdk } = require('./_mock_sdk');

// 在 require('../order-action/index') 之前拦截 wx-server-sdk
let activeSdk = null;
const origLoad = Module._load;
Module._load = function (request, parent, isMain) {
  if (request === 'wx-server-sdk') return activeSdk;
  return origLoad.apply(this, arguments);
};

function loadIndex(sdk) {
  activeSdk = sdk;
  // 清掉可能已缓存的 index（不同测试用不同 sdk 实例）
  delete require.cache[require.resolve('../order-action/index.js')];
  return require('../order-action/index.js');
}

const USER = 'o_user_1';
const PARTNER = 'o_partner_1';
const OID = 'a'.repeat(32);
const DEV_UNTIL = Date.now() + 2 * 3600 * 1000;

function baseStore(extra = {}) {
  return {
    admin_config: { global: { env: 'dev', dev_until: DEV_UNTIL } },
    order_main: {
      [OID]: Object.assign({
        _id: OID, status: 'S2', user_openid: USER, partner_openid: PARTNER,
        start_time: Date.now() - 60 * 1000, urge_count: 0
      }, extra)
    }
  };
}

// 1. 非发单人催办 → 越权拒绝
test('nudge_partner: 非订单发单人 → oa_not_owner', async () => {
  const sdk = makeSdk({ openid: 'o_stranger', store: baseStore() });
  const { main } = loadIndex(sdk);
  const r = await main({ action: 'nudge_partner', order_id: OID, mock_openid: 'o_stranger' }, {});
  assert.strictEqual(r.ok, false);
  assert.strictEqual(r.code, 'oa_not_owner');
});

// 2. 服务未到开始时间 → oa_urge_not_started
test('nudge_partner: 未到 start_time → oa_urge_not_started', async () => {
  const sdk = makeSdk({ openid: USER, store: baseStore({ start_time: Date.now() + 60 * 60 * 1000 }) });
  const { main } = loadIndex(sdk);
  const r = await main({ action: 'nudge_partner', order_id: OID, mock_openid: USER }, {});
  assert.strictEqual(r.ok, false);
  assert.strictEqual(r.code, 'oa_urge_not_started');
});

// 3. 订单不存在 → oa_not_found
test('nudge_partner: 订单不存在 → oa_not_found', async () => {
  const sdk = makeSdk({ openid: USER, store: { admin_config: { global: { env: 'dev', dev_until: DEV_UNTIL } }, order_main: {} } });
  const { main } = loadIndex(sdk);
  const r = await main({ action: 'nudge_partner', order_id: OID, mock_openid: USER }, {});
  assert.strictEqual(r.ok, false);
  assert.strictEqual(r.code, 'oa_not_found');
});

// 4. 缺 order_id → oa_bad_order_id（分发层预检，无需进 DB）
test('nudge_partner: 缺 order_id → oa_bad_order_id', async () => {
  const sdk = makeSdk({ openid: USER, store: baseStore() });
  const { main } = loadIndex(sdk);
  const r = await main({ action: 'nudge_partner', mock_openid: USER }, {});
  assert.strictEqual(r.ok, false);
  assert.strictEqual(r.code, 'oa_bad_order_id');
});

// 5. 成功路径 → ok 且写入催办记录
test('nudge_partner: 合法催办 → ok + 写 order_main 与 system_notice', async () => {
  const sdk = makeSdk({ openid: USER, store: baseStore() });
  const { main } = loadIndex(sdk);
  const r = await main({ action: 'nudge_partner', order_id: OID, mock_openid: USER }, {});
  assert.strictEqual(r.ok, true);
  assert.strictEqual(r.data.urge_count, 1);
  assert.ok(sdk.writes.order_main, '应写入 order_main');
  const notice = (sdk.writes.system_notice || []).find((w) => w.add && w.data.type === 'nudge');
  assert.ok(notice, '应向耍伴写入 nudge 站内通知');
  assert.strictEqual(notice.data.to_openid, PARTNER);
});

// 5b. 2026-11-02 方案A: 额度已用完 → 发送前拦截(NO_QUOTA), 不调微信接口
test('nudge_partner: 订阅额度已用完 → NO_QUOTA 且不调用微信', async () => {
  const store = baseStore();
  store.admin_config.global.sub_msg_templates = { demand_urge: { tmpl_id: 'TMPL_URGE' } };
  store.partner_profile = { p1: { _id: 'p1', openid: PARTNER, sub_msgs: { demand_urge: { authorized: true, granted_count: 1, sent_count: 1 } } } };
  let calls = 0;
  const sdk = makeSdk({ openid: USER, store, subMsgSend: async () => { calls++; return { errMsg: 'send:ok' }; } });
  const { main } = loadIndex(sdk);
  const r = await main({ action: 'nudge_partner', order_id: OID, mock_openid: USER }, {});
  assert.strictEqual(r.ok, true);
  assert.strictEqual(r.data.sub_sent, false);
  assert.strictEqual(r.data.sub_err, 'NO_QUOTA');
  assert.strictEqual(calls, 0, '额度为 0 时不得调用微信发送');
});

// 5c. 2026-11-02 方案A: 43101 → 计数收口(authorized=false) + 站内「已用完」通知
test('nudge_partner: 43101 → 授权关闭且写 sub_quota 站内通知', async () => {
  const store = baseStore();
  store.admin_config.global.sub_msg_templates = { demand_urge: { tmpl_id: 'TMPL_URGE' } };
  store.partner_profile = { p1: { _id: 'p1', openid: PARTNER, sub_msgs: { demand_urge: { authorized: true, granted_count: 2, sent_count: 1 } } } };
  const sdk = makeSdk({
    openid: USER, store,
    subMsgSend: async () => { const e = new Error('43101'); e.errCode = 43101; throw e; }
  });
  const { main } = loadIndex(sdk);
  const r = await main({ action: 'nudge_partner', order_id: OID, mock_openid: USER }, {});
  assert.strictEqual(r.ok, true);
  assert.strictEqual(r.data.sub_sent, false);
  assert.strictEqual(String(r.data.sub_err), '43101');
  const upd = (sdk.writes.partner_profile || []).find((w) => w.doc === 'p1');
  assert.ok(upd, '应更新耍伴订阅状态');
  assert.strictEqual(upd.data['sub_msgs.demand_urge'].authorized, false);
  assert.strictEqual(upd.data['sub_msgs.demand_urge'].sent_count, 2);
  const quotaNotice = (sdk.writes.system_notice || []).find((w) => w.add && w.data.type === 'sub_quota');
  assert.ok(quotaNotice, '额度用尽应写站内「已用完」通知');
  assert.strictEqual(quotaNotice.data.to_openid, PARTNER);
});

// 5d. 2026-11-02 方案A: 成功发送消费 1 条, 2 条授权发 1 条后仍有 1 条
test('nudge_partner: 发送成功 → sent_count+1, 剩余 1 条仍 authorized', async () => {
  const store = baseStore();
  store.admin_config.global.sub_msg_templates = { demand_urge: { tmpl_id: 'TMPL_URGE' } };
  store.partner_profile = { p1: { _id: 'p1', openid: PARTNER, sub_msgs: { demand_urge: { authorized: true, granted_count: 2, sent_count: 0 } } } };
  const sdk = makeSdk({ openid: USER, store });
  const { main } = loadIndex(sdk);
  const r = await main({ action: 'nudge_partner', order_id: OID, mock_openid: USER }, {});
  assert.strictEqual(r.data.sub_sent, true);
  const upd = (sdk.writes.partner_profile || []).find((w) => w.doc === 'p1');
  assert.strictEqual(upd.data['sub_msgs.demand_urge'].sent_count, 1);
  assert.strictEqual(upd.data['sub_msgs.demand_urge'].authorized, true);
});

// 6. cancel: 非订单参与方 → oa_not_participant（roleOf 门，与 nudge 的精确匹配门互补）
test('cancel: 非参与方 → oa_not_participant', async () => {
  const sdk = makeSdk({ openid: 'o_stranger', store: baseStore() });
  const { main } = loadIndex(sdk);
  const r = await main({ action: 'cancel', order_id: OID, mock_openid: 'o_stranger' }, {});
  assert.strictEqual(r.ok, false);
  assert.strictEqual(r.code, 'oa_not_participant');
});

// 7. CAS 未抢到(并发竞争落败): 状态已被他人改走 → oa_status_conflict
test('cancel: CAS 未抢到且订单未变 S6 → oa_status_conflict', async () => {
  const sdk = makeSdk({ openid: USER, store: baseStore({ status: 'S1' }), updateCount: 0 });
  const { main } = loadIndex(sdk);
  const r = await main({ action: 'cancel', order_id: OID, mock_openid: USER }, {});
  assert.strictEqual(r.ok, false);
  assert.strictEqual(r.code, 'oa_status_conflict');
});

// 7b. cancel: S0 待支付由发单人取消 → 需求同步释放(ISS-010 补漏, 2026-11-01)
test('cancel: S0 待支付取消 → 需求释放(matched→matching 且清 matched_openid)', async () => {
  const DID = 'b'.repeat(32);
  const store = baseStore({ status: 'S0', demand_id: DID });
  store.demand = { [DID]: { _id: DID, status: 'matched', matched_openid: PARTNER, is_deleted: false } };
  const sdk = makeSdk({ openid: USER, store });
  const { main } = loadIndex(sdk);
  const r = await main({ action: 'cancel', order_id: OID, mock_openid: USER }, {});
  assert.strictEqual(r.ok, true);
  assert.strictEqual(r.data.demand_released, true, 'S0 取消须释放需求');
  const dw = (sdk.writes.demand || []).find((w) => w.where && w.where._id === DID);
  assert.ok(dw, '应写入 demand 释放');
  assert.strictEqual(dw.data.status, 'matching');
  assert.strictEqual(dw.data.matched_openid, null, '须清 matched_openid(ISS-010)');
});

// 8. 批4(2026-11-01 形态A 收口): 旧 start_service handler 已删除, 入口仅留墓碑守卫 → oa_legacy_retired
// 注: 本用例原断言 CAS 落败 oa_status_conflict; 墓碑守卫前置于分发表, 任何入参都到不了 handler,
//     资料门与 CAS 分支均已不可达(旧链路行为由 order_start_photo.test.js 的 start_photo 覆盖)。
test('start_service: 入口已软退役 → oa_legacy_retired 且不落库', async () => {
  const sdk = makeSdk({ openid: PARTNER, store: baseStore({ status: 'S2' }), updateCount: 0 });
  const { main } = loadIndex(sdk);
  const r = await main({
    action: 'start_service', order_id: OID, mock_openid: PARTNER,
    start_evidence: {
      photos: [{ file_id: 'cloud://x/1.jpg', kind: 'scene', at: 1 }],
      partner_location: { latitude: 30.5, longitude: 104.0, at: 1 }
    }
  }, {});
  assert.strictEqual(r.ok, false);
  assert.strictEqual(r.code, 'oa_legacy_retired');
  assert.strictEqual((sdk.writes.order_main || []).length, 0, '退役入口不得写 order_main');
});

// 9. 批4(2026-11-01 形态A 收口): 旧 complete_service handler 已删除, 入口仅留墓碑守卫 → oa_legacy_retired
// 注: 本用例原断言 CAS 落败 oa_status_conflict; 现由 finish_apply + finish_confirm 双确认链路替代。
test('complete_service: 入口已软退役 → oa_legacy_retired 且不落库', async () => {
  const sdk = makeSdk({ openid: PARTNER, store: baseStore({ status: 'S3', milestone: { current: 3, confirmed: [true, true, true] } }), updateCount: 0 });
  const { main } = loadIndex(sdk);
  const r = await main({ action: 'complete_service', order_id: OID, mock_openid: PARTNER }, {});
  assert.strictEqual(r.ok, false);
  assert.strictEqual(r.code, 'oa_legacy_retired');
  assert.strictEqual((sdk.writes.order_main || []).length, 0, '退役入口不得写 order_main');
});

// confirm_comm 订阅消息夹具(2026-10-17): S1 订单 + 未确认确认单 + 已授权 confirm_comm 的耍伴档案
// cfg 可选, 合并进 admin_config.global(如 { sub_msg_templates: { confirm_comm: { tmpl_id: 'x' } } })
function commStore(cfg = {}) {
  const CID = 'c'.repeat(32);
  return {
    admin_config: { global: Object.assign({ env: 'dev', dev_until: DEV_UNTIL }, cfg) },
    order_main: {
      [OID]: { _id: OID, status: 'S1', user_openid: USER, partner_openid: PARTNER, order_no: 'ORD_TEST_1', version: 1, is_deleted: false }
    },
    order_confirmations: {
      [CID]: { _id: CID, order_id: OID, version: 1, is_deleted: false, items: {
        time: { value: Date.now() + 3600000, user_ok: false, partner_ok: false },
        location: { value: null, user_ok: false, partner_ok: false },
        content: { value: [], user_ok: false, partner_ok: false },
        fee: { value: 5000, user_ok: false, partner_ok: false }
      } }
    },
    partner_profile: { p1: { _id: 'p1', openid: PARTNER, sub_msgs: { confirm_comm: { authorized: true, updated_at: 1 } } } }
  };
}

// 时间线测试夹具: 覆盖 5 个数据源(状态轴/投诉/爽约/支付/订单内嵌里程碑+催办)
function tlStore() {
  return {
    admin_config: { global: { env: 'dev', dev_until: DEV_UNTIL } },
    order_main: {
      [OID]: {
        _id: OID, status: 'S5', user_openid: USER, partner_openid: PARTNER,
        milestone: { current: 2, evidence: [{ milestone: 1, label: '30%', note: '第一阶段完成', submitted_by: PARTNER, submitted_at: 800 }] },
        urge_logs: [{ at: 700, by: USER }]
      }
    },
    order_status_log: {
      l1: { order_id: OID, from_status: 'S2', to_status: 'S3', action: 'start_service', operator: PARTNER, created_at: 1000, is_deleted: false },
      l2: { order_id: OID, from_status: 'S5', to_status: 'S10.5', action: 'user_complaint', operator: USER, created_at: 2000, is_deleted: false },
      l3: { order_id: OID, from_status: 'S3', to_status: 'S5', action: 'complete_service', operator: PARTNER, created_at: 3000, is_deleted: false }
    },
    complaint: {
      c1: { order_id: OID, initiator_openid: USER, initiator_role: 'user', reason: '服务与描述不符', status: 'pending', created_at: 2000, is_deleted: false }
    },
    no_show_report: {},
    pay_transaction: {
      t1: { order_id: OID, type: 'pay', amount_fen: 10000, status: 'success', created_at: 500, is_deleted: false }
    }
  };
}

// 10. complaint(D1 放开 2026-10-12): S2 付款后即可发起 → ok
test('complaint: S2 付款后发起投诉 → ok(白名单放开)', async () => {
  const sdk = makeSdk({ openid: USER, store: baseStore({ status: 'S2' }) });
  const { main } = loadIndex(sdk);
  const r = await main({ action: 'complaint', order_id: OID, reason: '服务与描述不符', mock_openid: USER }, {});
  assert.strictEqual(r.ok, true);
  assert.strictEqual(r.data.status, 'S10.5');
  assert.ok((sdk.writes.complaint || []).length, '应写入 complaint 记录');
});

// 11. complaint: 已取消(S6) 不可发起 → oa_complaint_status
test('complaint: S6 不可发起 → oa_complaint_status', async () => {
  const sdk = makeSdk({ openid: USER, store: baseStore({ status: 'S6' }) });
  const { main } = loadIndex(sdk);
  const r = await main({ action: 'complaint', order_id: OID, mock_openid: USER }, {});
  assert.strictEqual(r.ok, false);
  assert.strictEqual(r.code, 'oa_complaint_status');
});

// 12. complaint: 非参与方 → oa_not_participant
test('complaint: 非参与方 → oa_not_participant', async () => {
  const sdk = makeSdk({ openid: 'o_stranger', store: baseStore({ status: 'S2' }) });
  const { main } = loadIndex(sdk);
  const r = await main({ action: 'complaint', order_id: OID, mock_openid: 'o_stranger' }, {});
  assert.strictEqual(r.ok, false);
  assert.strictEqual(r.code, 'oa_not_participant');
});

// 12c. complaint: 履约完成(S5) 起双方均不可发起 → oa_complaint_status(2026-10-15 需求变更)
test('complaint: S5 需求方不可发起 → oa_complaint_status 且不落库', async () => {
  const sdk = makeSdk({ openid: USER, store: baseStore({ status: 'S5' }) });
  const { main } = loadIndex(sdk);
  const r = await main({ action: 'complaint', order_id: OID, mock_openid: USER }, {});
  assert.strictEqual(r.ok, false, `应拒绝: ${JSON.stringify(r)}`);
  assert.strictEqual(r.code, 'oa_complaint_status');
  assert.strictEqual((sdk.writes.order_main || []).length, 0, '拒绝时不得写 order_main');
});

// 12d. complaint: 已评价(S8) 起耍伴同样不可发起 → oa_complaint_status(双方一致收口)
test('complaint: S8 耍伴不可发起 → oa_complaint_status 且不落库', async () => {
  const sdk = makeSdk({ openid: PARTNER, store: baseStore({ status: 'S8' }) });
  const { main } = loadIndex(sdk);
  const r = await main({ action: 'complaint', order_id: OID, mock_openid: PARTNER }, {});
  assert.strictEqual(r.ok, false, `应拒绝: ${JSON.stringify(r)}`);
  assert.strictEqual(r.code, 'oa_complaint_status');
  assert.strictEqual((sdk.writes.order_main || []).length, 0, '拒绝时不得写 order_main');
});

// 12e. complaint_withdraw: 争议升级(complaint_by='') 需求方可撤 → 恢复 S2_6
test('complaint_withdraw: complaint_by空串 需求方撤 → restore S2_6 且 frozen=false', async () => {
  const sdk = makeSdk({ openid: USER, store: baseStore({
    status: 'S10.5', complaint_by: '', complaint_from_status: 'S2_6',
    dispute_state: 'open', dispute_type: 'start_timeout', frozen: true,
    complaint_at: Date.now() - 60000, complaint_withdrawn_at: 0, complaint_withdrawn_by: ''
  }) });
  const { main } = loadIndex(sdk);
  const r = await main({ action: 'complaint_withdraw', order_id: OID, mock_openid: USER }, {});
  assert.strictEqual(r.ok, true, `需求方应可撤争议升级: ${JSON.stringify(r)}`);
  assert.strictEqual(r.data.status, 'S2_6');
  const upd = (sdk.writes.order_main || []).find((w) => w.where && w.where._id === OID);
  assert.ok(upd, '应 CAS 回写 order_main');
  assert.strictEqual(upd.data.frozen, false, '撤回后应解冻');
  assert.strictEqual(upd.data.dispute_state, 'resolved', '撤回后 dispute_state 应 resolved');
});

// 12f. complaint_withdraw: 争议升级(complaint_by='') 耍伴方同样可撤 → 恢复 S3_6
test('complaint_withdraw: complaint_by空串 耍伴方撤 → restore S3_6(双方可撤)', async () => {
  const sdk = makeSdk({ openid: PARTNER, store: baseStore({
    status: 'S10.5', complaint_by: '', complaint_from_status: 'S3_6',
    dispute_state: 'open', dispute_type: 'finish_timeout', frozen: true,
    complaint_at: Date.now() - 60000, complaint_withdrawn_at: 0, complaint_withdrawn_by: ''
  }) });
  const { main } = loadIndex(sdk);
  const r = await main({ action: 'complaint_withdraw', order_id: OID, mock_openid: PARTNER }, {});
  assert.strictEqual(r.ok, true, `耍伴应可撤争议升级: ${JSON.stringify(r)}`);
  assert.strictEqual(r.data.status, 'S3_6');
});

// 12g. complaint_withdraw: 主动投诉(complaint_by=USER) 耍伴方不可撤 → oa_not_complaint_owner
test('complaint_withdraw: complaint_by=USER 耍伴撤 → oa_not_complaint_owner(仅发起人可撤)', async () => {
  const sdk = makeSdk({ openid: PARTNER, store: baseStore({
    status: 'S10.5', complaint_by: USER, complaint_from_status: 'S2',
    dispute_state: 'open', dispute_type: 'complaint', frozen: true,
    complaint_at: Date.now() - 60000, complaint_withdrawn_at: 0, complaint_withdrawn_by: ''
  }) });
  const { main } = loadIndex(sdk);
  const r = await main({ action: 'complaint_withdraw', order_id: OID, mock_openid: PARTNER }, {});
  assert.strictEqual(r.ok, false);
  assert.strictEqual(r.code, 'oa_not_complaint_owner');
});

// 12h. Bug B 修复(2026-11-24): cancel 争议(dispute_type='cancel')不可自助撤回 → oa_cancel_dispute_no_withdraw
// (防止 complaint_withdraw 错误回退主轴且遗留 cancel_request 脏态; 真机实证 2 单脏单)
test('complaint_withdraw: cancel 争议 → oa_cancel_dispute_no_withdraw 且不写库', async () => {
  const sdk = makeSdk({ openid: USER, store: baseStore({
    status: 'S10.5', complaint_by: '', complaint_from_status: 'S2',
    dispute_state: 'open', dispute_type: 'cancel', frozen: true,
    cancel_request: { status: 'rejected' },
    complaint_at: Date.now() - 60000, complaint_withdrawn_at: 0, complaint_withdrawn_by: ''
  }) });
  const { main } = loadIndex(sdk);
  const r = await main({ action: 'complaint_withdraw', order_id: OID, mock_openid: USER }, {});
  assert.strictEqual(r.ok, false, `cancel 争议应被拒绝: ${JSON.stringify(r)}`);
  assert.strictEqual(r.code, 'oa_cancel_dispute_no_withdraw');
  assert.strictEqual((sdk.writes.order_main || []).length, 0, 'cancel 争议撤回不得写 order_main');
});

// 13. timeline: 缺 order_id → oa_bad_order_id(分发层预检)
test('timeline: 缺 order_id → oa_bad_order_id', async () => {
  const sdk = makeSdk({ openid: USER, store: baseStore() });
  const { main } = loadIndex(sdk);
  const r = await main({ action: 'timeline', mock_openid: USER }, {});
  assert.strictEqual(r.ok, false);
  assert.strictEqual(r.code, 'oa_bad_order_id');
});

// 14. timeline: 非参与方 → oa_not_participant
test('timeline: 非参与方 → oa_not_participant', async () => {
  const sdk = makeSdk({ openid: 'o_stranger', store: tlStore() });
  const { main } = loadIndex(sdk);
  const r = await main({ action: 'timeline', order_id: OID, mock_openid: 'o_stranger' }, {});
  assert.strictEqual(r.ok, false);
  assert.strictEqual(r.code, 'oa_not_participant');
});

// 15. timeline: 多源合并 + 倒序 + 跳过投诉类 status_log + 不外显 openid
test('timeline: 多源合并/倒序/去重/隐私 → 契约', async () => {
  const sdk = makeSdk({ openid: USER, store: tlStore() });
  const { main } = loadIndex(sdk);
  const r = await main({ action: 'timeline', order_id: OID, mock_openid: USER }, {});
  assert.strictEqual(r.ok, true);
  const ev = r.data.events;
  // status: start_service(1000)/complete_service(3000); user_complaint(2000) 去重跳过
  assert.strictEqual(ev.filter((e) => e.type === 'status').length, 2);
  assert.strictEqual(ev.filter((e) => e.type === 'complaint').length, 1);
  assert.strictEqual(ev.filter((e) => e.type === 'money').length, 1);
  assert.strictEqual(ev.filter((e) => e.type === 'milestone').length, 1);
  assert.strictEqual(ev.filter((e) => e.type === 'urge').length, 1);
  for (let i = 1; i < ev.length; i++) assert.ok(ev[i - 1].at >= ev[i].at, '应按时间倒序');
  const raw = JSON.stringify(r);
  assert.ok(raw.indexOf(USER) < 0 && raw.indexOf(PARTNER) < 0, '不应外显 openid');
});

// 16. timeline: 超过 50 条 → 仅返回最近 50
test('timeline: 超过 50 条 → 仅返回最近 50', async () => {
  const logs = {};
  for (let i = 0; i < 80; i++) {
    logs['l' + i] = { order_id: OID, from_status: 'S3', to_status: 'S3', action: 'start_service', operator: PARTNER, created_at: i, is_deleted: false };
  }
  const sdk = makeSdk({ openid: USER, store: Object.assign(tlStore(), { order_status_log: logs }) });
  const { main } = loadIndex(sdk);
  const r = await main({ action: 'timeline', order_id: OID, mock_openid: USER }, {});
  assert.strictEqual(r.ok, true);
  assert.strictEqual(r.data.events.length, 50);
  assert.ok(r.data.total > 50);
});

// 16b. timeline: 履约双确认阶段G事件须有中文 label(2026-10-15 真机缺陷: 字典缺失致显示裸状态码)
test('timeline: start_reject/finish_reject 等阶段G事件 → 中文 label 不裸码', async () => {
  const logs = {
    g1: { order_id: OID, from_status: 'S2', to_status: 'S2_6', action: 'start_apply', operator: PARTNER, created_at: 100, is_deleted: false },
    g2: { order_id: OID, from_status: 'S2_6', to_status: 'S2', action: 'start_reject', operator: USER, created_at: 200, is_deleted: false },
    g3: { order_id: OID, from_status: 'S3', to_status: 'S3_6', action: 'finish_apply', operator: PARTNER, created_at: 300, is_deleted: false },
    g4: { order_id: OID, from_status: 'S3_6', to_status: 'S3', action: 'finish_reject', operator: USER, created_at: 400, is_deleted: false }
  };
  const sdk = makeSdk({ openid: USER, store: Object.assign(tlStore(), { order_status_log: logs }) });
  const { main } = loadIndex(sdk);
  const r = await main({ action: 'timeline', order_id: OID, mock_openid: USER }, {});
  assert.strictEqual(r.ok, true);
  const labels = r.data.events.filter((e) => e.type === 'status').map((e) => e.label);
  assert.ok(labels.indexOf('发起履约申请') >= 0, 'start_apply 应中文');
  assert.ok(labels.indexOf('不同意开始履约') >= 0, 'start_reject 应中文');
  assert.ok(labels.indexOf('发起履约完毕确认') >= 0, 'finish_apply 应中文');
  assert.ok(labels.indexOf('不确认履约完毕') >= 0, 'finish_reject 应中文');
  assert.ok(labels.every((l) => l.indexOf('S2_6') < 0 && l.indexOf('S3_6') < 0), '不应出现中间态裸码');
});

// 17. complaint: 冻结位(爽约申诉在途) → oa_order_frozen(D2: 谁先发起谁冻结)
test('complaint: 订单已冻结 → oa_order_frozen', async () => {
  const sdk = makeSdk({ openid: USER, store: baseStore({ status: 'S2', frozen: true }) });
  const { main } = loadIndex(sdk);
  const r = await main({ action: 'complaint', order_id: OID, mock_openid: USER }, {});
  assert.strictEqual(r.ok, false);
  assert.strictEqual(r.code, 'oa_order_frozen');
});

// 18. user_confirm_start(需求B 二期 2026-10-14): 需求方 S3 带定位确认 → ok + 写 order_main.user_confirm
test('user_confirm_start: 需求方 S3 带定位确认 → ok + 写 user_confirm', async () => {
  const sdk = makeSdk({ openid: USER, store: baseStore({ status: 'S3' }) });
  const { main } = loadIndex(sdk);
  const r = await main({ action: 'user_confirm_start', order_id: OID, mock_openid: USER,
    user_confirm: { latitude: 30.5, longitude: 104.0, accuracy: 20, address: '成都市某地' } }, {});
  assert.strictEqual(r.ok, true);
  assert.strictEqual(r.data.status, 'S3');
  assert.strictEqual(r.data.user_confirm.latitude, 30.5);
  assert.ok((sdk.writes.order_main || []).length, '应写入 order_main.user_confirm');
});

// 19. user_confirm_start: 缺定位 → oa_user_location_required(仅该确认动作 fail-closed)
test('user_confirm_start: 缺定位 → oa_user_location_required', async () => {
  const sdk = makeSdk({ openid: USER, store: baseStore({ status: 'S3' }) });
  const { main } = loadIndex(sdk);
  const r = await main({ action: 'user_confirm_start', order_id: OID, mock_openid: USER }, {});
  assert.strictEqual(r.ok, false);
  assert.strictEqual(r.code, 'oa_user_location_required');
});

// 20. user_confirm_start: 仅需求方可用 → 耍伴调用 oa_uc_perm
test('user_confirm_start: 耍伴调用 → oa_uc_perm', async () => {
  const sdk = makeSdk({ openid: PARTNER, store: baseStore({ status: 'S3' }) });
  const { main } = loadIndex(sdk);
  const r = await main({ action: 'user_confirm_start', order_id: OID, mock_openid: PARTNER,
    user_confirm: { latitude: 30.5, longitude: 104.0 } }, {});
  assert.strictEqual(r.ok, false);
  assert.strictEqual(r.code, 'oa_uc_perm');
});

// 21. user_confirm_start: 非 S3 → oa_uc_status
test('user_confirm_start: 非 S3 → oa_uc_status', async () => {
  const sdk = makeSdk({ openid: USER, store: baseStore({ status: 'S2' }) });
  const { main } = loadIndex(sdk);
  const r = await main({ action: 'user_confirm_start', order_id: OID, mock_openid: USER,
    user_confirm: { latitude: 30.5, longitude: 104.0 } }, {});
  assert.strictEqual(r.ok, false);
  assert.strictEqual(r.code, 'oa_uc_status');
});

// 22. detail: 需求标题/详细描述透传(2026-10-16 新增展示) —— 拆分口径 = demand.remark 全角｜
//     A/B 侧 detail_ok 已按 KNOWN_EVOLUTION 登记(新增 demand_title/demand_desc 两键), 本例为其独立行为守护
test('detail: demand.remark「标题｜描述」→ 拆为 demand_title/demand_desc', async () => {
  const DID = 'b'.repeat(32);
  const sdk = makeSdk({ openid: USER, store: Object.assign(baseStore({ demand_id: DID }), {
    demand: { [DID]: { _id: DID, remark: '帮我遛狗｜每天两次，每次 30 分钟，小区内' } }
  }) });
  const { main } = loadIndex(sdk);
  const r = await main({ action: 'detail', order_id: OID, mock_openid: USER }, {});
  assert.strictEqual(r.ok, true);
  assert.strictEqual(r.data.demand_title, '帮我遛狗');
  assert.strictEqual(r.data.demand_desc, '每天两次，每次 30 分钟，小区内');
  assert.strictEqual(r.data.order_id, OID, '既有返回字段不受影响');
});

// 23. detail: 拆分口径边界 —— remark 无｜仅标题(desc 空) / 历史单无 demand_id(两值兜底空, 不抛错)
test('detail: remark 无｜ / 无 demand_id → 两字段兜底为空', async () => {
  const DID = 'c'.repeat(32);
  const sdk1 = makeSdk({ openid: USER, store: Object.assign(baseStore({ demand_id: DID }), {
    demand: { [DID]: { _id: DID, remark: '只填了标题' } }
  }) });
  const r1 = await loadIndex(sdk1).main({ action: 'detail', order_id: OID, mock_openid: USER }, {});
  assert.strictEqual(r1.ok, true);
  assert.strictEqual(r1.data.demand_title, '只填了标题');
  assert.strictEqual(r1.data.demand_desc, '');

  const sdk2 = makeSdk({ openid: USER, store: baseStore() });   // 历史单: order_main 无 demand_id
  const r2 = await loadIndex(sdk2).main({ action: 'detail', order_id: OID, mock_openid: USER }, {});
  assert.strictEqual(r2.ok, true);
  assert.strictEqual(r2.data.demand_title, '');
  assert.strictEqual(r2.data.demand_desc, '');
});

// 24. my_orders: 订单含 demand_id → 批量反查 demand 拆出 demand_title/demand_desc(2026-10-17 新增展示)
//     A/B 侧 my_orders_* 已按 KNOWN_EVOLUTION 登记(列表项新增两键), 本例为其独立行为守护
test('my_orders: 订单含 demand_id → demand.remark 拆为 demand_title/demand_desc', async () => {
  const DID = 'd'.repeat(32);
  const sdk = makeSdk({ openid: USER, store: {
    admin_config: { global: { env: 'dev', dev_until: DEV_UNTIL } },
    order_main: { [OID]: { _id: OID, status: 'S2', user_openid: USER, partner_openid: PARTNER, created_at: 1, content_options: ['遛狗'], demand_id: DID, is_deleted: false } },
    demand: { [DID]: { _id: DID, remark: '帮我遛狗｜每天两次，每次 30 分钟，小区内' } }
  } });
  const { main } = loadIndex(sdk);
  const r = await main({ action: 'my_orders', role: 'user', filter: 'all', page: 1, page_size: 20, mock_openid: USER }, {});
  assert.strictEqual(r.ok, true);
  const item = (r.data.list || []).find((x) => x.item_type === 'order');
  assert.ok(item, '应返回订单项');
  assert.strictEqual(item.demand_title, '帮我遛狗');
  assert.strictEqual(item.demand_desc, '每天两次，每次 30 分钟，小区内');
  assert.strictEqual(item.order_id, OID, '既有字段不受影响');
});

// 25. my_orders: 无 demand_id / demand 查不到 → 标题兜底 content_options[0]、描述空(不抛错)
test('my_orders: 无 demand_id → 标题兜底 content_options[0]、描述空', async () => {
  const sdk = makeSdk({ openid: USER, store: {
    admin_config: { global: { env: 'dev', dev_until: DEV_UNTIL } },
    order_main: { [OID]: { _id: OID, status: 'S2', user_openid: USER, partner_openid: PARTNER, created_at: 1, content_options: ['遛狗', '喂食'], is_deleted: false } }
  } });
  const { main } = loadIndex(sdk);
  const r = await main({ action: 'my_orders', role: 'user', filter: 'all', page: 1, page_size: 20, mock_openid: USER }, {});
  assert.strictEqual(r.ok, true);
  const item = (r.data.list || []).find((x) => x.item_type === 'order');
  assert.ok(item);
  assert.strictEqual(item.demand_title, '遛狗');
  assert.strictEqual(item.demand_desc, '');
});

// 25b. my_orders 承接视角细分 tab(2026-10-28 新增): confirm=S1 / done=S5,S8,S9 / canceled=S6
test('my_orders: 承接视角 filter confirm/done/canceled 状态映射', async () => {
  const mk = (id, status) => ({ _id: id, status, user_openid: USER, partner_openid: PARTNER, created_at: 1, content_options: ['遛狗'], is_deleted: false });
  const store = {
    admin_config: { global: { env: 'dev', dev_until: DEV_UNTIL } },
    order_main: {
      ['a1'.repeat(16)]: mk('a1'.repeat(16), 'S1'),
      ['b2'.repeat(16)]: mk('b2'.repeat(16), 'S5'),
      ['c3'.repeat(16)]: mk('c3'.repeat(16), 'S8'),
      ['d4'.repeat(16)]: mk('d4'.repeat(16), 'S9'),
      ['e5'.repeat(16)]: mk('e5'.repeat(16), 'S6'),
      ['f6'.repeat(16)]: mk('f6'.repeat(16), 'S3')
    }
  };
  const sdk = makeSdk({ openid: PARTNER, store });
  const { main } = loadIndex(sdk);
  const statusesOf = async (filter) => {
    const r = await main({ action: 'my_orders', role: 'partner', filter, page: 1, page_size: 20, mock_openid: PARTNER }, {});
    assert.strictEqual(r.ok, true);
    return (r.data.list || []).filter((x) => x.item_type === 'order').map((x) => x.status).sort();
  };
  assert.deepStrictEqual(await statusesOf('confirm'), ['S1'], '待确认 = S1');
  assert.deepStrictEqual(await statusesOf('done'), ['S5', 'S8', 'S9'], '已完成 = S5 + 终态 S8/S9');
  assert.deepStrictEqual(await statusesOf('canceled'), ['S6'], '已取消 = S6');
});

// 26. notice_list: 通知关联订单含 demand_id → 反查 demand 拆出 demand_title/demand_desc(2026-10-17)
//     A/B 侧 notice_list 已按 KNOWN_EVOLUTION 登记(新增两键), 本例为其独立行为守护
test('notice_list: 通知关联订单 → demand.remark 拆为 demand_title/demand_desc', async () => {
  const DID = 'd'.repeat(32);
  const NID = 'n'.repeat(32);
  const sdk = makeSdk({ openid: USER, store: {
    admin_config: { global: { env: 'dev', dev_until: DEV_UNTIL } },
    system_notice: { [NID]: { _id: NID, to_openid: USER, order_id: OID, title: '抢单提醒', read: false, created_at: 1 } },
    order_main: { [OID]: { _id: OID, status: 'S2', user_openid: USER, partner_openid: PARTNER, content_options: ['遛狗'], demand_id: DID } },
    demand: { [DID]: { _id: DID, remark: '帮我遛狗｜每天两次' } }
  } });
  const { main } = loadIndex(sdk);
  const r = await main({ action: 'notice_list', limit: 20, mock_openid: USER }, {});
  assert.strictEqual(r.ok, true);
  const n = (r.data.list || [])[0];
  assert.ok(n, '应返回通知条目');
  assert.strictEqual(n.demand_title, '帮我遛狗');
  assert.strictEqual(n.demand_desc, '每天两次');
  assert.strictEqual(n.title, '抢单提醒', '既有字段不受影响');
});

test('notice_list: error_scan 巡检通知不展示且不计未读', async () => {
  const sdk = makeSdk({ openid: USER, store: {
    admin_config: { global: { env: 'dev', dev_until: DEV_UNTIL } },
    system_notice: {
      e1: { _id: 'e1', to_openid: USER, order_id: '', type: 'error_scan', title: '巡检报告', read: false, created_at: 2 },
      d1: { _id: 'd1', to_openid: USER, order_id: '', type: 'demand_grab', title: '有新需求可接单', read: false, created_at: 1 }
    }
  } });
  const { main } = loadIndex(sdk);
  const r = await main({ action: 'notice_list', limit: 20, mock_openid: USER }, {});
  assert.strictEqual(r.ok, true);
  assert.strictEqual(r.data.list.length, 1);
  assert.strictEqual(r.data.list[0].type, 'demand_grab');
  const c = sdk.calls.find((x) => x.method === 'where.count' && x.name === 'system_notice');
  assert.ok(c, '应发起未读 count');
  assert.strictEqual(c.query.type.__sentinel, 'neq', '未读计数须排除 error_scan');
  assert.strictEqual(c.query.type.args[0], 'error_scan');
});

// 27. change_apply 成功路径(发单人改「时间」) + confirm_comm 已配模板且耍伴已授权 → 订阅消息真发 1 次
//     覆盖 §10「成功路径必须走通」: 断言返回值 + 副作用(订阅发送被调用), 不只覆盖错误码分支
//     2026-12-07 T-31.0: update_item 入口已下线, 本用例改由等价链路 change_apply 承接订阅消息覆盖
test('change_apply: 发单人改时间 → 写入在途变更且向耍伴发 confirm_comm 订阅消息', async () => {
  const sdk = makeSdk({ openid: USER, store: commStore({
    sub_msg_templates: { confirm_comm: { tmpl_id: 'TMPL_CONFIRM_COMM', fields: { thing1: 'comm_item', time2: 'comm_time' } } }
  }) });
  let sent = 0; let sentTo = ''; let sentPage = '';
  sdk.openapi.subscribeMessage.send = async (o) => { sent++; sentTo = o.touser; sentPage = o.page; return { errMsg: 'send:ok' }; };
  const { main } = loadIndex(sdk);
  const r = await main({ action: 'change_apply', order_id: OID, field: 'time', value: Date.now() + 3600000, reason: '临时调整服务时间', mock_openid: USER }, {});
  assert.strictEqual(r.ok, true);
  assert.ok(r.data && r.data.token, '应返回变更 token');
  assert.strictEqual(sent, 1, '应发出 1 条订阅消息');
  assert.strictEqual(sentTo, PARTNER, '收件人应为耍伴');
  assert.ok(String(sentPage).indexOf('chat') >= 0, '落地页应指向聊天页');
});

// 28. change_apply 未配 confirm_comm 模板 → 静默降级: 不阻断主流程、不发订阅(端内弹窗仍生效)
test('change_apply: 未配 confirm_comm → 静默降级不发订阅消息', async () => {
  const sdk = makeSdk({ openid: USER, store: commStore() });
  let sent = 0;
  sdk.openapi.subscribeMessage.send = async () => { sent++; return { errMsg: 'send:ok' }; };
  const { main } = loadIndex(sdk);
  const r = await main({ action: 'change_apply', order_id: OID, field: 'time', value: Date.now() + 3600000, reason: '临时调整服务时间', mock_openid: USER }, {});
  assert.strictEqual(r.ok, true);
  assert.strictEqual(sent, 0, '未配模板不应调用订阅发送');
});

// 26. chat_poll(2026-10-26 用量治理): 四确认 + 未读通知合并为 1 次调用, 供聊天页 60s 轮询
test('chat_poll: with_confirm+with_notice → 一次返回确认单与未读通知', async () => {
  const store = commStore();
  store.system_notice = {
    n1: { _id: 'n1', to_openid: USER, order_id: OID, read: false, type: 'paid', title: '对方已支付', body: '', created_at: 100, is_deleted: false },
    n2: { _id: 'n2', to_openid: USER, order_id: OID, read: true, type: 'tip', title: '旧通知', body: '', created_at: 90, is_deleted: false }
  };
  const sdk = makeSdk({ openid: USER, store });
  const { main } = loadIndex(sdk);
  const r = await main({ action: 'chat_poll', order_id: OID, with_confirm: true, with_notice: true, mock_openid: USER }, {});
  assert.strictEqual(r.ok, true);
  assert.strictEqual(r.data.confirmation.order_id, OID, '应带回四确认数据');
  assert.strictEqual(r.data.notices.has_new, true);
  assert.strictEqual(r.data.notices.list.length, 1, '只返回未读通知');
  assert.strictEqual(r.data.notices.list[0].id, 'n1');
});

test('chat_poll: 不带开关 → 不查确认单/通知, 返回空 data', async () => {
  const sdk = makeSdk({ openid: USER, store: commStore() });
  const { main } = loadIndex(sdk);
  const r = await main({ action: 'chat_poll', order_id: OID, mock_openid: USER }, {});
  assert.strictEqual(r.ok, true);
  assert.deepStrictEqual(r.data, {});
});

// 27. writeNotice 去重合并(2026-10-30): 同收件人+同单+同类型未读通知再次触发 → update 顺延 created_at(列表可置顶)
test('writeNotice: 合并更新顺延 created_at, 通知列表可置顶', async () => {
  const NID = 'n'.repeat(32);
  const OLD = Date.now() - 30 * 60 * 1000;
  const store = baseStore();
  store.system_notice = {
    [NID]: { _id: NID, to_openid: PARTNER, order_id: OID, type: 'nudge', read: false, title: '旧催办', body: '旧', created_at: OLD, updated_at: OLD }
  };
  const sdk = makeSdk({ openid: USER, store });
  const { main } = loadIndex(sdk);
  const r = await main({ action: 'nudge_partner', order_id: OID, mock_openid: USER }, {});
  assert.strictEqual(r.ok, true);
  const upd = (sdk.writes.system_notice || []).find((w) => w.doc === NID);
  assert.ok(upd, '同类型未读通知应走 doc.update 合并');
  assert.strictEqual(typeof upd.data.created_at, 'number');
  assert.ok(upd.data.created_at > OLD, 'created_at 应顺延为最近一次提醒时间');
});

// ───────── 2026-11-04 四确认变更协商（change_apply / change_respond）─────────
// 口径 D1-D6：其他不计位、S2 后不开放、拒绝/超时不清确认位、不顺延 S1、每项≤2/全单≤4、费用直接改总额
function s1Store(extra, conf) {
  const s = {
    admin_config: { global: { env: 'dev', dev_until: DEV_UNTIL } },
    order_main: {
      [OID]: Object.assign({
        _id: OID, order_no: 'ORDTEST1', status: 'S1',
        user_openid: USER, partner_openid: PARTNER,
        created_at: Date.now() - 5 * 60 * 1000,
        start_time: Date.now() + 3600 * 1000,
        location: { name: '人民医院', latitude: 30, longitude: 120 },
        content_options: ['陪诊'], total_fen: 10000
      }, extra || {})
    }
  };
  if (conf) s.order_confirmations = { [conf._id]: conf };
  return s;
}
function confDoc(items, version) {
  return {
    _id: 'cfm' + '1'.repeat(29), order_id: OID, is_deleted: false,
    version: version || 2,
    items: items || {
      time: { value: Date.now() + 3600 * 1000, user_ok: true, partner_ok: true },
      location: { value: { name: '人民医院', latitude: 30, longitude: 120 }, user_ok: true, partner_ok: true },
      content: { value: ['陪诊'], user_ok: true, partner_ok: true },
      fee: { value: 10000, user_ok: true, partner_ok: true }
    }
  };
}

test('change_apply: 非五类事项直接拒绝（oa_bad_item）', async () => {
  const sdk = makeSdk({ openid: USER, store: s1Store() });
  const { main } = loadIndex(sdk);
  const r = await main({ action: 'change_apply', order_id: OID, field: 'status', value: 1, mock_openid: USER }, {});
  assert.strictEqual(r.ok, false);
  assert.strictEqual(r.code, 'oa_bad_item');
});

test('change_apply: 非参与方拒绝（oa_not_participant）', async () => {
  const OUTSIDER = 'z'.repeat(28);
  const sdk = makeSdk({ openid: OUTSIDER, store: s1Store() });
  const { main } = loadIndex(sdk);
  const r = await main({ action: 'change_apply', order_id: OID, field: 'fee', value: 12000, mock_openid: OUTSIDER }, {});
  assert.strictEqual(r.code, 'oa_not_participant');
});

// 2026-11-05：勾选后又取消、最终内容与原值相同 → 拒绝，不生成空变更（不占配额）
test('change_apply: 与原值相同拒绝（oa_change_same）', async () => {
  const sdk = makeSdk({ openid: USER, store: s1Store() });
  const { main } = loadIndex(sdk);
  const r = await main({ action: 'change_apply', order_id: OID, field: 'content', value: ['陪诊'], mock_openid: USER }, {});
  assert.strictEqual(r.ok, false);
  assert.strictEqual(r.code, 'oa_change_same');
});

// ───────── P3-51(2026-11-17)：fee=订单总额，校验按 pricing_type 折算 ─────────
test('change_apply: hourly 折算区间内放行（rate 6000×2h → 区间 [6000,20000]）', async () => {
  const sdk = makeSdk({ openid: USER, store: s1Store({ pricing_type: 'hourly', rate_fen: 6000, duration_h: 2 }) });
  const { main } = loadIndex(sdk);
  const r = await main({ action: 'change_apply', order_id: OID, field: 'fee', value: 11000, mock_openid: USER }, {});
  assert.strictEqual(r.ok, true);
  const w = (sdk.writes.order_main || []).find((x) => x.where && x.where._id === OID);
  assert.strictEqual(w.data.pending_change.new_value, 11000, '折算区间内放行并写入申请值');
});
test('change_apply: hourly 折算区间外拒绝（25000 > 10000×2，oa_fee_out_of_range）', async () => {
  const sdk = makeSdk({ openid: USER, store: s1Store({ pricing_type: 'hourly', rate_fen: 6000, duration_h: 2 }) });
  const { main } = loadIndex(sdk);
  const r = await main({ action: 'change_apply', order_id: OID, field: 'fee', value: 25000, mock_openid: USER }, {});
  assert.strictEqual(r.ok, false);
  assert.strictEqual(r.code, 'oa_fee_out_of_range');
});
test('change_apply: fixed 区间留空放行（旧版 15000>10000 会拒，现 fixed 留空不钳制）', async () => {
  const sdk = makeSdk({ openid: USER, store: s1Store({ pricing_type: 'fixed', rate_fen: null }) });
  const { main } = loadIndex(sdk);
  const r = await main({ action: 'change_apply', order_id: OID, field: 'fee', value: 15000, mock_openid: USER }, {});
  assert.strictEqual(r.ok, true);
});

// 2026-11-05：S1 窗口已耗尽时发起 → expire_at 落在过去，拒绝避免"发起即超时"
test('change_apply: S1 窗口已耗尽拒绝发起（oa_change_window_closed）', async () => {
  const sdk = makeSdk({ openid: USER, store: s1Store({ created_at: Date.now() - 16 * 60 * 1000 }) });
  const { main } = loadIndex(sdk);
  const r = await main({ action: 'change_apply', order_id: OID, field: 'fee', value: 12000, mock_openid: USER }, {});
  assert.strictEqual(r.ok, false);
  assert.strictEqual(r.code, 'oa_change_window_closed');
});

test('change_apply: 已有在途变更拒绝重复发起（oa_change_pending）', async () => {
  const pending = { field: 'fee', by_openid: USER, by_role: 'user', token: 'tk', expire_at: Date.now() + 600000, created_at: Date.now() };
  const sdk = makeSdk({ openid: USER, store: s1Store({ pending_change: pending }) });
  const { main } = loadIndex(sdk);
  const r = await main({ action: 'change_apply', order_id: OID, field: 'time', value: Date.now() + 7200000, mock_openid: USER }, {});
  assert.strictEqual(r.code, 'oa_change_pending');
});

test('change_apply: 全单变更次数达上限拒绝（oa_change_limit）', async () => {
  const sdk = makeSdk({ openid: USER, store: s1Store({ change_counts: { _total: 4, time: 2, fee: 1, location: 1 } }) });
  const { main } = loadIndex(sdk);
  const r = await main({ action: 'change_apply', order_id: OID, field: 'content', value: ['取药'], mock_openid: USER }, {});
  assert.strictEqual(r.code, 'oa_change_limit');
});

test('change_apply: 成功写入 pending_change 且不立即改值', async () => {
  const sdk = makeSdk({ openid: USER, store: s1Store() });
  const { main } = loadIndex(sdk);
  const NEW = Date.now() + 7200000;
  const r = await main({ action: 'change_apply', order_id: OID, field: 'time', value: NEW, reason: '改到下午', mock_openid: USER }, {});
  assert.strictEqual(r.ok, true);
  const w = (sdk.writes.order_main || []).find((x) => x.where && x.where._id === OID);
  assert.ok(w, '应写入 order_main');
  assert.strictEqual(w.data.pending_change.new_value, NEW, '仅记录申请值,不落 start_time');
  assert.strictEqual(typeof w.data.start_time, 'undefined', '生效前不得改订单时间');
  assert.strictEqual(w.data.change_counts._total, 1);
});

test('change_respond: 不能处理自己发起的变更（oa_change_self）', async () => {
  const pending = { field: 'fee', by_openid: USER, by_role: 'user', token: 'tk', expire_at: Date.now() + 600000, new_value: 12000 };
  const sdk = makeSdk({ openid: USER, store: s1Store({ pending_change: pending }, confDoc()) });
  const { main } = loadIndex(sdk);
  const r = await main({ action: 'change_respond', order_id: OID, decision: 'accept', token: 'tk', mock_openid: USER }, {});
  assert.strictEqual(r.code, 'oa_change_self');
});

test('change_respond: 超时反馈按自动拒绝收口（oa_change_expired）', async () => {
  const pending = { field: 'fee', by_openid: USER, by_role: 'user', token: 'tk', expire_at: Date.now() - 1000, new_value: 12000 };
  const sdk = makeSdk({ openid: PARTNER, store: s1Store({ pending_change: pending }, confDoc()) });
  const { main } = loadIndex(sdk);
  const r = await main({ action: 'change_respond', order_id: OID, decision: 'accept', token: 'tk', mock_openid: PARTNER }, {});
  assert.strictEqual(r.code, 'oa_change_expired');
  const w = (sdk.writes.order_main || []).find((x) => x.where && x.where._id === OID);
  assert.ok(w && 'pending_change' in w.data, '超时应清除在途变更');
  assert.strictEqual(typeof w.data.total_fen, 'undefined', '超时不得改值');
  const au = (sdk.writes.audit_log || []).map((x) => x.data && x.data.action);
  assert.ok(au.indexOf('order_change_expire') >= 0, '超时收口应留审计');
});

test('change_respond: 订单 CAS 落空时回滚确认单重置（不留新值旧订单）', async () => {
  const NEW = Date.now() + 7200000;
  const pending = { field: 'time', by_openid: USER, by_role: 'user', token: 'tk', expire_at: Date.now() + 600000, new_value: NEW };
  const conf = confDoc();
  const sdk = makeSdk({
    openid: PARTNER, store: s1Store({ pending_change: pending }, conf),
    updateCount: (name) => (name === 'order_main' ? 0 : 1)
  });
  const { main } = loadIndex(sdk);
  const r = await main({ action: 'change_respond', order_id: OID, decision: 'accept', token: 'tk', mock_openid: PARTNER }, {});
  assert.strictEqual(r.code, 'oa_conflict');
  const cws = sdk.writes.order_confirmations || [];
  assert.strictEqual(cws.length, 2, '应先重置后回滚');
  assert.strictEqual(cws[1].data.items.time.value, conf.items.time.value, '回滚为旧值');
  assert.strictEqual(cws[1].data.items.time.user_ok, true, '回滚恢复原确认位');
});

test('change_respond: 超时分支 CAS 落空时返回冲突而非“已超时”（oa_conflict）', async () => {
  const pending = { field: 'fee', by_openid: USER, by_role: 'user', token: 'tk', expire_at: Date.now() - 1000, new_value: 12000 };
  const sdk = makeSdk({
    openid: PARTNER, store: s1Store({ pending_change: pending }, confDoc()),
    updateCount: (name) => (name === 'order_main' ? 0 : 1)
  });
  const { main } = loadIndex(sdk);
  const r = await main({ action: 'change_respond', order_id: OID, decision: 'accept', token: 'tk', mock_openid: PARTNER }, {});
  assert.strictEqual(r.code, 'oa_conflict');
});

test('change_apply / confirm_item / confirm_all: 有在途变更时一律暂停（oa_change_pending）', async () => {
  const pending = { field: 'fee', by_openid: USER, by_role: 'user', token: 'tk', expire_at: Date.now() + 600000, new_value: 12000 };
  const sdk = makeSdk({ openid: USER, store: s1Store({ pending_change: pending }, confDoc()) });
  const { main } = loadIndex(sdk);
  const a = await main({ action: 'change_apply', order_id: OID, field: 'time', value: Date.now() + 7200000, reason: '临时调整服务时间', mock_openid: USER }, {});
  assert.strictEqual(a.code, 'oa_change_pending');
  const b = await main({ action: 'confirm_item', order_id: OID, item: 'time', mock_openid: USER }, {});
  assert.strictEqual(b.code, 'oa_change_pending');
  const c = await main({ action: 'confirm_all', order_id: OID, mock_openid: USER }, {});
  assert.strictEqual(c.code, 'oa_change_pending');
});

test('change_respond: 接受后变更项双确认、其余三项保持原确认位（accept）', async () => {
  const NEW = Date.now() + 7200000;
  const pending = { field: 'time', by_openid: USER, by_role: 'user', token: 'tk', expire_at: Date.now() + 600000, new_value: NEW };
  const sdk = makeSdk({ openid: PARTNER, store: s1Store({ pending_change: pending }, confDoc()) });
  const { main } = loadIndex(sdk);
  const r = await main({ action: 'change_respond', order_id: OID, decision: 'accept', token: 'tk', mock_openid: PARTNER }, {});
  assert.strictEqual(r.ok, true);
  assert.strictEqual(r.data.bits_reset, false, '2026-11-22 起不再全量重置');
  assert.strictEqual(r.data.item_confirmed, true, '变更项视为双方已确认');
  const cw = (sdk.writes.order_confirmations || [])[0];
  assert.ok(cw, '应先写确认单');
  assert.strictEqual(cw.data.items.time.value, NEW, '确认单时间值同步为新值');
  assert.strictEqual(cw.data.items.time.user_ok, true, '接受方视为已确认');
  assert.strictEqual(cw.data.items.time.partner_ok, true, '发起方已声明新值，视为已确认');
  assert.strictEqual(cw.data.items.fee.user_ok, true, '未变更项保持原确认位');
  assert.strictEqual(cw.data.items.location.partner_ok, true, '未变更项保持原确认位');
  const ow = (sdk.writes.order_main || []).find((x) => x.where && x.where._id === OID);
  assert.strictEqual(ow.data.start_time, NEW, '接受后订单时间生效');
  assert.ok('pending_change' in ow.data, '应清在途变更');
});

test('change_respond: 费用变更接受后费用位双确认，其余三项保持原确认位', async () => {
  const NEW_FEE = 12000;
  const pending = { field: 'fee', by_openid: USER, by_role: 'user', token: 'tk', expire_at: Date.now() + 600000, new_value: NEW_FEE };
  const sdk = makeSdk({ openid: PARTNER, store: s1Store({ pending_change: pending }, confDoc()) });
  const { main } = loadIndex(sdk);
  const r = await main({ action: 'change_respond', order_id: OID, decision: 'accept', token: 'tk', mock_openid: PARTNER }, {});
  assert.strictEqual(r.ok, true);
  const cw = (sdk.writes.order_confirmations || [])[0];
  assert.ok(cw, '应先写确认单');
  assert.strictEqual(cw.data.items.fee.value, NEW_FEE, '确认单费用值同步为新价');
  assert.strictEqual(cw.data.items.fee.user_ok, true, '接受方视为已确认费用');
  assert.strictEqual(cw.data.items.fee.partner_ok, true, '发起方已声明新价，视为已确认');
  assert.strictEqual(cw.data.items.time.user_ok, true, '未变更项保持原确认位');
  assert.strictEqual(cw.data.items.location.partner_ok, true, '未变更项保持原确认位');
  assert.strictEqual(cw.data.items.content.user_ok, true, '未变更项保持原确认位');
  const ow = (sdk.writes.order_main || []).find((x) => x.where && x.where._id === OID);
  assert.strictEqual(ow.data.total_fen, NEW_FEE, '订单总额生效');
});

test('change_respond: 接受后八位全齐立即推进 S0 待支付并通知双方', async () => {
  const NEW = Date.now() + 7200000;
  const pending = { field: 'time', by_openid: USER, by_role: 'user', token: 'tk', expire_at: Date.now() + 600000, new_value: NEW };
  const sdk = makeSdk({ openid: PARTNER, store: s1Store({ pending_change: pending }, confDoc()) });
  const { main } = loadIndex(sdk);
  const r = await main({ action: 'change_respond', order_id: OID, decision: 'accept', token: 'tk', mock_openid: PARTNER }, {});
  assert.strictEqual(r.ok, true);
  assert.strictEqual(r.data.status, 'S0', '八位全齐应进待支付');
  const s0 = (sdk.writes.order_main || []).find((x) => x.data && x.data.status === 'S0');
  assert.ok(s0, '应写 S0 状态');
  assert.ok(Number(s0.data.pay_expire_at) > Date.now(), '应设置支付截止时间');
  const payNotice = (sdk.writes.system_notice || []).find((x) => x.add && x.data.type === 'confirm_done' && x.data.action_key === 'jump_pay');
  assert.ok(payNotice, '付款方应收到 jump_pay 通知');
});

test('confirm_item: 幂等分支八位全齐时补推进 S0（防卡单）', async () => {
  const sdk = makeSdk({ openid: USER, store: s1Store({}, confDoc()) });
  const { main } = loadIndex(sdk);
  const r = await main({ action: 'confirm_item', order_id: OID, item: 'time', mock_openid: USER }, {});
  assert.strictEqual(r.ok, true);
  assert.strictEqual(r.data.idempotent, true);
  assert.strictEqual(r.data.status, 'S0', '已全齐应补推进待支付');
  const s0 = (sdk.writes.order_main || []).find((x) => x.data && x.data.status === 'S0');
  assert.ok(s0, '应写 S0 状态');
});

// 2026-12-03 6c C-P2-2: confirm_item/confirm_all 写入须带 version OCC, 并发改值后确认应冲突(不套用未审阅新值)
test('confirm_item: 确认单 version 已变 → oa_conflict 且 where 带 version 条件', async () => {
  const sdk = makeSdk({ openid: USER, store: commStore(), updateCount: 0 });
  const { main } = loadIndex(sdk);
  const r = await main({ action: 'confirm_item', order_id: OID, item: 'time', mock_openid: USER }, {});
  assert.strictEqual(r.ok, false);
  assert.strictEqual(r.code, 'oa_conflict');
  const cw = (sdk.writes.order_confirmations || [])[0];
  assert.ok(cw, '应发起确认单写入');
  assert.strictEqual(cw.where.version, 1, 'where 须带 version 条件(回退去掉则本断言失败)');
});

test('confirm_all: 确认单 version 已变 → oa_conflict 且 where 带 version 条件', async () => {
  const sdk = makeSdk({ openid: USER, store: commStore(), updateCount: 0 });
  const { main } = loadIndex(sdk);
  const r = await main({ action: 'confirm_all', order_id: OID, mock_openid: USER }, {});
  assert.strictEqual(r.ok, false);
  assert.strictEqual(r.code, 'oa_conflict');
  const cw = (sdk.writes.order_confirmations || [])[0];
  assert.ok(cw, '应发起确认单写入');
  assert.strictEqual(cw.where.version, 1, 'where 须带 version 条件(回退去掉则本断言失败)');
});

// 2026-12-07 T-31.0: update_item 入口下线(前端零调用), 修改确认项统一走 change_apply;
// 「只改变更项、其余确认位保持」语义由下方 change_respond 用例守护
test('update_item: 已下线 → oa_legacy_retired（改走 change_apply）', async () => {
  const sdk = makeSdk({ openid: USER, store: s1Store({}, confDoc()) });
  const { main } = loadIndex(sdk);
  const r = await main({ action: 'update_item', order_id: OID, item: 'time', value: Date.now() + 7200000, mock_openid: USER }, {});
  assert.strictEqual(r.ok, false);
  assert.strictEqual(r.code, 'oa_legacy_retired');
  assert.ok(!(sdk.writes.order_confirmations || [])[0], '下线后不得写确认单');
});

test('change_respond: 「其他」接受只记备注、不重置确认位（D1）', async () => {
  const pending = { field: 'other', by_openid: USER, by_role: 'user', token: 'tk', expire_at: Date.now() + 600000, new_value: '请带雨伞' };
  const sdk = makeSdk({ openid: PARTNER, store: s1Store({ pending_change: pending }, confDoc()) });
  const { main } = loadIndex(sdk);
  const r = await main({ action: 'change_respond', order_id: OID, decision: 'accept', token: 'tk', mock_openid: PARTNER }, {});
  assert.strictEqual(r.ok, true);
  assert.strictEqual(r.data.bits_reset, false);
  assert.strictEqual((sdk.writes.order_confirmations || []).length, 0, '其他项不得触碰确认单');
  const ow = (sdk.writes.order_main || []).find((x) => x.where && x.where._id === OID);
  assert.strictEqual(ow.data.extra_note, '请带雨伞');
});

// ───────── 2026-11-05 S2 已支付待履约「地点/内容」变更（s2_change_apply / s2_change_respond）─────────
// 口径：仅 S2；仅地点/内容；T<1h 禁止；原因≥10字；接受只改该项并置双确认，其余确认位保持原状
function s2Store(extra, conf) {
  const s = s1Store(Object.assign({ status: 'S2', start_time: Date.now() + 5 * 3600 * 1000 }, extra || {}), conf);
  return s;
}

test('s2_change_apply: 仅地点/内容，费用直接拒绝（oa_s2c_field）', async () => {
  const sdk = makeSdk({ openid: USER, store: s2Store() });
  const { main } = loadIndex(sdk);
  const r = await main({ action: 's2_change_apply', order_id: OID, field: 'fee', value: 12000, reason: '临时需要调整服务费用', mock_openid: USER }, {});
  assert.strictEqual(r.ok, false);
  assert.strictEqual(r.code, 'oa_s2c_field');
});

test('s2_change_apply: 非 S2 状态拒绝（oa_s2c_status）', async () => {
  const sdk = makeSdk({ openid: USER, store: s1Store() });
  const { main } = loadIndex(sdk);
  const r = await main({ action: 's2_change_apply', order_id: OID, field: 'location', value: { name: '新地点', latitude: 30, longitude: 120 }, reason: '医院临时更换了院区', mock_openid: USER }, {});
  assert.strictEqual(r.code, 'oa_s2c_status');
});

test('s2_change_apply: 距履约不足 1 小时拒绝（oa_s2c_blocked）', async () => {
  const sdk = makeSdk({ openid: USER, store: s2Store({ start_time: Date.now() + 30 * 60 * 1000 }) });
  const { main } = loadIndex(sdk);
  const r = await main({ action: 's2_change_apply', order_id: OID, field: 'location', value: { name: '新地点', latitude: 30, longitude: 120 }, reason: '医院临时更换了院区', mock_openid: USER }, {});
  assert.strictEqual(r.code, 'oa_s2c_blocked');
  // 2026-11-08 评审修复(B2): 临期拦截必须留审计，否则「到达被拦」与「未到达」不可区分
  const au = (sdk.writes.audit_log || []).find((x) => x.data && x.data.action === 'order_s2_change_block_near');
  assert.ok(au, '临期拦截应写审计 order_s2_change_block_near');
  assert.strictEqual(au.data.code, 'oa_s2c_blocked');
  assert.strictEqual(au.data.target_id, OID);
  assert.strictEqual(au.data.detail.field, 'location');
});

// 2026-11-08 D4-1 边界固化: 改期跨度校验（span > maxSpanH）必须拦截超大跨度
test('modify: 改期跨度超上限拒绝（oa_modify_span）', async () => {
  // 北京时间「4 天后 10:00」作为新服务时间（落在运营时段内），原服务时间倒推 1000 小时 ⇒ span 1000h > 任何合法上限(≤720)
  const CN = 8 * 3600 * 1000;
  const cnDayStart = Math.floor((Date.now() + CN) / 86400000) * 86400000 - CN;
  const newTs = cnDayStart + 4 * 86400000 + 10 * 3600 * 1000;
  const startTime = newTs - 1000 * 3600 * 1000;
  const sdk = makeSdk({ openid: USER, store: s2Store({ start_time: startTime, modify_count: 0 }) });
  const { main } = loadIndex(sdk);
  const r = await main({ action: 'modify', order_id: OID, new_start_time: newTs, reason: '临时有事需要推迟服务时间', mock_openid: USER }, {});
  assert.strictEqual(r.code, 'oa_modify_span');
  assert.strictEqual((sdk.writes.order_main || []).length, 0, '被拦截时不得写订单');
});

// 2026-11-10 评审补测(C1): modify_confirm 过期硬校验 —— 确认窗口到期后不得再同意成功
test('modify_confirm: 申请已超时 → oa_modify_expired 且不写订单', async () => {
  const now = Date.now();
  const sdk = makeSdk({ openid: PARTNER, store: s2Store({
    status: 'S2_5',
    pending_modify: {
      from_status: 'S2',
      new_start_time: now + 5 * 3600 * 1000,
      by_openid: USER,
      created_at: now - 11 * 60 * 1000,
      expire_at: now - 1000
    }
  }) });
  const { main } = loadIndex(sdk);
  const r = await main({ action: 'modify_confirm', order_id: OID, mock_openid: PARTNER }, {});
  assert.strictEqual(r.ok, false);
  assert.strictEqual(r.code, 'oa_modify_expired');
  assert.strictEqual((sdk.writes.order_main || []).length, 0, '过期被拒时不得写订单');
});

// P2-1(2026-11-25 双专家评审修复): 改期=时间项变更，按附录A#4 接受后仅 time 项双确认+同步新值，其余三项保持原确认位（原全量重置8位已作废）
test('modify_confirm: 接受后仅 time 双确认+同步新值，其余三项保持原确认位（附录A#4）', async () => {
  const CN = 8 * 3600 * 1000;
  const cnDayStart = Math.floor((Date.now() + CN) / 86400000) * 86400000 - CN;
  const NEW = cnDayStart + 2 * 86400000 + 12 * 3600 * 1000; // 2天后12点，落在运营时段内
  // 构造部分确认的确认单：location/content 为部分确认，验证 modify 后保持不变（旧代码会全量重置为 false）
  const conf = confDoc({
    time: { value: Date.now() + 3600 * 1000, user_ok: true, partner_ok: true },
    location: { value: { name: '人民医院', latitude: 30, longitude: 120 }, user_ok: true, partner_ok: false },
    content: { value: ['陪诊'], user_ok: false, partner_ok: true },
    fee: { value: 10000, user_ok: true, partner_ok: true }
  });
  const sdk = makeSdk({ openid: PARTNER, store: s2Store({
    status: 'S2_5',
    start_time: Date.now() + 3600 * 1000,
    pending_modify: { from_status: 'S2', new_start_time: NEW, by_openid: USER, expire_at: Date.now() + 600000 }
  }, conf) });
  const { main } = loadIndex(sdk);
  const r = await main({ action: 'modify_confirm', order_id: OID, mock_openid: PARTNER }, {});
  assert.strictEqual(r.ok, true, `改期接受应成功: ${JSON.stringify(r)}`);
  const cw = (sdk.writes.order_confirmations || [])[0];
  assert.ok(cw, '应写确认单');
  assert.strictEqual(cw.data.items.time.value, NEW, '确认单时间值同步为新值');
  assert.strictEqual(cw.data.items.time.user_ok, true, '时间项双确认-接受方');
  assert.strictEqual(cw.data.items.time.partner_ok, true, '时间项双确认-发起方');
  assert.strictEqual(cw.data.items.location.user_ok, true, '未变更项 location 保持原确认位');
  assert.strictEqual(cw.data.items.location.partner_ok, false, '未变更项 location 保持原确认位（不得被重置）');
  assert.strictEqual(cw.data.items.content.user_ok, false, '未变更项 content 保持原确认位（不得被重置）');
  assert.strictEqual(cw.data.items.content.partner_ok, true, '未变更项 content 保持原确认位');
  assert.strictEqual(cw.data.items.fee.user_ok, true, '未变更项 fee 保持原确认位');
});

test('s2_change_apply: 变更原因不足 10 字拒绝（oa_s2c_reason）', async () => {
  const sdk = makeSdk({ openid: USER, store: s2Store() });
  const { main } = loadIndex(sdk);
  const r = await main({ action: 's2_change_apply', order_id: OID, field: 'location', value: { name: '新地点', latitude: 30, longitude: 120 }, reason: '换地方', mock_openid: USER }, {});
  assert.strictEqual(r.code, 'oa_s2c_reason');
});

// 2026-11-10 评审补测: 原因空格/标点绕过 + 结构化类型必填
test('s2_change_apply: 原因仅空格标点拒绝（oa_s2c_reason）', async () => {
  const sdk = makeSdk({ openid: USER, store: s2Store() });
  const { main } = loadIndex(sdk);
  const r = await main({ action: 's2_change_apply', order_id: OID, field: 'location', value: { name: '新地点', latitude: 30, longitude: 120 }, reason: '          ...，。', reason_type: 'location_change', mock_openid: USER }, {});
  assert.strictEqual(r.code, 'oa_s2c_reason');
});

test('s2_change_apply: 原因类型缺失拒绝（oa_s2c_reason_type）', async () => {
  const sdk = makeSdk({ openid: USER, store: s2Store() });
  const { main } = loadIndex(sdk);
  const r = await main({ action: 's2_change_apply', order_id: OID, field: 'location', value: { name: '新地点', latitude: 30, longitude: 120 }, reason: '医院临时更换就诊院区', mock_openid: USER }, {});
  assert.strictEqual(r.code, 'oa_s2c_reason_type');
});

test('s2_change_apply: 与原值相同拒绝（oa_s2c_same）', async () => {
  const sdk = makeSdk({ openid: USER, store: s2Store() });
  const { main } = loadIndex(sdk);
  const r = await main({ action: 's2_change_apply', order_id: OID, field: 'content', value: ['陪诊'], reason: '内容需要重新协商确认', mock_openid: USER }, {});
  assert.strictEqual(r.code, 'oa_s2c_same');
});

test('s2_change_apply: 成功写入 stage=S2 的在途变更且不立即改值', async () => {
  const NEW_LOC = { name: '新院区', latitude: 30.1, longitude: 120.1 };
  const sdk = makeSdk({ openid: USER, store: s2Store() });
  const { main } = loadIndex(sdk);
  const r = await main({ action: 's2_change_apply', order_id: OID, field: 'location', value: NEW_LOC, reason: '医院临时更换就诊院区', reason_type: 'location_change', mock_openid: USER }, {});
  assert.strictEqual(r.ok, true);
  const w = (sdk.writes.order_main || []).find((x) => x.where && x.where._id === OID);
  assert.strictEqual(w.data.pending_change.stage, 'S2');
  assert.strictEqual(w.data.pending_change.new_value.name, '新院区', '仅记录申请值');
  assert.strictEqual(typeof w.data.location, 'undefined', '生效前不得改订单地点');
  assert.strictEqual(w.data.s2_change_counts._total, 1);
});

test('s2_change_respond: 非本阶段在途变更拒绝（oa_s2c_none）', async () => {
  const pending = { field: 'fee', by_openid: USER, by_role: 'user', token: 'tk', expire_at: Date.now() + 600000, new_value: 12000 };
  const sdk = makeSdk({ openid: PARTNER, store: s2Store({ pending_change: pending }, confDoc()) });
  const { main } = loadIndex(sdk);
  const r = await main({ action: 's2_change_respond', order_id: OID, decision: 'accept', token: 'tk', mock_openid: PARTNER }, {});
  assert.strictEqual(r.code, 'oa_s2c_none');
});

test('s2_change_respond: 接受只改地点并置双确认，其余确认位保持原状（不重置）', async () => {
  const NEW_LOC = { name: '新院区', latitude: 30.1, longitude: 120.1 };
  const pending = { stage: 'S2', field: 'location', by_openid: USER, by_role: 'user', token: 'tk', expire_at: Date.now() + 600000, new_value: NEW_LOC };
  const sdk = makeSdk({ openid: PARTNER, store: s2Store({ pending_change: pending }, confDoc()) });
  const { main } = loadIndex(sdk);
  const r = await main({ action: 's2_change_respond', order_id: OID, decision: 'accept', token: 'tk', mock_openid: PARTNER }, {});
  assert.strictEqual(r.ok, true);
  const cw = (sdk.writes.order_confirmations || [])[0];
  assert.strictEqual(cw.data.items.location.value.name, '新院区');
  assert.strictEqual(cw.data.items.location.user_ok, true, '变更项双确认');
  assert.strictEqual(cw.data.items.location.partner_ok, true, '变更项双确认');
  assert.strictEqual(cw.data.items.time.user_ok, true, '其余确认位保持原状');
  assert.strictEqual(cw.data.items.fee.partner_ok, true, '其余确认位保持原状');
  const ow = (sdk.writes.order_main || []).find((x) => x.where && x.where._id === OID);
  assert.strictEqual(ow.data.location.name, '新院区', '接受后订单地点生效');
  assert.ok('pending_change' in ow.data, '应清在途变更');
});

test('modify: 选回原服务时间拒绝（oa_modify_same）', async () => {
  const ST = Date.now() + 5 * 3600 * 1000;
  const sdk = makeSdk({ openid: PARTNER, store: s2Store({ start_time: ST, modify_count: 0 }) });
  const { main } = loadIndex(sdk);
  const r = await main({ action: 'modify', order_id: OID, new_start_time: ST, mock_openid: PARTNER }, {});
  assert.strictEqual(r.ok, false);
  assert.strictEqual(r.code, 'oa_modify_same');
});

// 2026-11-10 评审补测: 改期原因必填 + 类型必选
test('modify: 原因不足 10 字拒绝（oa_modify_reason）', async () => {
  const ST = Date.now() + 5 * 3600 * 1000;
  // 北京时间「2 天后 12:00」——落在运营时段内且跨度 ≤72h, 以触达原因校验分支
  const CN = 8 * 3600 * 1000;
  const cnDayStart = Math.floor((Date.now() + CN) / 86400000) * 86400000 - CN;
  const newTs = cnDayStart + 2 * 86400000 + 12 * 3600 * 1000;
  const sdk = makeSdk({ openid: USER, store: s2Store({ start_time: ST, modify_count: 0 }) });
  const { main } = loadIndex(sdk);
  const r = await main({ action: 'modify', order_id: OID, new_start_time: newTs, reason: '太短', reason_type: 'time_conflict', mock_openid: USER }, {});
  assert.strictEqual(r.code, 'oa_modify_reason');
});

test('modify: 原因类型缺失拒绝（oa_modify_reason_type）', async () => {
  const ST = Date.now() + 5 * 3600 * 1000;
  // 北京时间「2 天后 12:00」——落在运营时段内且跨度 ≤72h, 以触达原因校验分支
  const CN = 8 * 3600 * 1000;
  const cnDayStart = Math.floor((Date.now() + CN) / 86400000) * 86400000 - CN;
  const newTs = cnDayStart + 2 * 86400000 + 12 * 3600 * 1000;
  const sdk = makeSdk({ openid: USER, store: s2Store({ start_time: ST, modify_count: 0 }) });
  const { main } = loadIndex(sdk);
  const r = await main({ action: 'modify', order_id: OID, new_start_time: newTs, reason: '项目进度未完成需调整服务时间', mock_openid: USER }, {});
  assert.strictEqual(r.code, 'oa_modify_reason_type');
});

// 2026-11-14 通知时效评审修复: 改期申请通知 type 独立化 modify→modify_apply —— 成功路径必须落库独立 type, 不再与四确认修改(action_confirm type='modify')撞车互吞
test('modify: 申请成功 → 落库通知 type=modify_apply（与四确认修改不再同 type）', async () => {
  const ST = Date.now() + 5 * 3600 * 1000;
  const CN = 8 * 3600 * 1000;
  const cnDayStart = Math.floor((Date.now() + CN) / 86400000) * 86400000 - CN;
  const newTs = cnDayStart + 2 * 86400000 + 12 * 3600 * 1000;
  const sdk = makeSdk({ openid: USER, store: s2Store({ start_time: ST, modify_count: 0 }) });
  const { main } = loadIndex(sdk);
  const r = await main({ action: 'modify', order_id: OID, new_start_time: newTs, reason: '临时有事需要推迟服务时间', reason_type: 'time_conflict', mock_openid: USER }, {});
  assert.strictEqual(r.ok, true, `改期申请应成功: ${JSON.stringify(r)}`);
  const notice = (sdk.writes.system_notice || []).find((w) => w.add && w.data.type === 'modify_apply');
  assert.ok(notice, '应落库 type=modify_apply 的改期申请通知');
  assert.strictEqual(notice.data.action_key, 'jump_accept_modify');
  assert.ok((sdk.writes.system_notice || []).every((w) => !w.add || w.data.type !== 'modify'), '不得再以旧 type=modify 落库改期申请');
});

// P3-31(2026-11-13 双专家评审修正版): extend 通道 reason_type 校验补入口用例（登记 §3.2，提前偿还）
// store: S3 + pricing_type='fixed'(加时金额恒 0 合法, 避开 oa_extend_price) + 合法 reason(≥10 有效字, 避开 oa_extend_reason)
// 校验链: reasonQuality(:244) → normalizeReasonType(:247) → checkText(:249, mock msgSecCheck 放行) → CAS(无 status 字段不触发白名单)
test('extend: 原因类型缺失拒绝（oa_extend_reason_type）', async () => {
  const sdk = makeSdk({ openid: USER, store: s1Store({ status: 'S3', pricing_type: 'fixed', duration_h: 2 }) });
  const { main } = loadIndex(sdk);
  const r = await main({ action: 'extend', order_id: OID, add_hours: 2, reason: '活动延长需要加时两小时', mock_openid: USER }, {});
  assert.strictEqual(r.ok, false);
  assert.strictEqual(r.code, 'oa_extend_reason_type');
});

test('extend: 2-20 字文案类型放行 → ok + CAS 写 pending_extend', async () => {
  const sdk = makeSdk({ openid: USER, store: s1Store({ status: 'S3', pricing_type: 'fixed', duration_h: 2 }) });
  const { main } = loadIndex(sdk);
  const r = await main({ action: 'extend', order_id: OID, add_hours: 2, reason: '活动延长需要加时两小时', reason_type: '临时加时安排', mock_openid: USER }, {});
  assert.strictEqual(r.ok, true, `2-20 字文案应放行: ${JSON.stringify(r)}`);
  assert.strictEqual(r.data.add_hours, 2);
  const w = (sdk.writes.order_main || []).find((x) => x.where && x.where._id === OID);
  assert.ok(w, '应 CAS 回写 order_main');
  assert.strictEqual(w.data.pending_extend.reason_type, '临时加时安排', '文案型 reason_type 应原样入库');
  assert.strictEqual(w.data.pending_extend.add_hours, 2);
  assert.ok((sdk.writes.system_notice || []).some((n) => n.add), '应写对方站内通知');
});

// 2026-11-15 T-10.4 前置：notice_poll 契约锁现状（无 server_now/since_ts，本轮仅固化形状）
test('notice_poll: 非法 order_id → oa_bad_order', async () => {
  const sdk = makeSdk({ openid: USER, store: baseStore() });
  const { main } = loadIndex(sdk);
  const r = await main({ action: 'notice_poll', order_id: 'not-a-32-hex' }, {});
  assert.strictEqual(r.ok, false);
  assert.strictEqual(r.code, 'oa_bad_order');
});

test('notice_poll: 有未读站内信 → has_new=true 且 list 字段形状固定', async () => {
  const store = baseStore();
  store.system_notice = {
    n1: { _id: 'n1', to_openid: USER, order_id: OID, read: false, type: 'modify_apply', title: 't', body: 'b', created_at: 1794700000000 }
  };
  const sdk = makeSdk({ openid: USER, store });
  const { main } = loadIndex(sdk);
  const r = await main({ action: 'notice_poll', order_id: OID }, {});
  assert.strictEqual(r.ok, true);
  assert.strictEqual(r.data.has_new, true);
  assert.ok(Array.isArray(r.data.list) && r.data.list.length === 1);
  assert.deepStrictEqual(Object.keys(r.data.list[0]).sort(), ['body', 'created_at', 'id', 'title', 'type']);
});

test('notice_poll: since_ts 只返回增量且 server_now 存在（缺省向后兼容）', async () => {
  const store = baseStore();
  store.system_notice = {
    a: { _id: 'a', to_openid: USER, order_id: OID, read: false, type: 't', title: 't', body: 'b', created_at: 1000 },
    b: { _id: 'b', to_openid: USER, order_id: OID, read: false, type: 't', title: 't', body: 'b', created_at: 2000 }
  };
  const sdk = makeSdk({ openid: USER, store });
  const { main } = loadIndex(sdk);
  const r1 = await main({ action: 'notice_poll', order_id: OID }, {});
  assert.strictEqual(r1.data.list.length, 2, '缺省 since_ts 应返回全部未读（旧前端行为不变）');
  assert.strictEqual(typeof r1.data.server_now, 'number');
  const r2 = await main({ action: 'notice_poll', order_id: OID, since_ts: 1500 }, {});
  assert.strictEqual(r2.data.list.length, 1, 'since_ts 应过滤掉更早的通知');
  assert.strictEqual(r2.data.list[0].id, 'b');
});

// 2026-11-24: select_confirmed_poll —— 耍伴被选定强制弹窗触发源(仅查本人未 ack 的 select_confirmed, 不联表)
// 2026-11-25 B+: 显隐真值改走独立字段 select_alert_acked, 与消息页 read 解耦(经验 1529186)
test('select_confirmed_poll: 无未 ack → has=false', async () => {
  const store = baseStore();
  store.system_notice = {};
  const sdk = makeSdk({ openid: USER, store });
  const { main } = loadIndex(sdk);
  const r = await main({ action: 'select_confirmed_poll' }, {});
  assert.strictEqual(r.ok, true);
  assert.strictEqual(r.data.has, false);
});

test('select_confirmed_poll: 未 ack → has=true(即使消息页已 read=true), demand_id 取自 action_payload', async () => {
  const DID = 'd'.repeat(32);
  const store = baseStore();
  store.system_notice = {
    sc1: { _id: 'sc1', to_openid: USER, type: 'select_confirmed', order_id: '', read: true, title: '你被选中了', body: '发布者已选择你', action_payload: { demand_id: DID }, created_at: 1794700000000 }
  };
  const sdk = makeSdk({ openid: USER, store });
  const { main } = loadIndex(sdk);
  const r = await main({ action: 'select_confirmed_poll' }, {});
  assert.strictEqual(r.ok, true);
  assert.strictEqual(r.data.has, true);
  assert.strictEqual(r.data.notice.id, 'sc1');
  assert.strictEqual(r.data.notice.demand_id, DID);
});

test('select_confirmed_poll: 只返回本人未 ack → 他人/已 ack 通知 has=false', async () => {
  const store = baseStore();
  store.system_notice = {
    other: { _id: 'other', to_openid: 'o_else', type: 'select_confirmed', action_payload: {}, created_at: 1 },
    acked: { _id: 'acked', to_openid: USER, type: 'select_confirmed', select_alert_acked: true, action_payload: {}, created_at: 2 }
  };
  const sdk = makeSdk({ openid: USER, store });
  const { main } = loadIndex(sdk);
  const r = await main({ action: 'select_confirmed_poll' }, {});
  assert.strictEqual(r.data.has, false);
});

// 2026-11-25 B+: select_confirmed_ack —— 点弹窗确定写独立 ack 字段 + 同步 read, 与消息页 notice_read 解耦
test('select_confirmed_ack: 缺 notice_id → oa_no_id', async () => {
  const sdk = makeSdk({ openid: USER, store: baseStore() });
  const { main } = loadIndex(sdk);
  const r = await main({ action: 'select_confirmed_ack' }, {});
  assert.strictEqual(r.ok, false);
  assert.strictEqual(r.code, 'oa_no_id');
});

test('select_confirmed_ack: 本人通知 → 写 select_alert_acked + read, updated=1', async () => {
  const store = baseStore();
  store.system_notice = { ack1: { _id: 'ack1', to_openid: USER, type: 'select_confirmed' } };
  const sdk = makeSdk({ openid: USER, store });
  const { main } = loadIndex(sdk);
  const r = await main({ action: 'select_confirmed_ack', notice_id: 'ack1' }, {});
  assert.strictEqual(r.ok, true);
  assert.strictEqual(r.data.updated, 1);
  const w = (sdk.writes.system_notice || []).find((x) => x.where && x.where._id === 'ack1');
  assert.ok(w, '应写入 system_notice');
  assert.strictEqual(w.data.select_alert_acked, true);
  assert.strictEqual(w.data.read, true);
  assert.ok(w.data.select_alert_acked_at > 0);
});

test('select_confirmed_ack: 他人通知 → to_openid 守卫, updated=0', async () => {
  const store = baseStore();
  store.system_notice = { ack2: { _id: 'ack2', to_openid: 'o_else', type: 'select_confirmed' } };
  const sdk = makeSdk({ openid: USER, store, updateCount: 0 });
  const { main } = loadIndex(sdk);
  const r = await main({ action: 'select_confirmed_ack', notice_id: 'ack2' }, {});
  assert.strictEqual(r.ok, true);
  assert.strictEqual(r.data.updated, 0);
});

// ── P3-③(2026-11): detail 投诉卡退款金额优先取 fund.refunded_fen(争议裁决实退), 回退 order.refund_fen(取消退款) ──
// action_query.js:132  refund_fen: Number(order.fund && order.fund.refunded_fen) || Number(order.refund_fen) || 0
// 旧逻辑仅 Number(order.refund_fen)||0, 争议退款已退金额无法在投诉卡正确展示
test('P3-③: detail complaint.refund_fen 优先取 fund.refunded_fen', async () => {
  const sdk = makeSdk({ openid: USER, store: baseStore({
    complaint_at: Date.now(),
    fund: { refunded_fen: 5000 },
    refund_fen: 0
  }) });
  const { main } = loadIndex(sdk);
  const r = await main({ action: 'detail', order_id: OID, mock_openid: USER }, {});
  assert.strictEqual(r.ok, true, `detail 应成功: ${JSON.stringify(r)}`);
  assert.ok(r.data.complaint, '订单有 complaint_at 应回传 complaintInfo');
  assert.strictEqual(r.data.complaint.refund_fen, 5000, '应优先取 fund.refunded_fen=5000, 而非 refund_fen=0');
});

test('P3-③: detail complaint.refund_fen 无 fund 时回退 order.refund_fen', async () => {
  const sdk = makeSdk({ openid: USER, store: baseStore({
    complaint_at: Date.now(),
    refund_fen: 3000
  }) });
  const { main } = loadIndex(sdk);
  const r = await main({ action: 'detail', order_id: OID, mock_openid: USER }, {});
  assert.strictEqual(r.ok, true, `detail 应成功: ${JSON.stringify(r)}`);
  assert.ok(r.data.complaint, '订单有 complaint_at 应回传 complaintInfo');
  assert.strictEqual(r.data.complaint.refund_fen, 3000, '无 fund 时应回退取 order.refund_fen=3000');
});

// C-P3-1(2026-12-03): detail 下发剔除 pending_modify/pending_extend/cancel_request.by_openid, 防泄露对方 openid;
// 前端只用 by_role(改期/加时) / by(取消), 不读 by_openid; 服务端内部判断仍直读库字段不受影响
test('C-P3-1: detail 不下发 pending_modify/pending_extend/cancel_request.by_openid, 但保留 by_role/by', async () => {
  const sdk = makeSdk({ openid: USER, store: baseStore({
    pending_modify: { from_status: 'S2', new_start_time: 1700000000000, by_openid: PARTNER, by_role: 'partner', reason: '调时间', reason_type: 'time_conflict', created_at: 1, expire_at: 1700000600000 },
    pending_extend: { add_hours: 2, add_amount_fen: 0, by_openid: PARTNER, by_role: 'partner', reason: '加时', reason_type: 'content_adjust', created_at: 1, expire_at: 1700000600000 },
    cancel_request: { status: 'pending', by: 'partner', by_openid: PARTNER, at: 1, deadline: 1700000600000, reason: '取消' }
  }) });
  const { main } = loadIndex(sdk);
  const r = await main({ action: 'detail', order_id: OID, mock_openid: USER }, {});
  assert.strictEqual(r.ok, true, `detail 应成功: ${JSON.stringify(r)}`);
  // pending_modify: 剔除 by_openid, 保留 by_role + 前端所需字段
  assert.ok(r.data.pending_modify, 'pending_modify 应回传');
  assert.ok(!('by_openid' in r.data.pending_modify), 'pending_modify 不应下发 by_openid');
  assert.strictEqual(r.data.pending_modify.by_role, 'partner', 'pending_modify.by_role 应保留');
  assert.strictEqual(r.data.pending_modify.new_start_time, 1700000000000, 'pending_modify 其余字段应保留');
  // pending_extend: 同口径
  assert.ok(r.data.pending_extend, 'pending_extend 应回传');
  assert.ok(!('by_openid' in r.data.pending_extend), 'pending_extend 不应下发 by_openid');
  assert.strictEqual(r.data.pending_extend.by_role, 'partner', 'pending_extend.by_role 应保留');
  assert.strictEqual(r.data.pending_extend.add_hours, 2, 'pending_extend 其余字段应保留');
  // cancel_request: 剔除 by_openid, 保留 by
  assert.ok(r.data.cancel_request, 'cancel_request 应回传');
  assert.ok(!('by_openid' in r.data.cancel_request), 'cancel_request 不应下发 by_openid');
  assert.strictEqual(r.data.cancel_request.by, 'partner', 'cancel_request.by 应保留');
  assert.strictEqual(r.data.cancel_request.status, 'pending', 'cancel_request 其余字段应保留');
});

// P3-72(2026-12-13): detail 仅在存在 pending_extend_pay 时下发(旧单零字段 → A/B detail_ok 保持等价)
test('P3-72: detail 存在 pending_extend_pay → 下发 extend_seq/amount_fen/status', async () => {
  const sdk = makeSdk({ openid: USER, store: baseStore({ pending_extend_pay: { extend_seq: 1, amount_fen: 500, status: 'unpaid', created_at: 1 } }) });
  const { main } = loadIndex(sdk);
  const r = await main({ action: 'detail', order_id: OID, mock_openid: USER }, {});
  assert.strictEqual(r.ok, true, JSON.stringify(r));
  assert.ok(r.data.pending_extend_pay, '应下发 pending_extend_pay');
  assert.strictEqual(r.data.pending_extend_pay.extend_seq, 1);
  assert.strictEqual(r.data.pending_extend_pay.amount_fen, 500);
  assert.strictEqual(r.data.pending_extend_pay.status, 'unpaid');
});

test('P3-72: detail 无 pending_extend_pay → 响应不含该键(向后兼容)', async () => {
  const sdk = makeSdk({ openid: USER, store: baseStore({}) });
  const { main } = loadIndex(sdk);
  const r = await main({ action: 'detail', order_id: OID, mock_openid: USER }, {});
  assert.strictEqual(r.ok, true);
  assert.ok(!('pending_extend_pay' in r.data), '无待补付时不得下发该键');
});

// 还原 Module._load，避免污染后续测试文件
test.after(() => { Module._load = origLoad; });
