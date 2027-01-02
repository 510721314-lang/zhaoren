// action_pay.js — 从 index.js 物理抽出, 行为逐字不变; 共享符号经 ctx 注入, 禁 require('./index')
// 方案E(2026-11-14): 支付提醒订阅发送。向后兼容说明: 纯追加触达通道, 资金 CAS/事务/写库逻辑零改动; 新通道任何失败静默降级
const { sendPaidSub } = require('./paid_sub');

// 区域联营 TP-3(路径 B, 2027-01-01): 加时补付重拆费率按「订单快照版本」读取(规范源 _shared/region.js, 修改后跑 sync-region.ps1)
const { resolveOrderRegionRate } = require('./region');

// P3-1(2026-11-06 复判): 事务失败后的补偿回写若再失败, 会留下「支付/退款失败但订单状态与资金位已变」的账实不符,
// 且原实现 .catch(()=>{}) 完全无痕 → 线上无法发现。统一改为 log.e + platform_event(P0) 留痕(内部再 try 包裹防二次失败)。
async function reportCompensateFail(col, log, tag, orderId, err) {
  log.e('[COMPENSATE_FAIL] ' + tag + ' order=' + orderId + ': ' + ((err && err.message) || err));
  try {
    await col('platform_event').add({ data: {
      level: 'P0', type: 'pay_compensate_fail', openid: '',
      payload: { tag, order_id: orderId, msg: String((err && err.message) || err || '').slice(0, 200) },
      created_at: Date.now(), updated_at: Date.now(), is_deleted: false
    }});
  } catch (_) {}
}

    // 1. 收银台摘要(仅订单 user 可看)
async function cashierInfoAction(ctx) {
  const { event, openid, clientIp, device, action, SCENE_NAMES, getConfig, getOrder } = ctx;
      const { order_id } = event;
      if (!order_id) return { ok: false, code: 'cashier_no_order', msg: '缺少订单 ID' };
      // getOrder + getConfig 并行
      const [order, config] = await Promise.all([
        getOrder(order_id),
        getConfig()
      ]);
      if (!order) return { ok: false, code: 'cashier_not_found', msg: '订单不存在' };
      if (order.user_openid !== openid) {
        return { ok: false, code: 'cashier_not_owner', msg: '只能查看自己的订单' };
      }
      const sceneList = config.scene_list || [];
      const sceneConf = sceneList.find(s => s.code === order.scene) || {};
      // 所有档位需勾选 AA 承诺书(与 mock_pay 全档强校验同口径,修复 0-50 档收银台无勾选入口死路)
      const needAaPromise = !!order.aa_tier;

      return {
        ok: true,
        data: {
          order_id: order._id,
          order_no: order.order_no,
          scene_code: order.scene,
          scene_name: sceneConf.name || SCENE_NAMES[order.scene] || order.scene,
          content_options: order.content_options || [],
          start_time: order.start_time,
          duration_h: order.duration_h,
          location: order.location,
          total_fen: order.total_fen,
          fee_fen: order.fee_fen,
          aa_tier: order.aa_tier || '',
          pricing_type: order.pricing_type || 'hourly',
          need_aa_promise: needAaPromise,
          status: order.status,
          pay_expire_at: order.pay_expire_at,
          is_mock: true
        }
      };
}

    // 2. 模拟支付
