// order-timer 入口层契约测试（定时巡检 8 类状态超时/归档）
// 覆盖点：鉴权门 + S1/S0 超时取消、S3.5 中断转部分、S2_5 改期自动拒绝、
//         S3 里程碑自动确认、S5 超时默认评价、S8 售后归档、S4 裁定期升级 + 冻结/未到期守卫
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
  delete require.cache[require.resolve('../order-timer/index.js')];
  return require('../order-timer/index.js');
}

const ADMIN = 'oLDJ73Yz_Yy_6yN5MrxhVlFDTw9c';
const USER = 'o_user_1';
const PARTNER = 'o_partner_1';
const MIN = 60 * 1000, H = 3600 * 1000, D = 24 * H;

function baseStore(orders = {}, extra = {}) {
  return Object.assign({
    admin_config: { global: { env: 'dev', dev_until: Date.now() + 2 * 3600 * 1000, admin_openids: [ADMIN] } },
    order_main: orders,
    demand: {}, order_status_log: {}, system_notice: {}, evaluation: {},
    credit_score_log: {}, user_account: {}, platform_event: {}, audit_log: {}, withdraw_record: {}
  }, extra);
}
function ord(id, status, extra = {}) {
  return Object.assign({ _id: id, order_no: 'ORD-' + id, user_openid: USER, partner_openid: PARTNER, total_fen: 1000 }, extra, { status });
}
async function run(store, openid = ADMIN, event = {}) {
  const sdk = makeSdk({ openid, store });
  const { main } = loadIndex(sdk);
  // 2026-12-20 快慢层分频: 统一注入 _force_slow_turn=true 保持改造前「每轮全扫」语义(段逻辑测试意图不变)
  const r = await main(Object.assign({ _force_slow_turn: true }, event), {});
  return { r, sdk };
}

// 0. 鉴权门：非管理员、非定时器 → ot_forbidden
test('auth: 非管理员 → ot_forbidden', async () => {
  const { r } = await run(baseStore(), USER);
  assert.strictEqual(r.ok, false);
  assert.strictEqual(r.code, 'ot_forbidden');
});

// 1. S1 待确认超时(15min) → S6 取消 + 释放需求
test('S1 超时 → s1_cancel=1 且订单转 S6', async () => {
  const now = Date.now();
  const { r, sdk } = await run(baseStore({ A1: ord('A1', 'S1', { created_at: now - 20 * MIN, demand_id: 'd'.repeat(32) }) }));
  assert.strictEqual(r.ok, true);
  assert.strictEqual(r.data.counts.s1_cancel, 1);
  assert.deepStrictEqual(r.data.s1_cancel, ['ORD-A1']);
  const upd = (sdk.writes.order_main || []).find((w) => w.where && w.where._id === 'A1');
  assert.strictEqual(upd.data.status, 'S6');
});

// 2. S0 待支付超时 → S6 + 释放需求
test('S0 支付超时 → s0_close=1 且释放需求', async () => {
  const now = Date.now();
  const { r, sdk } = await run(baseStore({ B1: ord('B1', 'S0', { pay_expire_at: now - 1000, demand_id: 'e'.repeat(32) }) }));
  assert.strictEqual(r.data.counts.s0_close, 1);
  const dUpd = (sdk.writes.demand || []).find((w) => w.where && w.where._id === 'e'.repeat(32));
  assert.ok(dUpd, '应释放需求回 matching');
});

// 3. S3.5 中断超 24h → S4 部分完成
test('S3.5 中断超时 → interrupt_partial=1', async () => {
  const now = Date.now();
  const { r } = await run(baseStore({ C1: ord('C1', 'S3.5', { interrupted_at: now - 25 * H }) }));
  assert.strictEqual(r.data.counts.interrupt_partial, 1);
  assert.deepStrictEqual(r.data.interrupt_partial, ['ORD-C1']);
});

// 4. S2_5 改期确认超时 → 自动拒绝回原状态
test('S2_5 改期超时 → modify_auto_reject=1', async () => {
  const now = Date.now();
  const { r } = await run(baseStore({ D1: ord('D1', 'S2_5', { pending_modify: { from_status: 'S2', expire_at: now - 1000, by_openid: PARTNER } }) }));
  assert.strictEqual(r.data.counts.modify_auto_reject, 1);
});

