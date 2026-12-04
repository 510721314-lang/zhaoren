// eval_reward_grant.js · 评价激励发放（规范源；修改后跑 sync-eval-reward-grant.ps1）
// 同步副本：evaluation-submit / order-timer；抽离自 evaluation-submit，行为须零变更（单测守护）。
// 幂等: grantOne 现金/信用分各自判重; 双侧成功才写 order_main.eval_reward_at 标记
// C-P2-5 层1: 单侧失败写 audit_log result=fail（不写标记）→ 层2 order-timer 补偿扫描重试
const crypto = require('crypto');

// 幂等: order_main.eval_reward_at 占坑(重复提交不重发); 缺省全 0 = 不发放(fail-closed); 现金为 mock(禁真实打款)。
async function grantEvalRewards(deps, order, now) {
  const { db, col, _, log, writeAudit, getConfig } = deps;
  const cfg = await getConfig();
  const nz = (v) => { const n = Number(v); return Number.isFinite(n) && n > 0 ? Math.round(n) : 0; };
  const uFen = nz(cfg.eval_reward_user_fen);
  const uCredit = nz(cfg.eval_reward_user_credit);
  const pFen = nz(cfg.eval_reward_partner_fen);
  const pCredit = nz(cfg.eval_reward_partner_credit);
  if (!uFen && !uCredit && !pFen && !pCredit) return { granted: false, reason: 'disabled' };

  // 幂等: 已完成发放(标记存在) → 直接返回(评价 CAS 保证本函数对同一订单只调用一次)
  if (order.eval_reward_at) return { granted: false, reason: 'idempotent' };

  // 单方发放(现金 mock 流水 + 信用分; 各自独立 try, 单侧失败不影响另一侧)
  const grantOne = async (openid, role, fen, credit, creditField) => {
    try {
      // C-P2-5 层1 幂等: 现金/信用分各自判重, 补偿重试时已发项跳过、未发项补发(不重复也不漏发)
      // 索引实证(2026-12-03): pay_transaction.uk_pay_no 唯一索引已建; credit_score_log 无唯一索引 → 靠此处查重
      let fenDone = (fen <= 0);
      let creditDone = (credit <= 0);
      if (!fenDone) {
        const e = await col('pay_transaction').where({ order_id: order._id, openid, type: 'eval_reward' }).limit(1).get().catch(() => ({ data: [] }));
        fenDone = !!(e.data && e.data.length);
      }
      if (!creditDone) {
        const e = await col('credit_score_log').where({ order_id: order._id, openid, type: 'eval_reward' }).limit(1).get().catch(() => ({ data: [] }));
        creditDone = !!(e.data && e.data.length);
      }
      if (fenDone && creditDone) return true;   // 本侧已全发完

      if (!fenDone) {
        await col('pay_transaction').add({ data: {
          // pay_no 唯一索引(uk_pay_no): 缺该字段会在第二次写入时撞 null 唯一键 → 每次发放必带唯一单号
          pay_no: `REW${now}${crypto.randomBytes(8).toString('hex')}`,
          order_id: order._id, openid, type: 'eval_reward', role, amount_fen: fen,
          status: 'success', is_mock: true, created_at: now, updated_at: now, is_deleted: false
        }});
      }
      if (!creditDone) {
        const acc = await col('user_account').where({ openid }).limit(1).get().catch(() => ({ data: [] }));
        const doc0 = acc.data && acc.data[0];
        if (doc0) {
          const cur = Number(doc0[creditField] || 800);
          const next = Math.max(0, Math.min(1000, cur + credit));
          const patch = { updated_at: now }; patch[creditField] = next;
          await col('user_account').doc(doc0._id).update({ data: patch });
          await col('credit_score_log').add({ data: {
            openid, type: 'eval_reward', score: next, delta: credit, order_id: order._id,
            created_at: now, updated_at: now, is_deleted: false
          }});
        }
      }
      return true;
    } catch (e) { log.w(`eval_reward grant fail(${role}): ${e.message}`); return false; }
  };
  const okUser = await grantOne(order.user_openid, 'user', uFen, uCredit, 'user_credit_score');
  const okPartner = await grantOne(order.partner_openid, 'partner', pFen, pCredit, 'partner_credit_score');

  // 通知双方(有激励才发)
  // 2026-11-09: 改为收集 promise 并 await —— 原先 fire-and-forget, 函数 return 后实例冻结致写入被回收
  // (与 action_take.js 接单通知同族问题); 无激励仍返回 undefined, allSettled 兼容; 失败仍 catch 不阻断
  const notifyOne = (to, role) => {
    const fen = role === 'user' ? uFen : pFen;
    const credit = role === 'user' ? uCredit : pCredit;
    const parts = [];
    if (fen > 0) parts.push(`现金 ¥${(fen / 100).toFixed(2)}`);
    if (credit > 0) parts.push(`信用分 +${credit}`);
    if (!parts.length) return;
    return col('system_notice').add({ data: {
      to_openid: to, order_id: order._id, type: 'eval_reward',
      title: '评价激励已发放', body: parts.join(' · '),
      action_key: 'jump_order', action_payload: { order_id: order._id },
      created_at: now, read: false
    }}).catch((e) => log.d('[notice] eval_reward fail:', e.message));
  };
  await Promise.allSettled([
    notifyOne(order.user_openid, 'user'),
    notifyOne(order.partner_openid, 'partner')
  ]);

  // 【评审修复 D-1】标记改到"发放尝试之后"写, 且仅在双方均无失败时写:
  // 避免原"先占坑后发放"在发放失败时残留已占标记 → 后续重试被误判 idempotent 而激励永久丢失(静默)
  if (okUser && okPartner) {
    try {
      await col('order_main').where({ _id: order._id, eval_reward_at: _.exists(false) }).update({
        data: { eval_reward_at: now, updated_at: now }
      });
    } catch (e) { log.w(`eval_reward mark fail: ${e.message}`); }
  }

  await writeAudit(db, log, {
    openid: order.user_openid, role: 'user', category: 'business', action: 'eval_reward_grant',
    target_type: 'order', target_id: order._id,
    detail: { user_fen: uFen, user_credit: uCredit, partner_fen: pFen, partner_credit: pCredit, ok_user: okUser, ok_partner: okPartner },
    // C-P2-5 替代(失败可见化): 单侧失败记 fail, 由 order-timer error_scan 巡检捕获推管理员, 激励不再静默丢失
    result: (okUser && okPartner) ? 'ok' : 'fail', client_ip: '', device: ''
  });
  return { granted: true };
}

module.exports = { grantEvalRewards };