async function mockPayAction(ctx) {
  const { event, openid, clientIp, device, action, db, $, col, log, writeAudit, genPayNo, getOrder } = ctx;
      const { order_id, aa_promise_checked } = event;
      if (!order_id) return { ok: false, code: 'pay_no_order', msg: '缺少订单 ID' };

      const order = await getOrder(order_id);
      if (!order) return { ok: false, code: 'pay_not_found', msg: '订单不存在' };
      if (order.user_openid !== openid) {
        return { ok: false, code: 'pay_not_owner', msg: '只能支付自己的订单' };
      }

      // 幂等:已有 success 支付流水直接返回成功(不重复执行)
      try {
        const exist = await col('pay_transaction').where({
          order_id, type: 'pay', status: 'success', is_deleted: false
        }).limit(1).get();
        if (exist.data && exist.data.length > 0) {
          log.d(`mock_pay idempotent hit: ${order.order_no}`);
          await writeAudit(db, log, { openid, role: 'user', category: 'business', action: 'mock_pay', target_type: 'order', target_id: order_id, detail: { order_id, order_no: order.order_no, total_fen: order.total_fen, idempotent: true }, result: 'ok', client_ip: clientIp, device });
          return { ok: true, data: { order_id, order_no: order.order_no, status: order.status, idempotent: true } };
        }
      } catch (e) {}

      if (order.status !== 'S0') {
        return { ok: false, code: 'pay_status', msg: `订单当前状态(${order.status})不可支付` };
      }
      if (order.pay_expire_at && order.pay_expire_at < Date.now()) {
        return { ok: false, code: 'pay_expired', msg: '支付超时,请重新下单' };
      }
      // AA 承诺书:所有档位必须勾选(与发布侧全档强校验一致)
      if (order.aa_tier && !aa_promise_checked) {
        return { ok: false, code: 'pay_aa_promise', msg: '请先阅读并同意《线下费用自理承诺书》' };
      }

      const now = Date.now();
      const payNo = genPayNo('PAY');

      // ① CAS 抢占: S0→S2, 并发双发/超时取消只有一方成功(资金红线)
      let casRes;
      try {
        casRes = await col('order_main').where({ _id: order_id, status: 'S0' }).update({
          data: { status: 'S2', updated_at: now,
            // Wave1 正交位 dual-write(§3.2): 资金位在支付时落 paid_fen(支付为第一笔资金动作, 无历史退款)
            fund: { paid_fen: Number(order.total_fen) || 0, refunded_fen: 0, settle_state: 'pending', settled_at: 0 } }
        });
      } catch (e) {
        log.d(`mock_pay cas fail: ${e.message}`);
        return { ok: false, code: 'pay_db_fail', msg: '支付失败,请稍后重试' };
      }
      if (!casRes.stats || casRes.stats.updated !== 1) {
        // 未抢到: 查成功流水判幂等, 否则按最新状态给原因
        const dup = await col('pay_transaction').where({
          order_id, type: 'pay', status: 'success', is_deleted: false
        }).limit(1).get().catch(() => ({ data: [] }));
        if (dup.data && dup.data[0]) {
          const latest = await getOrder(order_id);
          log.d(`mock_pay idempotent after cas miss: ${order.order_no}`);
          await writeAudit(db, log, { openid, role: 'user', category: 'business', action: 'mock_pay', target_type: 'order', target_id: order_id, detail: { order_id, order_no: order.order_no, total_fen: order.total_fen, idempotent: true }, result: 'ok', client_ip: clientIp, device });
          return { ok: true, data: { order_id, order_no: order.order_no, status: latest ? latest.status : 'S2', idempotent: true } };
        }
        const latest = await getOrder(order_id);
        if (latest && latest.status === 'S6') {
          return { ok: false, code: 'pay_closed', msg: '订单已取消,无法支付' };
        }
        return { ok: false, code: 'pay_status_conflict', msg: '订单状态已变化,请刷新后重试' };
      }

      // ② 事务: 支付流水 + 状态流水同成同败; 失败补偿订单回 S0
      try {
        await db.runTransaction(async (t) => {
          await t.collection('pay_transaction').add({ data: {
            pay_no: payNo,
            order_id,
            order_no: order.order_no,
            type: 'pay',
            amount_fen: order.total_fen,
            fee_fen: order.fee_fen,
            channel: 'mock',
            is_mock: true,
            status: 'success',
            paid_at: now,
            created_at: now, updated_at: now, is_deleted: false
          }});
          await t.collection('order_status_log').add({ data: {
            order_id, from_status: 'S0', to_status: 'S2',
            action: 'mock_pay', operator: openid,
            created_at: now, updated_at: now, is_deleted: false
          }});
        });
      } catch (e) {
        log.d(`mock_pay txn fail: ${e.message}; compensating order ${order_id} → S0`);
        // 补偿须同时回滚 CAS 已写的资金正交位(paid_fen), 否则订单回到未支付(S0)却留有已付金额 → 结算/对账口径不一致
        await col('order_main').where({ _id: order_id, status: 'S2' }).update({
          data: { status: 'S0', fund: { paid_fen: 0, refunded_fen: 0, settle_state: 'pending', settled_at: 0 }, updated_at: Date.now() }
        }).catch((e2) => reportCompensateFail(col, log, 'mock_pay', order_id, e2));
        return { ok: false, code: 'pay_db_fail', msg: '支付失败,请稍后重试' };
      }

      log.d(`mock_pay success: ${order.order_no} pay_no=${payNo}`);
      // 支付成功通知耍伴(await 落库, 防函数 return 后异步写被回收; 失败不阻断资金链路)
      await Promise.allSettled([
        col('system_notice').add({ data: {
          to_openid: order.partner_openid, order_id, type: 'paid',
          title: '订单已支付', body: '请按时履约',
          action_key: 'jump_order', action_payload: { order_id },
          created_at: now, read: false
        }}),
        sendPaidSub(ctx, order)   // 方案E: 耍伴「支付提醒」订阅消息(离端即时触达); 失败静默, 与站内信同批 allSettled 不阻断资金链路
      ]);
      await writeAudit(db, log, { openid, role: 'user', category: 'business', action: 'mock_pay', target_type: 'order', target_id: order_id, detail: { order_id, order_no: order.order_no, pay_no: payNo, total_fen: order.total_fen }, result: 'ok', client_ip: clientIp, device });
      return {
        ok: true,
        data: { order_id, order_no: order.order_no, pay_no: payNo, status: 'S2', is_mock: true }
      };
}

    // 3. 模拟全额退款(本期自动全额退款;demand 保持 matched)
