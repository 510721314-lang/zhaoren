// action_account.js — 从 index.js 物理抽出, 行为逐字不变; 共享符号经 ctx 注入, 禁 require('./index')

    // ───────── 5. 耍伴钱包: 余额+收益汇总 ─────────
async function balanceInfoAction(ctx) {
  const { event, openid, clientIp, device, action, _, $, col, computeBalance, aggRowSum, settleDueWithdrawals } = ctx;
      const partnerOpenid = openid;
      if (!partnerOpenid) return { ok: false, code: 'pay_no_openid', msg: '未获取到登录身份' };
      await settleDueWithdrawals(openid);  // T+1 到账回写(mock)
      // 2026-11-08 D4-5(评审取证修复): 云函数运行时 TZ=UTC, 原「本地时区 getter」会把日界算成北京 08:00;
      // 改为固定 +8 偏移(不依赖运行时 TZ), 并支持 event.now 注入以便单测
      const CN_OFFSET = 8 * 3600 * 1000;
      const nowMs = Number(event && event.now) || Date.now();
      const cnNow = new Date(nowMs + CN_OFFSET);  // 用 UTC getter 读北京墙钟
      const dayMs = 86400000;
      const todayMs = Date.UTC(cnNow.getUTCFullYear(), cnNow.getUTCMonth(), cnNow.getUTCDate()) - CN_OFFSET; // 北京当日 00:00
      const monthMs = Date.UTC(cnNow.getUTCFullYear(), cnNow.getUTCMonth(), 1) - CN_OFFSET;                 // 北京本月 1 日 00:00
      const dow = cnNow.getUTCDay() || 7;   // 周日=0 按 7 处理, 一周从周一起算
      const weekMs = todayMs - (dow - 1) * dayMs;                                                            // 北京本周一 00:00
      // 8 次独立查询合并为 1 批: 已结算收入/提现占用/在途/本月/完成数/信用等级/今日待履约/本周收入
      // 收入口径 = 服务收入 + 打赏(2026-10-05 打赏计入耍伴可结算收入, 与订单记录分列展示)
      const [settled, wR, splitting, monthList, countR, pp, pendingR, weekR] = await Promise.all([
        col('order_main').aggregate().match({ partner_openid: partnerOpenid, status: _.in(['S8','S9','S10']), is_deleted: _.neq(true) }).group({ _id: null, total: $.sum('$partner_income_fen'), tip: $.sum('$tip_total_fen') }).end().catch(() => ({ list: [] })),
        col('withdraw_record').aggregate().match({ openid: partnerOpenid, is_deleted: false }).group({ _id: '$status', total: $.sum('$amount_fen') }).end().catch(() => ({ list: [] })),
        // 2026-11-03 裁定: S6(已取消)不计入在途待结算, splitting 仅含 S2/S3/S5
        col('order_main').aggregate().match({ partner_openid: partnerOpenid, status: _.in(['S2','S3','S5']), is_deleted: _.neq(true) }).group({ _id: null, total: $.sum('$partner_income_fen'), tip: $.sum('$tip_total_fen') }).end().catch(() => ({ list: [] })),
        col('order_main').aggregate().match({ partner_openid: partnerOpenid, status: _.in(['S8','S9','S10']), service_completed_at: _.gte(monthMs), is_deleted: _.neq(true) }).group({ _id: null, total: $.sum('$partner_income_fen'), tip: $.sum('$tip_total_fen') }).end().catch(() => ({ list: [] })),
        col('order_main').where({ partner_openid: partnerOpenid, status: _.in(['S8','S9','S10']), is_deleted: _.neq(true) }).count().catch(() => ({ total: 0 })),
        col('partner_profile').where({ openid: partnerOpenid }).limit(1).get().catch(() => ({ data: [] })),
        // P2-12: 今日待履约(按 start_time 当日区间 + 未完成状态, 不再用累计完成数)
        col('order_main').where({ partner_openid: partnerOpenid, status: _.in(['S2','S3','S3.5']), start_time: _.gte(todayMs).and(_.lt(todayMs + dayMs)), is_deleted: _.neq(true) }).count().catch(() => ({ total: 0 })),
        // P2-13: 本周收入(本周一 00:00 起, 与钱包「本月收入」互补)
        col('order_main').aggregate().match({ partner_openid: partnerOpenid, status: _.in(['S8','S9','S10']), service_completed_at: _.gte(weekMs), is_deleted: _.neq(true) }).group({ _id: null, total: $.sum('$partner_income_fen'), tip: $.sum('$tip_total_fen') }).end().catch(() => ({ list: [] }))
      ]);
      // 余额口径统一走 _shared/money_rules.js computeBalance(与 withdraw 同源防漂移)
      const bal = computeBalance({ settledAgg: settled.list && settled.list[0], withdrawGroups: (wR && wR.list) || [] });
      const settledFen = bal.settledFen;
      const processingW = bal.processingFen;
      const withdrawableFen = bal.availableFen;
      const splittingFen = aggRowSum(splitting.list && splitting.list[0]);
      const monthIncomeFen = aggRowSum(monthList.list && monthList.list[0]);
      // 打赏累计(已结算口径, 与订单记录 tip_total_fen 一致) —— 2026-10-05 打赏进入可结算收入
      const settledTipFen = bal.tipFen;
      let creditLevel = 'L1';
      // 评审修复(2026-11-19 R3-17): 字段名订正 score → credit_score(P3-59/63 已实证改名) ——
      // 原读不存在字段致钱包页信用分恒 0、等级恒 L1(纯展示层)
      if (pp.data && pp.data[0]) {
        const score = pp.data[0].credit_score || 0;
        // 对齐 PRD R005(与 enums.js CREDIT_LEVEL 一致): 百段制
        creditLevel = score >= 900 ? 'L4' : score >= 800 ? 'L3' : score >= 700 ? 'L2' : 'L1';
      }
      return {
        ok: true,
        data: {
          withdrawable_fen: withdrawableFen,
          splitting_fen: splittingFen,
          processing_fen: processingW,
          month_income_fen: monthIncomeFen,
          total_income_fen: settledFen,   // 累计收入 = 已结算总收入(2026-09-24 wallet 累计收入显示修复)
          tip_income_fen: settledTipFen,  // 其中打赏累计(订单记录与钱包对账用)
          total_completed: countR.total || 0,
          today_pending: pendingR.total || 0,                 // P2-12: 今日待履约(替代原 total_completed 的误用)
          week_income_fen: aggRowSum(weekR.list && weekR.list[0]),  // P2-13: 本周收入(周一 00:00 起)
          credit_level: creditLevel,
          // P3-16(2026-11-03): 信用分与等级统一取 partner_profile; R3-17(2026-11-19) 字段名订正 credit_score
          credit_score: (pp.data && pp.data[0] && typeof pp.data[0].credit_score === 'number') ? pp.data[0].credit_score : null
        }
      };
}

    // ───────── 6. 耍伴钱包: 收益明细列表(接单收入栏, 支持时间段条件查询) ─────────