// 4b. 2026-11-10 评审补测: 存量无 expire_at 的 S2_5 → 按 modify_at + 确认窗口(默认 10 分钟)兜底回收
test('S2_5 无 expire_at → 按 modify_at+10min 兜底回收', async () => {
  const now = Date.now();
  const { r } = await run(baseStore({ D2: ord('D2', 'S2_5', { modify_at: now - 11 * MIN, pending_modify: { from_status: 'S2', by_openid: PARTNER } }) }));
  assert.strictEqual(r.data.counts.modify_auto_reject, 1);
  assert.strictEqual(r.data.thresholds.modify_confirm_min, 10, 'thresholds 应下发分钟制窗口');
});

// 5. S3 里程碑提交超 15min 未确认 → 全部自动确认
test('S3 里程碑超时 → milestone_auto_confirm=1', async () => {
  const now = Date.now();
  const { r, sdk } = await run(baseStore({ E1: ord('E1', 'S3', { milestone: { current: 1, submitted_at: now - 20 * MIN, confirmed: [false, false, false] } }) }));
  assert.strictEqual(r.data.counts.milestone_auto_confirm, 1);
  // 2026-11-19 R2-2: 写入改 where 条件 CAS(status/frozen/dispute 守卫), 断言随写入形态更新
  const upd = (sdk.writes.order_main || []).find((w) => w.where && w.where._id === 'E1');
  assert.deepStrictEqual(upd.data['milestone.confirmed'], [true, true, true]);
  assert.strictEqual(upd.where.status, 'S3', 'CAS 应带 status 守卫');
  assert.strictEqual(upd.where.frozen.__sentinel, 'neq', 'CAS 应带 frozen 守卫');
  assert.strictEqual(upd.where.dispute_state.__sentinel, 'neq', 'CAS 应带 dispute 守卫');
});

// 6. S5 完成超 48h 未评价 → 默认 4 星 → S8 + auto_done + 写系统评价
test('S5 超时 → auto_eval=1 + 系统默认评价 star=4 + 转 S8(auto_done)', async () => {
  const now = Date.now();
  const { r, sdk } = await run(baseStore({ F1: ord('F1', 'S5', { service_completed_at: now - 49 * H }) }));
  assert.strictEqual(r.data.counts.auto_eval, 1);
  const ev = (sdk.writes.evaluation || []).find((w) => w.add);
  assert.ok(ev, '应写系统默认评价');
  assert.strictEqual(ev.data.star, 4);
  assert.strictEqual(ev.data.is_system, true);
  const upd = (sdk.writes.order_main || []).find((w) => w.where && w.where._id === 'F1');
  assert.ok(upd, '应 CAS 更新订单状态');
  assert.strictEqual(upd.data.status, 'S8', '自动评价应落主轴 S8，不再写退役态 S9');
  assert.strictEqual(upd.data.eval_state, 'auto_done');
  assert.strictEqual(upd.where.status, 'S5');
});

// 7. S8 售后窗口(15d)届满 → S10 归档
test('S8 售后届满 → s8_archive=1 且转 S10', async () => {
  const now = Date.now();
  const { r, sdk } = await run(baseStore({ G1: ord('G1', 'S8', { evaluated_at: now - 16 * D }) }));
  assert.strictEqual(r.data.counts.s8_archive, 1);
  const upd = (sdk.writes.order_main || []).find((w) => w.where && w.where._id === 'G1');
  assert.strictEqual(upd.data.status, 'S10');
});

// 8. 守卫：S8 冻结中不归档
test('S8 冻结中 → 不归档(s8_archive=0)', async () => {
  const now = Date.now();
  const { r } = await run(baseStore({ H1: ord('H1', 'S8', { evaluated_at: now - 16 * D, frozen: true }) }));
  assert.strictEqual(r.data.counts.s8_archive, 0);
});

// 9. S4 裁定期(7d)届满 → 平台介入工单
test('S4 裁定期届满 → s4_escalate=1 + 写 platform_event', async () => {
  const now = Date.now();
  const { r, sdk } = await run(baseStore({ I1: ord('I1', 'S4', { updated_at: now - 8 * D }) }));
  assert.strictEqual(r.data.counts.s4_escalate, 1);
  const pe = (sdk.writes.platform_event || []).find((w) => w.add);
  assert.ok(pe, '应写 P1 平台事件');
  assert.strictEqual(pe.data.type, 's4_stale_escalate');
});

// 10. 守卫：S5 未到评价时限不处理
test('S5 未到时限 → auto_eval=0', async () => {
  const now = Date.now();
  const { r } = await run(baseStore({ J1: ord('J1', 'S5', { service_completed_at: now - 1000 }) }));
  assert.strictEqual(r.data.counts.auto_eval, 0);
});