async function mockRefundAction(ctx) {
  const { event, openid, clientIp, device, action, db, _, $, col, log, writeAudit, genPayNo, getOrder } = ctx;
      const { order_id } = event;
      if (!order_id) return { ok: false, code: 'refund_no_order', msg: '缺少订单 ID' };

      const order = await getOrder(order_id);
      if (!order) return { ok: false, code: 'refund_not_found', msg: '订单不存在' };
      if (order.user_openid !== openid) {
        return { ok: false, code: 'refund_not_owner', msg: '只能对自己的订单申请退款' };
      }
      if (order.status !== 'S2') {
        return { ok: false, code: 'refund_status', msg: `订单当前状态(${order.status})不可退款` };
      }
      // 2026-11-10 修复(评审): 冻结/争议中禁止自助退款 —— 原仅校验状态, 爽约申诉冻结中可全额退款绕过裁定
      if (order.frozen === true || order.dispute_state === 'open') {
        return { ok: false, code: 'refund_frozen', msg: '订单争议/申诉处理中,暂不可退款' };
      }
      // 2026-11-10 修复(评审): 退款按实付金额(fund.paid_fen)计算, 原按 total_fen ——
      // 加时后 total_fen 会抬高但无补付流水, 按 total_fen 全额退会多退未付金额(老订单无 fund 兜底 total_fen)
      const paidFen = Number((order.fund && order.fund.paid_fen) || order.total_fen) || 0;

      // 幂等:已有退款流水直接返回(返回订单真实状态, 不硬编码)
      try {
        const exist = await col('pay_transaction').where({
          order_id, type: 'refund', status: 'success', is_deleted: false
        }).limit(1).get();
        if (exist.data && exist.data.length > 0) {
          const latest = await getOrder(order_id);
          log.d(`mock_refund idempotent hit: ${order.order_no}`);
          await writeAudit(db, log, { openid, role: 'user', category: 'business', action: 'mock_refund', target_type: 'order', target_id: order_id, detail: { order_id, order_no: order.order_no, amount_fen: paidFen, idempotent: true }, result: 'ok', client_ip: clientIp, device });
          return { ok: true, data: { order_id, order_no: order.order_no, status: latest ? latest.status : 'S7', idempotent: true } };
        }
      } catch (e) {}

      const now = Date.now();
      const refundNo = genPayNo('REF');
      const fromStatus = order.status;   // 仅 S2(附录A: S3 仅→S3.5/S5, 履约中不可自助退款, 需走争议通道)

      // ① CAS 抢占: S2→S7, 并发双退只有一方成功
      let casRes;
      try {
        casRes = await col('order_main').where({
          _id: order_id, status: 'S2'
        }).update({ data: { status: 'S7', refunded_at: now, updated_at: now,
          // 售后全链路一致性: 顶层退款摘要与管理端纠纷视图可直接读取(取消/裁决路径同口径)
          refund_fen: paidFen, refund_no: refundNo, refund_source: 'self_refund', refund_by: openid,
          // Wave1 正交位 dual-write(§3.2): 全额自助退 → paid/refunded 同步(幂等检查已保证无历史退款)
          fund: { paid_fen: paidFen, refunded_fen: paidFen, settle_state: 'pending', settled_at: 0 } } });
      } catch (e) {
        log.d(`mock_refund cas fail: ${e.message}`);
        return { ok: false, code: 'refund_db_fail', msg: '退款失败,请联系管理员' };
      }
      if (!casRes.stats || casRes.stats.updated !== 1) {
        const dup = await col('pay_transaction').where({
          order_id, type: 'refund', status: 'success', is_deleted: false
        }).limit(1).get().catch(() => ({ data: [] }));
        if (dup.data && dup.data[0]) {
          const latest = await getOrder(order_id);
          await writeAudit(db, log, { openid, role: 'user', category: 'business', action: 'mock_refund', target_type: 'order', target_id: order_id, detail: { order_id, order_no: order.order_no, amount_fen: paidFen, idempotent: true }, result: 'ok', client_ip: clientIp, device });
          return { ok: true, data: { order_id, order_no: order.order_no, status: latest ? latest.status : 'S7', idempotent: true } };
        }
        return { ok: false, code: 'refund_status_conflict', msg: '订单状态已变化,请刷新后重试' };
      }

      // ② 事务: 退款流水 + 状态流水; 失败补偿订单回原状态
      try {
        await db.runTransaction(async (t) => {
          await t.collection('pay_transaction').add({ data: {
            pay_no: refundNo,
            order_id,
            order_no: order.order_no,
            type: 'refund',
            amount_fen: paidFen,
            refund_fen: paidFen,
            channel: 'mock',
            is_mock: true,
            status: 'success',
            source: 'self_refund',
            operator_openid: openid,
            note: '用户自助全额退款',
            paid_at: now,
            created_at: now, updated_at: now, is_deleted: false
          }});
          await t.collection('order_status_log').add({ data: {
            order_id, from_status: fromStatus, to_status: 'S7',
            action: 'mock_refund', operator: openid,
            created_at: now, updated_at: now, is_deleted: false
          }});
        });
      } catch (e) {
        log.d(`mock_refund txn fail: ${e.message}; compensating order ${order_id} → ${fromStatus}`);
        // 补偿须同时把 CAS 已写的已退金额清零(fund.refunded_fen), 否则订单回原态却显示"已退"
        await col('order_main').where({ _id: order_id, status: 'S7' }).update({
          data: { status: fromStatus, refunded_at: 0, refund_fen: 0, refund_no: '', refund_source: '', refund_by: '', 'fund.refunded_fen': 0, updated_at: Date.now() }
        }).catch((e2) => reportCompensateFail(col, log, 'mock_refund', order_id, e2));
        return { ok: false, code: 'refund_db_fail', msg: '退款失败,请联系管理员' };
      }

      log.d(`mock_refund success: ${order.order_no} refund_no=${refundNo}`);
      // 退款成功通知双方(await 落库, 防函数 return 后异步写被回收; 失败不阻断资金链路)
      await Promise.allSettled([
        col('system_notice').add({ data: {
          to_openid: order.user_openid, order_id, type: 'refund',
          title: '退款成功', body: '金额将原路返回',
          action_key: 'jump_order', action_payload: { order_id },
          created_at: now, read: false
        }}),
        col('system_notice').add({ data: {
          to_openid: order.partner_openid, order_id, type: 'refund',
          title: '订单已退款', body: '该订单已取消并退款',
          action_key: 'jump_order', action_payload: { order_id },
          created_at: now, read: false
        }})
      ]);
      // R4(2026-11-18 双专家评审): 退款审计金额口径须与实退一致(paidFen), 原写 total_fen(加时后会高估)
      await writeAudit(db, log, { openid, role: 'user', category: 'business', action: 'mock_refund', target_type: 'order', target_id: order_id, detail: { order_id, order_no: order.order_no, refund_no: refundNo, amount_fen: paidFen }, result: 'ok', client_ip: clientIp, device });
      return {
        ok: true,
        data: { order_id, order_no: order.order_no, refund_no: refundNo, status: 'S7', is_mock: true }
      };
}

    // 4. 模拟打赏(已履约完成订单; 发单人主动给耍伴, 可多次; is_mock=true, 不改变订单状态)