async function incomeListAction(ctx) {
  const { event, openid, clientIp, device, action, _, $, col } = ctx;
      const partnerOpenid = openid;
      if (!partnerOpenid) return { ok: false, code: 'pay_no_openid', msg: '未获取到登录身份' };
      // C-P3-2(2026-12-03): 入参加固 —— limit 钳 [1,50] 防负数下传 skip 异常、skip 限非负整数、
      // status 限订单状态枚举白名单防对象型 command 注入、时间戳限数字防 _.gte({}) 触发 500。
      // 合法输入行为完全不变(透传), 仅过滤非法值。
      const limit = Math.max(1, Math.min(Math.floor(Number(event.limit) || 20), 50));
      const skip = Math.max(0, Math.floor(Number(event.skip) || 0));
      // 订单状态存储口径全集(来源 _shared/order_state.js: MAIN_AXIS + SIDE_STATES + TERMINAL_STATES + LEGACY_STATES)
      const ORDER_STATUS_WL = ['S0','S1','S2','S2_5','S2_6','S3','S3_6','S3.5','S4','S5','S6','S7','S8','S9','S10','S10.5'];
      const q = { partner_openid: partnerOpenid, is_deleted: _.neq(true) };
      if (event.status_in) {
        const arr = String(event.status_in).split(',').map((s) => s.trim()).filter((s) => ORDER_STATUS_WL.includes(s));
        if (arr.length) q.status = _.in(arr);
      } else if (typeof event.status === 'string' && ORDER_STATUS_WL.includes(event.status)) {
        q.status = event.status;
      }
      // 时间段条件: start_ts/end_ts(按服务完成时间 service_completed_at, 与 balance_info 本月口径一致)
      const sTs = Number(event.start_ts), eTs = Number(event.end_ts);
      if (Number.isFinite(sTs)) q.service_completed_at = _.gte(sTs);
      if (Number.isFinite(eTs)) q.service_completed_at = _.lte(eTs);
      // 汇总(当前筛选范围): 笔数 + 服务收入合计 + 打赏合计, 与明细同口径
      const summaryR = await col('order_main').aggregate().match(q)
        .group({ _id: null, count: $.sum(1), total: $.sum('$partner_income_fen'), tip: $.sum('$tip_total_fen') })
        .end().catch(() => ({ list: [] }));
      const sg = (summaryR.list && summaryR.list[0]) || {};
      const r = await col('order_main').where(q).orderBy('service_completed_at', 'desc').orderBy('created_at', 'desc').skip(skip).limit(limit).get();
      const list = (r.data || []).map((o) => ({
        order_id: o._id,
        order_no: o.order_no,
        scene: o.scene,
        status: o.status,
        partner_income_fen: o.partner_income_fen || 0,
        tip_total_fen: o.tip_total_fen || 0,
        fee_fen: o.fee_fen || 0,
        total_fen: o.total_fen || 0,
        service_completed_at: o.service_completed_at || null,
        created_at: o.created_at
      }));
      return {
        ok: true,
        data: {
          list,
          summary: { count: sg.count || 0, service_income_fen: sg.total || 0, tip_fen: sg.tip || 0 }
        }
      };
}

    // ───────── 6b. 耍伴钱包: 打赏逐笔明细(打赏专栏, 按耍伴维度, 支持时间段条件查询) ─────────