// 11. 争议单超期(30d, 投诉 S10.5) → 升级 P1 事件 + 幂等标记(2026-10-13 留存负债闭环)
test('争议超期(投诉) → dispute_escalate=1 + platform_event dispute_escalate_overdue', async () => {
  const now = Date.now();
  const { r, sdk } = await run(baseStore({ K1: ord('K1', 'S10.5', { dispute_state: 'open', dispute_type: 'complaint', complaint_at: now - 31 * D, frozen: true }) }));
  assert.strictEqual(r.data.counts.dispute_escalate, 1);
  assert.deepStrictEqual(r.data.dispute_escalate, ['ORD-K1']);
  const pe = (sdk.writes.platform_event || []).find((w) => w.add && w.data.type === 'dispute_escalate_overdue');
  assert.ok(pe, '应写 P1 平台事件');
  assert.strictEqual(pe.data.level, 'P1');
  const mark = (sdk.writes.order_main || []).find((w) => w.where && w.where._id === 'K1');
  assert.ok(mark.data.dispute_escalated_at > 0, '应置幂等标记 dispute_escalated_at');
});

// 12. 守卫: 争议发起仅 10 天(未超 30d) → 不升级
test('争议未超期 → dispute_escalate=0', async () => {
  const now = Date.now();
  const { r } = await run(baseStore({ L1: ord('L1', 'S10.5', { dispute_state: 'open', dispute_type: 'complaint', complaint_at: now - 10 * D, frozen: true }) }));
  assert.strictEqual(r.data.counts.dispute_escalate, 0);
});

// 13. 守卫: 已升级过(dispute_escalated_at) → 不重复升级
test('争议已升级过 → 不重复(dispute_escalate=0)', async () => {
  const now = Date.now();
  const { r } = await run(baseStore({ M1: ord('M1', 'S10.5', { dispute_state: 'open', dispute_type: 'complaint', complaint_at: now - 40 * D, dispute_escalated_at: now - 2 * D, frozen: true }) }));
  assert.strictEqual(r.data.counts.dispute_escalate, 0);
});

// 14. 爽约申诉在途超期(状态仍 S2, 时间锚 dispute_opened_at) → 同样升级
test('爽约申诉超期(S2 冻结中) → dispute_escalate=1', async () => {
  const now = Date.now();
  const { r } = await run(baseStore({ N1: ord('N1', 'S2', { dispute_state: 'open', dispute_type: 'no_show', dispute_opened_at: now - 31 * D, frozen: true, start_time: now + 2 * D }) }));
  assert.strictEqual(r.data.counts.dispute_escalate, 1);
});

// 15. 守卫(阶段G 登记 KNOWN_EVOLUTION 后补独立断言): S3 加时申请到期 → 自动拒绝
test('S3 加时到期 → extend_auto_reject=1', async () => {
  const now = Date.now();
  const { r, sdk } = await run(baseStore({ O1: ord('O1', 'S3', { pending_extend: { created_at: now - 30 * MIN, by_openid: PARTNER } }) }));
  assert.strictEqual(r.data.counts.extend_auto_reject, 1);
  const upd = (sdk.writes.order_main || []).find((w) => w.where && w.where._id === 'O1');
  assert.ok(upd, '应 CAS 清除在途加时申请');
});

// 16. 守卫(阶段G 登记 KNOWN_EVOLUTION 后补独立断言): 账号停用到期 → 恢复 normal
test('账号停用到期 → account_restored=1', async () => {
  const now = Date.now();
  const { r, sdk } = await run(baseStore({}, { user_account: { ['u'.repeat(32)]: { _id: 'u'.repeat(32), openid: USER, status: 'suspended', suspend_until: now - 1000 } } }));
  assert.strictEqual(r.data.counts.account_restored, 1);
  const upd = (sdk.writes.user_account || []).find((w) => w.where && w.where._id === 'u'.repeat(32));
  assert.strictEqual(upd.data.status, 'normal');
});

