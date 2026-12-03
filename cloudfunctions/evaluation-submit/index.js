// 对应 PRD 章节：3.3.4 评价与默认4星规则 / 附录G 状态机 / 8.1 信用分
// evaluation-submit 评价提交 · 身份取自 getWXContext().OPENID
// 2 个 action: submit(用户评价耍伴, S5→S8) / get_default_star(获取默认星数)
// 规则:S5 完成后 48h 内用户可评价;超时系统默认 4 星转 S9;评价内容过 msgSecCheck。
const cloud = require('wx-server-sdk');
cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });
const db = cloud.database();
const _ = db.command;
const col = (n) => db.collection(n);
const log = require('./logger');
const { writeAudit } = require('./audit');
// 信用分规则(规范源 _shared/credit_rules.js, 修改后跑 sync-credit-rules.ps1)
const { starCreditDelta } = require('./credit_rules');
// 2026-11-01: 评价奖励流水补业务单号(与 payment-mock genPayNo 同源口径: 前缀+时间戳+16 hex 随机)
const crypto = require('crypto');

const BLOCK_WORDS = ['加微信', '加V', '转账', '私聊我', '威信', 'VX', 'vx', '加我vx', '扣扣', 'QQ号', '支付宝', '口令红包', '站外交易', '线下转账'];

async function getConfig() {
  try {
    const r = await col('admin_config').doc('global').get();
    if (r.data) return r.data;   // doc().get() 返回单个对象(非数组)
  } catch (e) {}
  return { default_star: 4, eval_window_h: 48 };
}

async function getOrder(orderId) {
  try {
    return (await col('order_main').doc(orderId).get()).data || null;
  } catch (e) {
    return null;
  }
}

// 内容安全:msgSecCheck 不可用时降级本地违禁词
async function checkText(openid, text) {
  if (!text) return true;
  try {
    const res = await cloud.openapi.security.msgSecCheck({
      content: text,
      version: 2,
      scene: 2,
      openid
    });
    // 显式检查 errCode: 87014=违规, 0=正常; 非零非 87014 走降级
    if (res && res.errCode === 0) return true;
    if (res && res.errCode === 87014) return false;
    // errCode 非预期: 降级本地词库
    const lower = text.toLowerCase();
    for (const w of BLOCK_WORDS) {
      if (lower.includes(w.toLowerCase())) return false;
    }
    return false; // fail-closed
  } catch (e) {
    log.w('msgSecCheck fail(降级本地词库):', (e && (e.errCode || e.errMsg || e.message)) || '');
    // 服务不可用/未开通: 降级本地词库, 未命中也拒绝
    const lower = text.toLowerCase();
    for (const w of BLOCK_WORDS) {
      if (lower.includes(w.toLowerCase())) return false;
    }
    return false;
  }
}

async function logStatus(orderId, from, to, action, operator) {
  await col('order_status_log').add({ data: {
    order_id: orderId, from_status: from, to_status: to,
    action, operator,
    created_at: Date.now(), updated_at: Date.now(), is_deleted: false
  }});
}