async function mockTipAction(ctx) {
  const { event, openid, clientIp, device, action, db, _, $, col, log, writeAudit, isValidTipAmount, genPayNo, getOrder } = ctx;
      const { order_id, amount_fen } = event;
      if (!order_id) return { ok: false, code: 'tip_no_order', msg: '缺少订单 ID' };

      const order = await getOrder(order_id);
      if (!order) return { ok: false, code: 'tip_not_found', msg: '订单不存在' };
      if (order.user_openid !== openid) {
        return { ok: false, code: 'tip_not_owner', msg: '只能给自己的订单打赏' };
      }
      // 已履约完成: S5已完成 / S8已评价 / S9评价超时 / S10已关闭
      if (['S5', 'S8', 'S9', 'S10'].indexOf(order.status) < 0) {
        return { ok: false, code: 'tip_status', msg: `订单当前状态(${order.status})暂不能打赏,服务完成后可打赏` };
      }
      const amount = Number(amount_fen);
      if (!isValidTipAmount(amount)) {
        return { ok: false, code: 'tip_amount', msg: '打赏金额需为 1-500 元之间的整数' };
      }

      const now = Date.now();
      const tipNo = genPayNo('TIP');
      let tipTotal = amount;
      try {
        // 事务: 打赏流水 + 累计总额 同成同败; 事务内读旧总额计算新值(事务锁+快照隔离防并发丢失)
        await db.runTransaction(async (t) => {
          const cur = await t.collection('order_main').doc(order_id).get();
          tipTotal = ((cur.data && cur.data.tip_total_fen) || 0) + amount;
          // 打赏流水(is_mock=true; 逐笔记录: 金额+备注+时间)
          await t.collection('pay_transaction').add({ data: {
            pay_no: tipNo,
            order_id,
            order_no: order.order_no,
            partner_openid: order.partner_openid || '',  // 快照: 供耍伴钱包"打赏专栏"按人查询
            scene: order.scene || '',
            type: 'tip',
            amount_fen: amount,
            note: String(event.note || '').slice(0, 60),
            channel: 'mock',
            is_mock: true,
            status: 'success',
            paid_at: now,
            created_at: now, updated_at: now, is_deleted: false
          }});
          // 累计打赏总额: 原子 inc, 避免并发打赏读改写丢更新
          await t.collection('order_main').doc(order_id).update({ data: {
            tip_total_fen: _.inc(amount), updated_at: now
          }});
        });

        log.d(`mock_tip success: ${order.order_no} tip_no=${tipNo} amount=${amount}`);
        // 订单沟通同步: 通知耍伴收到打赏
        // 2026-10-30: await 落库, 防函数 return 后异步写被回收(与同文件支付/退款通知同口径)
        await col('system_notice').add({ data: {
          to_openid: order.partner_openid, order_id, type: 'tip',
          title: '收到打赏',
          body: `发单人打赏了你 ¥${(amount / 100).toFixed(2)}`,
          action_key: 'jump_order', action_payload: { order_id },
          created_at: now, read: false
        }}).catch(e => log.d('[notice] tip fail:', e.message));
        await writeAudit(db, log, { openid, role: 'user', category: 'business', action: 'mock_tip', target_type: 'order', target_id: order_id, detail: { order_id, order_no: order.order_no, tip_no: tipNo, amount_fen: amount }, result: 'ok', client_ip: clientIp, device });
        return {
          ok: true,
          data: { order_id, order_no: order.order_no, tip_no: tipNo, amount_fen: amount, tip_total_fen: tipTotal, is_mock: true }
        };
      } catch (e) {
        log.d(`mock_tip fail: ${e.message}`);
        return { ok: false, code: 'tip_db_fail', msg: '打赏失败,请稍后重试' };
      }
}