// 17. ISS-011(2026-10-31): 爽约申诉举证逾期 → 标记逾期 + 通知管理员, 不自动裁定
test('爽约申诉举证逾期 → no_show_overdue=1 且仅标记不裁定', async () => {
  const now = Date.now();
  const RID = 'r'.repeat(32);
  const { r, sdk } = await run(baseStore({}, {
    no_show_report: { [RID]: { _id: RID, order_id: 'A1', status: 'received', evidence_deadline: now - 1000, is_deleted: false } }
  }));
  assert.strictEqual(r.ok, true);
  assert.strictEqual(r.data.counts.no_show_overdue, 1);
  assert.deepStrictEqual(r.data.no_show_overdue, [RID]);
  // 仅打逾期标记 + updated_at, 不动状态/不落裁定/不扣分
  const upd = (sdk.writes.no_show_report || []).find((w) => w.where && w.where._id === RID);
  assert.ok(upd && typeof upd.data.overdue_escalated_at === 'number', '写入 overdue_escalated_at 幂等位');
  assert.strictEqual(upd.data.status, undefined, '不改申诉状态(不自动裁定)');
  assert.strictEqual(upd.data.verdict, undefined, '不写裁定结果');
  // 通知管理员(store.admin_config.admin_openids = [ADMIN])
  const notice = (sdk.writes.system_notice || []).find((w) => w.data && w.data.type === 'no_show_overdue');
  assert.ok(notice, '写 no_show_overdue 站内信');
  assert.strictEqual(notice.data.to_openid, ADMIN);
});

// 18. 批2(2026-11-01): 到点未履约 → 双方各 1 条 no_show_guide(只提醒不判定); 未到点/已冻结/已提醒 均不发
test('S2 过约定开始 30 分钟 → no_show_guide=1 且双方各 1 条站内信', async () => {
  const now = Date.now();
  const { r, sdk } = await run(baseStore({
    C1: ord('C1', 'S2', { start_time: now - 60 * MIN }),
    C2: ord('C2', 'S2', { start_time: now - 60 * MIN, frozen: true }),          // 已冻结(争议/申诉在途) → 不发
    C3: ord('C3', 'S2', { start_time: now - 60 * MIN, no_show_guide_at: 1 }),   // 已提醒过(幂等位) → 不发
    C4: ord('C4', 'S2', { start_time: now + 60 * MIN }),                       // 未到点 → 不发
    C5: ord('C5', 'S2', { start_time: now - 100 * H })                         // 超出申诉窗口(48h)的历史单 → 不发
  }));
  assert.strictEqual(r.ok, true);
  assert.strictEqual(r.data.counts.no_show_guide, 1);
  assert.deepStrictEqual(r.data.no_show_guide, ['ORD-C1']);
  assert.strictEqual(r.data.thresholds.no_show_grace_min, 30, '缺省 grace=30 分钟');
  // 只写幂等位, 不改状态/不冻结/不扣分
  const upd = (sdk.writes.order_main || []).find((w) => w.where && w.where._id === 'C1' && w.data && w.data.no_show_guide_at);
  assert.ok(upd && typeof upd.data.no_show_guide_at === 'number', '写入 no_show_guide_at 幂等位');
  assert.strictEqual(upd.data.status, undefined, '不改订单状态');
  assert.strictEqual(upd.data.frozen, undefined, '不冻结订单');
  // 双方各 1 条中性文案
  const notices = (sdk.writes.system_notice || []).filter((w) => w.data && w.data.type === 'no_show_guide');
  assert.strictEqual(notices.length, 2, '用户 + 耍伴各 1 条');
  assert.deepStrictEqual(notices.map((w) => w.data.to_openid).sort(), [PARTNER, USER].sort());
  assert.strictEqual(notices[0].data.action_key, 'jump_order');
});

// 2026-11-15 评审修复(F-1) 断言: deadline 耗尽(剩时<5s) → 扫描段全跳过, out.skipped 留 'deadline' 标记,
// 超时单零写库(闸门生效可见); 心跳/游标段不设闸不受影响
test('deadline 耗尽 → skipped=[deadline] 且扫描段零执行', async () => {
  const now = Date.now();
  const store = baseStore({ A1: ord('A1', 'S1', { created_at: now - 20 * MIN, demand_id: 'd'.repeat(32) }) });
  const sdk = makeSdk({ openid: ADMIN, store });
  const { main } = loadIndex(sdk);
  const r = await main({ _force_slow_turn: true }, { getRemainingTimeInMillis: () => 0 });
  assert.strictEqual(r.ok, true, '心跳段不设闸, main 应正常返回');
  assert.deepStrictEqual(r.data.skipped, ['deadline'], '留痕标记必须透传给调用方');
  assert.strictEqual((sdk.writes.order_main || []).length, 0, '20 分钟超时的 S1 单不应被处理(全段闸住)');
});