// 需求D 评价激励(2026-10-14): 评价完成后按后台配置给「用户」「耍伴」双方分别发放 现金(mock)+信用分。
// 幂等: order_main.eval_reward_at 占坑(重复提交不重发); 缺省全 0 = 不发放(fail-closed); 现金为 mock(禁真实打款)。
async function grantEvalRewards(order, now) {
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

// 云数据库文档 ID 校验:自动生成的 _id 为 32 位十六进制(拦截订单号/占位符)
function isValidDocId(id) {
  return typeof id === 'string' && /^[a-f0-9]{32}$/i.test(id);
}

exports.main = async (event, context) => {
  const wxCtx = cloud.getWXContext();
    const { resolveOpenid } = require('./openid');
  const openid = await resolveOpenid(cloud, event);
  if (!openid) return { ok: false, code: 'ev_no_openid', msg: '未获取到登录身份' };

  const { action } = event;
  log.d(`evaluation-submit action=${action} openid=${openid}`);

  // 获取默认星数(用于超时默认评价)
  if (action === 'get_default_star') {
    const cfg = await getConfig();
    return { ok: true, data: { default_star: cfg.default_star || 4 } };
  }

  // 用户提交评价:S5 → S8
  if (action === 'submit') {
    const { order_id, star, content } = event;
    const clientIp = (wxCtx && wxCtx.CLIENTIP) || '';
    const device = String(event.device || '').slice(0, 200);
    if (!order_id) return { ok: false, code: 'ev_no_order', msg: '缺少订单 ID' };
    if (!isValidDocId(order_id)) return { ok: false, code: 'ev_bad_order_id', msg: '订单 ID 格式不正确:请传入订单 _id(32位十六进制),不是订单号' };
    if (!Number.isInteger(star) || star < 1 || star > 5) return { ok: false, code: 'ev_star_invalid', msg: '评分需在 1-5 之间' };

    const order = await getOrder(order_id);
    if (!order) return { ok: false, code: 'ev_not_found', msg: '订单不存在' };
    if (order.user_openid !== openid) return { ok: false, code: 'ev_not_owner', msg: '仅下单用户可评价' };
    // Wave2 止血⑤(冻结位): 争议/申诉处理中禁止评价(与 order-action isFrozen 同口径)
    if (order.frozen === true || (order.dispute_state && order.dispute_state === 'open')) {
      return { ok: false, code: 'ev_order_frozen', msg: '订单争议/申诉处理中,暂不可评价' };
    }
    if (order.status !== 'S5') {
      // 已评价/系统默认评价等非 S5 状态: 有评价记录则幂等返回, 便于前端重试/弱网重发
      const dup0 = await col('evaluation').where({ order_id, is_deleted: false }).limit(1).get().catch(() => ({ data: [] }));
      if (dup0.data && dup0.data[0]) {
        await writeAudit(db, log, {
          openid, role: 'user', category: 'business', action: 'evaluation_submit',
          target_type: 'evaluation', target_id: dup0.data[0]._id || '',
          detail: { order_id, star: dup0.data[0].star, status: order.status, idempotent: true },
          result: 'ok', client_ip: clientIp, device
        });
        return { ok: true, data: { order_id, status: order.status, star: dup0.data[0].star, idempotent: true, is_system: !!dup0.data[0].is_system } };
      }
      if (order.status === 'S9') return { ok: false, code: 'ev_auto_evaluated', msg: '已超过评价时限,系统已默认评价' };
      return { ok: false, code: 'ev_status', msg: `订单当前状态(${order.status})不可评价` };
    }

    // 幂等快查: 已有评价记录直接返回(防弱网重发/重复提交)
    const existR = await col('evaluation').where({ order_id, is_deleted: false }).limit(1).get().catch(() => ({ data: [] }));
    if (existR.data && existR.data[0]) {
      await writeAudit(db, log, {
        openid, role: 'user', category: 'business', action: 'evaluation_submit',
        target_type: 'evaluation', target_id: existR.data[0]._id || '',
        detail: { order_id, star: existR.data[0].star, idempotent: true },
        result: 'ok', client_ip: clientIp, device
      });
      return { ok: true, data: { order_id, status: order.status, star: existR.data[0].star, idempotent: true, is_system: !!existR.data[0].is_system } };
    }

    // 评价内容安全校验
    if (content && !(await checkText(openid, content))) {
      return { ok: false, code: 'ev_text_unsafe', msg: '评价内容包含敏感词,请修改' };
    }

    const now = Date.now();
    // 信用 delta:5星+2, 4星+1, 3星0, 2星-2, 1星-5(规则收敛到 _shared/credit_rules.js 防漂移)
    const delta = starCreditDelta(star);

    // ① CAS 抢占 S5→S8: 用户评价与 order-timer 自动评价互斥, 并发双提仅一方成功
    let casRes;
    try {
      casRes = await col('order_main').where({ _id: order_id, status: 'S5' }).update({
        data: { status: 'S8', evaluated_at: now, updated_at: now, eval_state: 'user_done',
          // Wave1 正交位 dual-write(§3.2): 评价达成 → settle_state=ready; 点路径保留 refunded_fen 不被清零
          'fund.paid_fen': Number(order.total_fen) || 0, 'fund.settle_state': 'ready', 'fund.settled_at': 0 }
      });
    } catch (e) {
      log.d(`evaluation cas fail: ${e.message}`);
      return { ok: false, code: 'ev_submit_fail', msg: '评价提交失败' };
    }
    if (!casRes.stats || casRes.stats.updated !== 1) {
      const [latest, dup] = await Promise.all([
        getOrder(order_id),
        col('evaluation').where({ order_id, is_deleted: false }).limit(1).get().catch(() => ({ data: [] }))
      ]);
      if (dup.data && dup.data[0]) {
        await writeAudit(db, log, {
          openid, role: 'user', category: 'business', action: 'evaluation_submit',
          target_type: 'evaluation', target_id: dup.data[0]._id || '',
          detail: { order_id, star: dup.data[0].star, idempotent: true },
          result: 'ok', client_ip: clientIp, device
        });
        return { ok: true, data: { order_id, status: latest ? latest.status : 'S8', star: dup.data[0].star, idempotent: true, is_system: !!dup.data[0].is_system } };
      }
      if (latest && latest.status === 'S9') return { ok: false, code: 'ev_auto_evaluated', msg: '已超过评价时限,系统已默认评价' };
      return { ok: false, code: 'ev_status_conflict', msg: '订单状态已变化,请刷新后重试' };
    }

    // ② 事务: 评价 + 耍伴信用分读改写 + 信用流水 + 状态流水, 同成同败
    //    事务内仅支持按 _id 操作, 先在事务外取耍伴账号 _id
    let partnerDocId = '';
    try {
      const pR = await col('user_account').where({ openid: order.partner_openid }).limit(1).get();
      partnerDocId = (pR.data && pR.data[0] && pR.data[0]._id) || '';
    } catch (e) {
      log.d(`evaluation partner lookup fail: ${e.message}`);
    }

    try {
      await db.runTransaction(async (t) => {
        await t.collection('evaluation').add({ data: {
          order_id,
          from_openid: openid,
          to_openid: order.partner_openid,
          star,
          content: content || '',
          created_at: now,
          updated_at: now,
          is_deleted: false
        }});

        if (partnerDocId) {
          const u = await t.collection('user_account').doc(partnerDocId).get();
          const cur = (u.data && u.data.partner_credit_score) || 800;
          const next = Math.max(0, Math.min(1000, cur + delta));
          await t.collection('user_account').doc(partnerDocId).update({ data: {
            partner_credit_score: next, updated_at: now
          }});
          await t.collection('credit_score_log').add({ data: {
            openid: order.partner_openid, type: 'evaluation', score: next, delta,
            order_id, created_at: now, updated_at: now, is_deleted: false
          }});
        }

        await t.collection('order_status_log').add({ data: {
          order_id, from_status: 'S5', to_status: 'S8',
          action: 'user_evaluate', operator: openid,
          created_at: now, updated_at: now, is_deleted: false
        }});
      });
    } catch (e) {
      // 补偿: 事务失败则订单回 S5, 让用户可重试(极小窗口, 定时器最多再做一次默认评价)
      log.d(`evaluation txn fail: ${e.message}; compensating order ${order_id} → S5`);
      await col('order_main').where({ _id: order_id, status: 'S8' }).update({
        data: { status: 'S5', evaluated_at: null, updated_at: Date.now() }
      }).catch(() => {});
      return { ok: false, code: 'ev_submit_fail', msg: '评价提交失败' };
    }

    log.d(`evaluation submitted: ${order.order_no} star=${star} S5→S8`);
    // 需求D(2026-10-14): 评价完成后按配置给双方分别发放评价激励(mock 现金 + 信用分); 失败仅 log.w, 不阻断评价结果
    try {
      await grantEvalRewards(order, now);
    } catch (e) {
      log.w(`eval_reward grant fail: ${e.message}`);
    }
    // 通知 B 被评价了
    // 批5(2026-11-01): 1~2 星判为「差评」(原实现一律写"好评", 与评价页 好评≥4/中评=3/差评≤2 口径矛盾);
    // 同时把站内信写入由 fire-and-forget 改为 await, 防函数返回后被运行时回收导致通知丢失(批5 写入必达口径)
    const evalWord = star >= 4 ? '好评' : star === 3 ? '中评' : '差评';
    const evalBody = star <= 2
      ? `用户给你 ${star} 星${evalWord}, 如有异议可联系客服复核`
      : `用户给你 ${star} 星${evalWord}`;
    const db2 = cloud.database();
    try {
      await db2.collection('system_notice').add({ data: {
        to_openid: order.partner_openid, order_id, type: 'evaluated',
        title: '你已被评价',
        body: evalBody,
        action_key: 'jump_order', action_payload: { order_id },
        created_at: now, read: false
      }});
    } catch (e) { log.d('[notice] evaluated fail:', e.message); }
    await writeAudit(db, log, {
      openid, role: 'user', category: 'business', action: 'evaluation_submit',
      target_type: 'evaluation', target_id: '',
      detail: { order_id, star, content_len: content ? content.length : 0, credit_delta: delta },
      result: 'ok', client_ip: clientIp, device
    });
    return { ok: true, data: { order_id, status: 'S8', star, credit_delta: delta } };
  }

  return { ok: false, code: 'ev_unknown_action', msg: '未知动作' };
};