async function tipIncomeListAction(ctx) {
  const { event, openid, clientIp, device, action, _, $, col } = ctx;
      const partnerOpenid = openid;
      if (!partnerOpenid) return { ok: false, code: 'pay_no_openid', msg: '未获取到登录身份' };
      // 2026-12-06 修复: 入参加固(对齐 income_list), 负数/非数字 limit/skip 兜底, 时间戳仅接受有限数值
      const limit = Math.max(1, Math.min(Number(event.limit) || 20, 50));
      const skip = Math.max(0, Number(event.skip) || 0);
      const q = { type: 'tip', status: 'success', partner_openid: partnerOpenid, is_deleted: _.neq(true) };
      if (event.start_ts && Number.isFinite(Number(event.start_ts))) q.created_at = _.gte(Number(event.start_ts));
      if (event.end_ts && Number.isFinite(Number(event.end_ts))) q.created_at = _.lte(Number(event.end_ts));
      // 汇总(当前筛选范围): 笔数 + 金额合计
      const summaryR = await col('pay_transaction').aggregate().match(q)
        .group({ _id: null, count: $.sum(1), total: $.sum('$amount_fen') })
        .end().catch(() => ({ list: [] }));
      const sg = (summaryR.list && summaryR.list[0]) || {};
      const r = await col('pay_transaction').where(q).orderBy('created_at', 'desc').skip(skip).limit(limit).get();
      const list = (r.data || []).map((t) => ({
        pay_no: t.pay_no,
        order_no: t.order_no || '',
        scene: t.scene || '',
        amount_fen: t.amount_fen || 0,
        note: t.note || '',
        created_at: t.created_at
      }));
      return {
        ok: true,
        data: { list, summary: { count: sg.count || 0, sum_fen: sg.total || 0 } }
      };
}

    // 2026-11-08 安全整改: 原 migrate_tip_partner(历史打赏流水补 partner_openid/scene)已删除。
    // 原因: 该 action 不在 MOCK_ONLY_ACTIONS, 也未做角色/二次鉴权 → 任意登录用户可批量改写财务归属字段。
    // 影响面: 一次性回填已完成(云端实测 47 笔打赏流水缺 partner_openid 的残留 = 0);
    //         mock_tip 自 2026-10 起即在流水写入时落快照, 不会产生新的缺失行;
    //         运维若仍需回填, 走 admin-web 的 fn_migrate_tip_partner(X-Admin-Key 保护, 直查 DB)。

module.exports = {
  balance_info: balanceInfoAction,
  income_list: incomeListAction,
  tip_income_list: tipIncomeListAction,
};