// C-P2-5 层2 补偿重试: audit_log 有 result=fail 的 eval_reward_grant 记录, 订单未写标记 → 重试补发
test('reward_compensate: fail 审计记录 → 重试补发并写 eval_reward_at 标记', async () => {
  const now = Date.now();
  const store = baseStore(
    { R1: ord('R1', 'S5', { user_openid: USER, partner_openid: PARTNER }) },  // 无 eval_reward_at
    {
      admin_config: { global: { env: 'dev', dev_until: now + 2 * H, admin_openids: [ADMIN],
        eval_reward_user_fen: 100, eval_reward_user_credit: 10,
        eval_reward_partner_fen: 100, eval_reward_partner_credit: 10 } },
      audit_log: { al1: { _id: 'al1', action: 'eval_reward_grant', result: 'fail', target_id: 'R1', openid: USER, at: now - 1 * D } },
      user_account: { u1: { _id: 'u1', openid: USER, user_credit_score: 800 }, p1: { _id: 'p1', openid: PARTNER, partner_credit_score: 800 } }
    }
  );
  // docUpdateWritesBack: 让 grantEvalRewards 的 where.update 回写 store, rewardCompensate 回读标记判成功
  const sdk = makeSdk({ openid: ADMIN, store, docUpdateWritesBack: true });
  const { main } = loadIndex(sdk);
  const r = await main({ _force_slow_turn: true }, {});
  assert.strictEqual(r.ok, true);
  assert.strictEqual(r.data.reward_compensate.scanned, 1, '扫到 1 条 fail 记录');
  assert.strictEqual(r.data.reward_compensate.retried, 1);
  assert.strictEqual(r.data.reward_compensate.succeeded, 1, '重试补发成功(回读标记存在)');
  assert.strictEqual(r.data.reward_compensate.skipped, 0);
  assert.strictEqual(r.data.reward_compensate.failed, 0);
  // 标记写入: where.update CAS(仅当 eval_reward_at 不存在)
  const mark = (sdk.writes.order_main || []).find((w) => w.where && w.where._id === 'R1' && w.data && w.data.eval_reward_at);
  assert.ok(mark, '应写 order_main.eval_reward_at 标记');
  // 双侧各 1 条 mock 现金流水(grantOne 现金判重: 无历史 → 补发)
  const pays = (sdk.writes.pay_transaction || []).filter((w) => w.data && w.data.type === 'eval_reward');
  assert.strictEqual(pays.length, 2, '用户 + 耍伴各 1 条 mock 现金流水');
  // 成功留痕: 新写一条 result=ok 审计
  const okAudit = (sdk.writes.audit_log || []).find((w) => w.data && w.data.action === 'eval_reward_grant' && w.data.result === 'ok');
  assert.ok(okAudit, '应写一条 result=ok 的 eval_reward_grant 审计');
});

// C-P2-5 层2 补偿重试: 订单已写 eval_reward_at 标记 → 幂等跳过, 不重复发放/通知/审计
test('reward_compensate: 已写标记 → skipped 不重复发放', async () => {
  const now = Date.now();
  const store = baseStore(
    { R2: ord('R2', 'S5', { user_openid: USER, partner_openid: PARTNER, eval_reward_at: now - 2 * D }) },
    {
      admin_config: { global: { env: 'dev', dev_until: now + 2 * H, admin_openids: [ADMIN],
        eval_reward_user_fen: 100, eval_reward_partner_fen: 100 } },
      audit_log: { al2: { _id: 'al2', action: 'eval_reward_grant', result: 'fail', target_id: 'R2', openid: USER, at: now - 1 * D } }
    }
  );
  const sdk = makeSdk({ openid: ADMIN, store, docUpdateWritesBack: true });
  const { main } = loadIndex(sdk);
  const r = await main({ _force_slow_turn: true }, {});
  assert.strictEqual(r.ok, true);
  assert.strictEqual(r.data.reward_compensate.scanned, 1);
  assert.strictEqual(r.data.reward_compensate.skipped, 1, '已标记应跳过');
  assert.strictEqual(r.data.reward_compensate.retried, 0);
  assert.strictEqual(r.data.reward_compensate.succeeded, 0);
  // 不重复发放: 无现金流水 / 无标记写入
  assert.strictEqual((sdk.writes.pay_transaction || []).length, 0, '不应重复发现金');
  const mark = (sdk.writes.order_main || []).find((w) => w.where && w.where._id === 'R2' && w.data && w.data.eval_reward_at);
  assert.strictEqual(mark, undefined, '不应重复写标记');
});

test.after(() => { Module._load = origLoad; });