// P3-72(2026-12-13) 加时补付(阶段2, 总闸 real_pay_enabled 默认 0 → 行为零变化):
// 资金口径按 docs/specs/real-pay-extend-funding-spec.md §3.4 —— 流水唯一真值 + 原子补付 + 幂等
async function extendPayAction(ctx) {
  const { event, openid, clientIp, device, db, col, log, writeAudit, genPayNo, getOrder, getConfig, splitOrderAmount } = ctx;
  const cfg = await getConfig();
  if (Number(cfg && cfg.real_pay_enabled) !== 1) {
    return { ok: false, code: 'real_pay_disabled', msg: '模拟支付阶段不开放加时补付' };
  }
  const order_id = event && event.order_id;
  if (!order_id) return { ok: false, code: 'pay_no_order', msg: '缺少订单 ID' };
  const order = await getOrder(order_id);
  if (!order) return { ok: false, code: 'pay_not_found', msg: '订单不存在' };
  if (order.user_openid !== openid) return { ok: false, code: 'pay_not_owner', msg: '只能支付自己的订单' };
  const pp = order.pending_extend_pay;
  if (!pp || pp.status !== 'unpaid') {
    return { ok: false, code: 'extend_pay_no_pending', msg: '当前没有待补付的加时' };
  }
  const seq = Number(pp.extend_seq) || 0;
  const amount = Number(pp.amount_fen) || 0;
  if (!Number.isInteger(amount) || amount <= 0) {
    return { ok: false, code: 'extend_pay_amount', msg: '加时补付金额异常,请联系客服' };
  }
  // 幂等: 同单同 extend_seq 的成功流水只允许一笔
  try {
    const exist = await col('pay_transaction').where({
      order_id, type: 'extend_pay', extend_seq: seq, status: 'success', is_deleted: false
    }).limit(1).get();
    if (exist.data && exist.data.length > 0) {
      log.d(`extend_pay idempotent hit: ${order.order_no} seq=${seq}`);
      return { ok: true, data: { order_id, order_no: order.order_no, amount_fen: amount, idempotent: true } };
    }
  } catch (e) { log.d('extend_pay idempotent query fail:', e && e.message); }
  const now = Date.now();
  const paidBefore = (order.fund && Number(order.fund.paid_fen)) || 0;
  const newTotal = (Number(order.total_fen) || 0) + amount;
  // TP-3: 费率按订单快照版本读取(区域单); 存量/全局单 → 原全局费率(语义逐字保留); 位于 CAS 落账之前, fail-closed 直接拒绝
  let regionRate;
  try {
    regionRate = await resolveOrderRegionRate({ db, order, globalRateFen: cfg && cfg.platform_fee_rate_fen });
  } catch (e) {
    if (!(e && e.regionError)) throw e;
    log.d(`extend_pay region fail-closed: ${e.code}`);
    return { ok: false, code: e.code, msg: '订单区域结算规则不可用,请稍后再试' };
  }
  const sp = splitOrderAmount(newTotal, regionRate.rateFen);
  const payNo = genPayNo('EXT');
  let won;
  try {
    // CAS: 仅当待补付仍未支付且序号未变时落钱, 防并发双付
    won = await col('order_main').where({
      _id: order_id, 'pending_extend_pay.status': 'unpaid', 'pending_extend_pay.extend_seq': seq
    }).update({ data: {
      total_fen: newTotal,
      fee_fen: sp.feeFen,
      partner_income_fen: sp.partnerIncomeFen,
      'fund.paid_fen': paidBefore + amount,
      'pending_extend_pay.status': 'paid',
      'pending_extend_pay.paid_at': now,
      extend_paid_at: now,
      updated_at: now
    } });
  } catch (e) {
    log.d(`extend_pay cas fail: ${e.message}`);
    return { ok: false, code: 'pay_db_fail', msg: '补付失败,请稍后重试' };
  }
  if (!won.stats || won.stats.updated !== 1) {
    return { ok: false, code: 'extend_pay_conflict', msg: '加时补付状态已变化,请刷新后重试' };
  }
  try {
    await col('pay_transaction').add({ data: {
      order_id, type: 'extend_pay', extend_seq: seq, amount_fen: amount, pay_no: payNo,
      status: 'success', is_mock: false, created_at: now, is_deleted: false
    } });
  } catch (e) { log.w('extend_pay transaction write fail:', e && e.message); }
  await writeAudit(db, log, { openid, role: 'user', category: 'business', action: 'extend_pay', target_type: 'order', target_id: order_id, detail: { order_id, order_no: order.order_no, extend_seq: seq, amount_fen: amount, total_fen: newTotal, pay_no: payNo }, result: 'ok', client_ip: clientIp, device });
  log.d(`extend_pay ok: ${order.order_no} seq=${seq} +${amount}fen total=${newTotal}`);
  return { ok: true, data: { order_id, order_no: order.order_no, amount_fen: amount, total_fen: newTotal, pay_no: payNo } };
}

module.exports = {
  cashier_info: cashierInfoAction,
  mock_pay: mockPayAction,
  mock_refund: mockRefundAction,
  mock_tip: mockTipAction,
  extend_pay: extendPayAction,
};
