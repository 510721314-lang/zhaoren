// admin-action · 争议裁决 dispute_handle（从 index.js 物理抽出，行为逐字不变）
// 共享符号通过 ctx 注入，禁止反向 require('./index')。

async function dispute_handle(ctx) {
  const { event, isDocId, fail, col, _, genPayNo, openid, now, log, logEvent, ok } = ctx;
  const { order_id, decision, note } = event;
  if (!isDocId(order_id)) return fail('dispute_bad_id', '订单 ID 格式不正确');
  let order;
  try { order = (await col('order_main').doc(order_id).get()).data; } catch (e) { order = null; }
  if (!order) return fail('dispute_not_found', '订单不存在');
  const before = order.status;
  let after;
  if (decision === 'open') {
    if (before !== 'S10') return fail('dispute_bad_transition', '仅 S10 已关闭订单可登记争议');
    after = 'S10.5';
  } else if (decision === 'refund') {
    if (before !== 'S10.5') return fail('dispute_bad_transition', '仅争议处理中订单可裁决');
    after = 'S7';
  } else if (decision === 'complete') {
    if (before !== 'S10.5') return fail('dispute_bad_transition', '仅争议处理中订单可裁决');
    const from = order.complaint_from_status || '';
    const alreadyEvaluated = (from === 'S8' || from === 'S9' ||
      order.eval_state === 'user_done' || order.eval_state === 'auto_done');
    after = alreadyEvaluated ? 'S8' : 'S5';
  } else {
    return fail('dispute_bad_decision', 'decision 必须为 open/refund/complete');
  }
  if (!note || !String(note).trim()) return fail('dispute_no_note', '请填写处置说明');
  const noteText = String(note).trim();
  let refFen = 0;
  let refNo = '';
  let paidFen = 0;
  let alreadyRefunded = 0;
  if (decision === 'refund') {
    // 评审修复(2026-11-14): 退款基准改实付(fund.paid_fen, 缺失回退 total_fen), 原按 total_fen ——
    // 加时曾抬 total_fen 未入账, 按总额可退超实付; 与 payment-mock mock_refund 口径一致(action_pay.js:194)
    paidFen = Number((order.fund && order.fund.paid_fen) || order.total_fen) || 0;
    try {
      const paid = await col('pay_transaction').where({
        order_id, type: 'refund', status: 'success', is_deleted: _.neq(true)
      }).limit(50).get();
      alreadyRefunded = (paid.data || []).reduce((s, t) => s + (Number(t.amount_fen) || 0), 0);
    } catch (e) { log.w('pay_transaction refund query fail:', e && e.message); }
    const refFenMax = Math.max(0, paidFen - alreadyRefunded);
    const raw = event.refund_fen;
    refFen = (raw === undefined || raw === null || raw === '') ? paidFen : Number(raw);
    if (!Number.isInteger(refFen) || refFen <= 0) {
      return fail('dispute_bad_amount', '退款金额须为正整数(单位:分)');
    }
    if (refFen > refFenMax) {
      return fail('dispute_amount_exceed', `退款金额不得超过可退上限 ¥${(refFenMax / 100).toFixed(2)}`);
    }
    refNo = genPayNo('REF');
  }
  // 退款失败补偿快照(CAS 前): 记录本动作将改写的全部字段, 流水写失败时精确回滚
  const prevSnap = {
    admin_note: order.admin_note, dispute_handled_by: order.dispute_handled_by, dispute_handled_at: order.dispute_handled_at,
    dispute_state: order.dispute_state, frozen: order.frozen,
    refund_fen: order.refund_fen, refund_no: order.refund_no, refund_source: order.refund_source,
    refund_by: order.refund_by, refunded_at: order.refunded_at, fund: order.fund
  };
  const patch = {
    status: after, admin_note: noteText,
    dispute_handled_by: openid, dispute_handled_at: now, updated_at: now,
    dispute_state: 'resolved', frozen: false
  };
  if (decision === 'open') { patch.dispute_opened_at = now; patch.dispute_state = 'open'; patch.frozen = true; }
  if (decision === 'refund') {
    patch.refund_fen = refFen;
    patch.refund_no = refNo;
    patch.refund_source = 'dispute';
    patch.refund_by = openid;
    patch.refunded_at = now;
    patch.fund = Object.assign({}, order.fund || {}, {
      paid_fen: paidFen, refunded_fen: alreadyRefunded + refFen, settle_state: 'pending', settled_at: 0
    });
  }
  const dcr = await col('order_main').where({ _id: order_id, status: before }).update({ data: patch });
  if (!dcr.stats || dcr.stats.updated !== 1) {
    return fail('dispute_conflict', '订单状态已变化,请刷新后重试');
  }
  // 投诉记录回写(2026-10-12): 此前只写 order_main, complaint 集合的 status 永远停在 pending
  // → 任何读该字段的功能/对账都会拿到错值。现平台裁决(refund/complete)后同步落库。
  // decision=open 是「从已关闭 S10 登记争议」, 不代表裁决, 不回写。
  // verdict 映射: refund=upheld(投诉获支持并退款) / complete=rejected(未退款结案); 同时保留原始 decision 供后台直读。
  if (decision !== 'open') {
    try {
      await col('complaint').where({ order_id, status: 'pending', is_deleted: _.neq(true) }).update({ data: {
        status: 'resolved',
        decision,
        verdict: decision === 'refund' ? 'upheld' : 'rejected',
        decided_reason: noteText,
        decided_by: openid,
        decided_at: now,
        updated_at: now
      }});
    } catch (e) { log.d(`complaint write-back fail: ${e.message}`); }
  }
  if (decision === 'refund') {
    try {
      await col('pay_transaction').add({ data: {
        pay_no: refNo, order_id, order_no: order.order_no, type: 'refund',
        amount_fen: refFen, refund_fen: refFen, channel: 'mock', is_mock: true, status: 'success',
        source: 'dispute', operator_openid: openid, note: noteText,
        paid_at: now, created_at: now, updated_at: now, is_deleted: false
      }});
    } catch (e) {
      log.w(`dispute_refund txn write fail: ${e.message}; compensating order ${order_id} → ${before}`);
      // 补偿须回滚 CAS 写入的全部字段, 否则订单会假性 resolved / 退款摘要残留, 重试路径失真
      const compData = {
        status: before,
        admin_note: prevSnap.admin_note == null ? '' : prevSnap.admin_note,
        dispute_handled_by: prevSnap.dispute_handled_by == null ? '' : prevSnap.dispute_handled_by,
        dispute_handled_at: prevSnap.dispute_handled_at == null ? 0 : prevSnap.dispute_handled_at,
        dispute_state: prevSnap.dispute_state == null ? (before === 'S10.5' ? 'open' : 'none') : prevSnap.dispute_state,
        frozen: prevSnap.frozen === undefined ? (before === 'S10.5') : prevSnap.frozen,
        refunded_at: prevSnap.refunded_at == null ? 0 : prevSnap.refunded_at,
        refund_fen: prevSnap.refund_fen == null ? 0 : prevSnap.refund_fen,
        refund_no: prevSnap.refund_no == null ? '' : prevSnap.refund_no,
        refund_source: prevSnap.refund_source == null ? '' : prevSnap.refund_source,
        refund_by: prevSnap.refund_by == null ? '' : prevSnap.refund_by,
        fund: prevSnap.fund == null
          ? { paid_fen: paidFen, refunded_fen: alreadyRefunded, settle_state: 'pending', settled_at: 0 }
          : prevSnap.fund,
        updated_at: Date.now()
      };
      await col('order_main').where({ _id: order_id, status: 'S7' }).update({ data: compData })
        .catch(e2 => log.e(`dispute_refund_compensate_fail order=${order_id}: ${e2.message}`));
      // 投诉记录同步回退为 pending(仅回退本次裁决写入的那批), 否则退款未落地却显示已裁决
      try {
        await col('complaint').where({
          order_id, status: 'resolved', decision: 'refund', decided_by: openid, decided_at: now, is_deleted: _.neq(true)
        }).update({ data: {
          status: 'pending', decision: '', verdict: '', decided_reason: '', decided_by: '', decided_at: 0, updated_at: Date.now()
        }});
      } catch (e3) { log.w(`dispute_refund complaint compensate fail: ${e3 && e3.message}`); }
      return fail('refund_db_fail', '退款流水写入失败,请重试');
    }
  }
  try {
    await col('order_status_log').add({ data: {
      order_id, order_no: order.order_no, from_status: before, to_status: after,
      actor: 'admin', actor_openid: openid, action: 'dispute_' + decision,
      note: decision === 'refund' ? `${noteText}（退款 ¥${(refFen / 100).toFixed(2)}）` : noteText,
      created_at: now, updated_at: now, is_deleted: false
    }});
  } catch (e) { log.w('order_status_log dispute add fail:', e && e.message); }
  if (decision === 'refund') {
    const amtYuan = (refFen / 100).toFixed(2);
    await Promise.allSettled([
      col('system_notice').add({ data: {
        to_openid: order.user_openid, order_id, type: 'refund',
        title: '退款成功', body: `争议裁决退款 ¥${amtYuan}，金额将原路返回`,
        action_key: 'jump_order', action_payload: { order_id },
        created_at: now, read: false
      }}),
      col('system_notice').add({ data: {
        to_openid: order.partner_openid, order_id, type: 'refund',
        title: '订单已退款', body: `该订单经争议裁决退款 ¥${amtYuan}`,
        action_key: 'jump_order', action_payload: { order_id },
        created_at: now, read: false
      }})
    ]);
  }
  await logEvent('P2', 'dispute_' + decision, openid, {
    order_id, order_no: order.order_no, before, after, note: noteText,
    refund_fen: decision === 'refund' ? refFen : undefined,
    refund_no: decision === 'refund' ? refNo : undefined
  });
  return ok({ order_id, before, after, refund_fen: decision === 'refund' ? refFen : undefined, refund_no: decision === 'refund' ? refNo : undefined });
}

module.exports = { dispute_handle };
