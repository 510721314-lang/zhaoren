// order-action · 查询分组（从 index.js 物理抽出，行为逐字不变）
// 共享符号通过 ctx 注入，禁止反向 require('./index')。

// 场景中文名兜底映射(规范源 _shared/scene_meta.js, 修改后跑 sync-scene-meta.ps1)
const { SCENE_NAMES: SCENE_NAME } = require('./scene_meta');

async function detail(ctx) {
  const { getOrder, roleOf, getConfirmation, col, _, log, allConfirmed, CONFIRM_FIELDS, maskContact, getConfig, canManualUrge, buildOrderSummary, openid, order_id } = ctx;
  // ───────── 订单详情(全字段 + 四确认状态 + 评价, 仅参与方可读) ─────────
  const order = await getOrder(order_id);
  if (!order) return { ok: false, code: 'oa_not_found', msg: '订单不存在' };
  const role = roleOf(order, openid);
  if (!role) return { ok: false, code: 'oa_not_participant', msg: '你不是该订单参与方' };

  // 并行:7 个独立查询(确认单 + 评价 + 双昵称 + sos + checkin + 需求)合并为 1 批, 冷启动压到 2s 内
  const [conf, evR, uR, pR, sosR, ckR, dmR] = await Promise.all([
    getConfirmation(order_id),
    col('evaluation').where({ order_id, is_deleted: false }).limit(1).get().catch(() => ({ data: [] })),
    col('user_account').where({ openid: order.user_openid }).limit(1).get().catch(() => ({ data: [] })),
    col('user_account').where({ openid: order.partner_openid }).limit(1).get().catch(() => ({ data: [] })),
    col('safety_report').where({ order_id, type: 'sos', status: 'active', is_deleted: false }).orderBy('created_at', 'desc').limit(1).get().catch(() => ({ data: [] })),
    col('safety_report').where({ order_id, type: 'checkin', is_deleted: false }).orderBy('created_at', 'desc').limit(3).get().catch(() => ({ data: [] })),
    // 需求标题/详细描述(2026-10-16 新增展示): 按 demand_id 反查 demand, 并入既有查询并行(不新增串行耗时); 历史单无 demand_id 或查不到 → { data: null }
    order.demand_id ? col('demand').doc(order.demand_id).get().catch(() => ({ data: null })) : Promise.resolve({ data: null })
  ]);

  // 需求标题/详细描述(2026-10-16 用户批准 D1 方案「订单详情应显示订单标题和详细描述」)
  // 拆分口径与 demand-publish/action_query.js L58-60 一致: 发布时 demand.remark = `标题｜详细描述`(全角｜拼接, 见 publish.js L979)
  //   → 按全角｜拆两段; 无｜则仅标题; 标题兜底 content_options[0]; demand 查不到 → 两值均空(前端 wx:if 自然隐藏)
  const dmRemark = String((dmR.data && dmR.data.remark) || '');
  const dmParts = dmRemark.split('｜');
  const demandTitle = dmParts[0] ? dmParts[0].trim() : ((order.content_options && order.content_options[0]) || '');
  const demandDesc = dmParts[1] ? dmParts[1].trim() : '';

  // 确认单
  let confirm = null;
  if (conf) {
    const fields = {};
    let confirmedCount = 0;
    for (const f of CONFIRM_FIELDS) {
      const it = conf.items[f] || {};
      if (it.user_ok) confirmedCount++;
      if (it.partner_ok) confirmedCount++;
      fields[f] = { value: it.value, user_ok: !!it.user_ok, partner_ok: !!it.partner_ok };
    }
    confirm = { items: fields, confirmed_count: confirmedCount, total_count: 8, all_confirmed: allConfirmed(conf.items), version: conf.version || 1 };
  }

  // 评价
  let evaluation = null;
  if (evR.data && evR.data[0]) {
    evaluation = { star: evR.data[0].star, content: evR.data[0].content || '' };
  }

  // 昵称
  let userNickname = '发单人', partnerNickname = '耍伴';
  if (uR.data && uR.data[0] && uR.data[0].nickname) userNickname = uR.data[0].nickname;
  if (pR.data && pR.data[0] && pR.data[0].nickname) partnerNickname = pR.data[0].nickname;
  // 评价页摘要头像补下发(2026-12-11): partner 的 user_account 行在上方 pR 已查出, 投影漏透出;
  // 白名单口径同广场 active_partners(https:/cloud://), 防 openid 串被当头像; 旧调用方忽略新字段向后兼容
  let partnerAvatar = '';
  if (pR.data && pR.data[0] && /^(https?:|cloud:\/\/)/.test(pR.data[0].avatar || '')) {
    partnerAvatar = pR.data[0].avatar;
  }

  // 需求方查看耍伴联系方式(阶段C/D, 2026-10-14 规范 §2.2 确认弹窗): 实名全名(real_name) +
  // 脱敏号(phone_mask = 加密存储的展示掩码, 无需解密; phone 明文字段在 user-login 落库时已 _.remove)
  let partnerContact = null;
  if (role === 'user' && pR.data && pR.data[0]) {
    const pAcc = pR.data[0];
    const pRealName = String(pAcc.real_name || '').trim();
    const pPhoneMask = String(pAcc.phone_mask || '').trim();
    if (pRealName || pPhoneMask) partnerContact = { real_name: pRealName, phone_mask: pPhoneMask };
  }

  // 联系信息(过渡版, 2026-10-09): 接单方且订单已支付后 → 展示对方脱敏号;
  // 代发单展示两条: 需求发布者 + 被代发人(关系); 普通单仅发布者。真实号一律不外传; 拨打为占位(二期接号码保护)。
  let contactDisplay = null;
  if (role === 'partner' && order.demand_id
    && ['S2', 'S3', 'S3.5', 'S4', 'S5', 'S8', 'S9'].indexOf(order.status) >= 0) {
    try {
      const dmR = await col('demand').doc(order.demand_id).get();
      const dm = dmR && dmR.data;
      if (dm) {
        const items = [];
        // P3-3 批1: 优先落库掩码(密文文档无明文 contact_phone), 回退旧字段现算
        const ownerMasked = dm.phone_mask || dm.contact_phone_mask || maskContact(dm.contact_phone);
        if (ownerMasked) items.push({ who: '需求发布者', masked: ownerMasked });
        const isProxy = dm.publish_type === 'proxy' && dm.service_target;
        if (isProxy) {
          const proxyMasked = maskContact(dm.service_target.phone || dm.service_target.phone_mask);
          if (proxyMasked) items.push({ who: `被代发人（${dm.service_target.relation || '亲友'}）`, masked: proxyMasked });
        }
        if (items.length) {
          contactDisplay = {
            items,
            note: '号码保护中，暂不支持直接拨打；可先通过「联系用户」聊天沟通'
          };
        }
      }
    } catch (e) { log.d(`contact display fail: ${e.message}`); }
  }

  // safety
  const safety = { help_flag: !!order.help_flag, active_sos: null, checkins: [] };
  const activeSos = sosR.data && sosR.data[0];
  if (activeSos) safety.active_sos = { reporter_role: activeSos.reporter_role || '', created_at: activeSos.created_at || null };
  safety.checkins = (ckR.data || []).map(r => ({
    reporter_role: r.reporter_role || '', created_at: r.created_at || null, location: r.location || null
  }));

  // Wave2 止血⑥: 催办信息（用户视角：入口可见性 + 次数；T+1h 自动标记 urge_t1_at 表示入口已由定时器点亮）
  const cfg = await getConfig();
  const urgeGate = canManualUrge(order, Date.now(), cfg);
  const urge = {
    count: Number(order.urge_count) || 0,
    max: urgeGate.max || (cfg && cfg.urge_max_count) || 2,
    can_urge: role === 'user' && urgeGate.ok,
    code: urgeGate.ok ? '' : (urgeGate.code || ''),   // 2026-11-02: 供前端按原因显示按钮文案
    auto_reminded: !!order.urge_t1_at,
    logs: Array.isArray(order.urge_logs) ? order.urge_logs.slice(-3) : []
  };

  // 投诉详情(2026-10-12): 仅回传展示所需字段, 不泄露 dispute_handled_by(管理员 openid, 与 timeline 口径一致)
  // status 派生顺序: 已撤回(撤回也会置 dispute_state=resolved, 必须先判) → 平台已处理 → 处理中
  const complaintInfo = (order.complaint_at || order.complaint_reason) ? {
    mine: !!order.complaint_by && order.complaint_by === openid,
    by_role: !order.complaint_by ? 'system' : (order.complaint_by === order.user_openid ? 'user' : 'partner'),
    reason: order.complaint_reason || '',
    at: Number(order.complaint_at) || 0,
    withdrawn_at: Number(order.complaint_withdrawn_at) || 0,
    status: (Number(order.complaint_withdrawn_at) || 0) > 0
      ? 'withdrawn'
      : (order.dispute_state === 'resolved' ? 'resolved' : 'open'),
    handled_at: Number(order.dispute_handled_at) || 0,
    result_note: order.dispute_state === 'resolved' ? String(order.admin_note || '').slice(0, 200) : '',
    // P3-③: 投诉卡退款金额优先取 fund.refunded_fen(争议裁决退款实际已退), 兼容回退 order.refund_fen(取消退款)
    refund_fen: Number(order.fund && order.fund.refunded_fen) || Number(order.refund_fen) || 0
  } : null;

  // 付款后信息全量展示(2026-10-12): 资金/退款/争议/费用明细 —— 一律不外传 openid(refund_by/dispute_handled_by 不返回)
  const fund = order.fund ? {
    paid_fen: Number(order.fund.paid_fen) || 0,
    refunded_fen: Number(order.fund.refunded_fen) || 0,
    settle_state: String(order.fund.settle_state || ''),
    settled_at: Number(order.fund.settled_at) || 0
  } : null;
  const refundFen = Number(order.refund_fen) || 0;
  const refund = refundFen > 0 ? {
    fen: refundFen,
    no: String(order.refund_no || ''),
    source: String(order.refund_source || ''),
    at: Number(order.refunded_at) || 0
  } : null;
  const dispute = {
    state: String(order.dispute_state || 'none'),
    type: String(order.dispute_type || ''),
    opened_at: Number(order.dispute_opened_at) || 0
  };
  const fees = {
    total_fen: Number(order.total_fen) || 0,
    fee_fen: Number(order.fee_fen) || 0,
    partner_income_fen: Number(order.partner_income_fen) || 0,
    aa_tier: String(order.aa_tier || '')
  };
  // C-P3-1(2026-12-03): 详情下发剔除 by_openid(防泄露对方 openid), 保留 by_role 等前端所需字段;
  // 服务端内部判断(action_cancel / order-timer / need_confirm 等)仍直读库字段, 不受影响
  const dropOpenid = (o) => { if (!o) return null; const { by_openid, ...rest } = o; return rest; };
  const pmSafe = dropOpenid(order.pending_modify);
  const peSafe = dropOpenid(order.pending_extend);

  return {
    ok: true,
    data: {
      order_id,
      order_no: order.order_no,
      demand_no: order.demand_no || '',
      // 需求标题/详细描述(2026-10-16 新增): 订单详情「订单信息」卡展示; 存量订单经 demand_id 反查同样可得
      demand_title: demandTitle,
      demand_desc: demandDesc,
      scene: order.scene,
      scene_name: SCENE_NAME[order.scene] || order.scene,
      content_options: order.content_options || [],
      location: order.location || null,
      start_time: order.start_time,
      duration_h: order.duration_h,
      total_fen: order.total_fen,
      fee_fen: order.fee_fen,
      partner_income_fen: order.partner_income_fen,
      tip_total_fen: order.tip_total_fen || 0,
      aa_tier: order.aa_tier || '',
      status: order.status,
      role,
      contact_display: contactDisplay,
      pay_expire_at: order.pay_expire_at || null,
      service_started_at: order.service_started_at || null,
      service_completed_at: order.service_completed_at || null,
      evaluated_at: order.evaluated_at || null,
      created_at: order.created_at || null,
      confirm,
      evaluation,
      safety,
      user_nickname: userNickname,
      partner_nickname: partnerNickname,
      partner_avatar: partnerAvatar,     // 2026-12-11 新增: 评价页摘要头像(白名单已过滤, 空串=无头像)
      partner_contact: partnerContact,   // 需求方视角: 耍伴实名 + 脱敏号(仅 role=user 且有数据时非空)
      milestone: order.milestone || null,
      user_confirm: order.user_confirm || null,
      // 履约留痕(2026-10-14 需求B一期可视化): 开始履约的现场照片+耍伴定位, 双方可见(规范 C14)
      // fileID 直接供前端 <image src> / wx.previewImage 使用(与爽约证据同约定, 无需换临时链接)
      service_start_evidence: order.service_start_evidence || null,
      // 阶段F(2026-10-15): 履约完毕的完成照片+定位快照, 双方可见(规范 §2.3 第4条 / C14)
      service_finish_evidence: order.service_finish_evidence || null,
      modify_count: Number(order.modify_count) || 0,
      pending_modify: pmSafe,
      // 2026-11-04: S1 变更协商在途态(详情页只读展示; 不回 token, 处理统一收口到聊天页)
      pending_change: order.pending_change ? {
        field: order.pending_change.field,
        old_value: order.pending_change.old_value,
        new_value: order.pending_change.new_value,
        by_role: order.pending_change.by_role,
        reason: String(order.pending_change.reason || '').slice(0, 60),
        expire_at: Number(order.pending_change.expire_at) || 0
      } : null,
      // 改期结果(2026-10-12): 供详情页**双方**展示最近一次改期处理结果(同意/拒绝), 前端据此在 S2/S2_5 展示
      modify_confirmed_at: Number(order.modify_confirmed_at) || 0,
      modify_rejected_at: Number(order.modify_rejected_at) || 0,
      pending_extend: peSafe,
      // P3-72(2026-12-13): 加时待补付(仅存在时下发 → 旧单响应零字段变化, A/B detail_ok 保持等价)
      ...(order.pending_extend_pay ? { pending_extend_pay: {
        extend_seq: Number(order.pending_extend_pay.extend_seq) || 0,
        amount_fen: Number(order.pending_extend_pay.amount_fen) || 0,
        status: order.pending_extend_pay.status || 'unpaid'
      } } : {}),
      // 撤回投诉入口(仅发起人、且平台未受理=订单仍 S10.5 时可见); 争议升级场景 complaint_by 为空时双方均可撤
      // Bug B 修复(2026-11-24): 仅投诉型争议(dispute_type='complaint')可自助撤回; cancel 争议须平台裁决, 不显示撤回入口
      can_withdraw_complaint: order.status === 'S10.5' && order.dispute_type === 'complaint' && (!order.complaint_by || order.complaint_by === openid),
      complaint: complaintInfo,
      fund, refund, dispute, fees,
      // 争议/申诉冻结位(2026-10-12): 前端据此隐藏「发起投诉」等推进类入口(D2: 谁先发起谁冻结)
      frozen: !!order.frozen,
      // W3 补丁(2026-11-24): 协商型取消数据回传 —— 此前漏传导致详情页取消三态栏空白(用户实证 890 单)
      cancel_request: order.cancel_request ? {
        status: String(order.cancel_request.status || ''),
        by: String(order.cancel_request.by || ''),
        at: Number(order.cancel_request.at) || 0,
        deadline: Number(order.cancel_request.deadline) || 0,
        reason: String(order.cancel_request.reason || '').slice(0, 50),
        reject_reason: String(order.cancel_request.reject_reason || '').slice(0, 50),
        withdraw_reason: String(order.cancel_request.withdraw_reason || '').slice(0, 50)
      } : null,
      cancel_cooldown_until: Number(order.cancel_cooldown_until) || 0,
      urge,
      order_summary: buildOrderSummary(order)
    }
  };
}

async function my_orders(ctx) {
  const { event, openid, col, _, log, buildOrderSummary, haversineKm, estimateCommute } = ctx;
  const role = event.role === 'user' ? 'user' : 'partner';
  const queryField = role === 'partner' ? 'partner_openid' : 'user_openid';
  // tab 过滤(与前端 TAB 同口径; 状态字面量用落库值: S2_5 / S3.5 / S10.5)
  // 2026-10-28: 承接视角细分 tab —— confirm(待确认 S1) / done(已完成 S5 + 终态 S8 已评价、S9 评价超时) / canceled(已取消 S6)
  const FILTER_STATUS = {
    pay: ['S0'],
    doing: ['S1', 'S2', 'S2_5', 'S3', 'S3.5'],
    eval: ['S5'],
    after: ['S6', 'S7', 'S9', 'S10', 'S10.5'],
    confirm: ['S1'],
    done: ['S5', 'S8', 'S9'],
    canceled: ['S6']
  };
  const VALID_FILTERS = ['all', 'pay', 'doing', 'eval', 'after', 'confirm', 'done', 'canceled'];
  const filter = (VALID_FILTERS.indexOf(event.filter) >= 0) ? event.filter : 'all';
  // 分页: 倒序(created_at desc), 每页最多 50
  const page = Math.max(1, Number(event.page) || 1);
  const pageSize = Math.min(50, Math.max(1, Number(event.page_size) || 20));

  const where = { [queryField]: openid, is_deleted: false };
  if (filter !== 'all') where.status = _.in(FILTER_STATUS[filter]);

  let orders = [];
  try {
    const r = await col('order_main').where(where)
      .orderBy('created_at', 'desc')
      .skip((page - 1) * pageSize).limit(pageSize).get();
    orders = r.data || [];
  } catch (e) {
    log.d(`my_orders query fail: ${e.message}`);
    return { ok: false, code: 'oa_list_fail', msg: '订单查询失败' };
  }

  // 需求标题/详细描述(2026-10-17 新增展示): 按本页订单的 demand_id 一次批量反查 demand(不逐条查);
  // 查不到/无 demand_id → 对应条目两值兜底空(前端 wx:if 自然隐藏)
  const demandIds = Array.from(new Set(orders.map((o) => o.demand_id).filter(Boolean)));
  const demandMap = {};
  if (demandIds.length) {
    try {
      const dmR = await col('demand').where({ _id: _.in(demandIds) }).limit(demandIds.length).get();
      (dmR.data || []).forEach((d) => { demandMap[d._id] = d; });
    } catch (e) { log.d(`my_orders demand join fail: ${e.message}`); }
  }

  // 发单人视角: 订单在耍伴接单后才生成, 已发布但仍待接单(matching)的需求需一并展示
  let pendingDemands = [];
  if (role === 'user') {
    try {
      const dr = await col('demand').where({
        creator_openid: openid, status: 'matching', is_deleted: false
      }).orderBy('created_at', 'desc').limit(20).get();
      pendingDemands = (dr.data || []).map((d) => {
        // 需求标题/详细描述(2026-10-17 新增展示): 待接单需求本身即 demand, 直接按其 remark 全角｜拆分(口径同 detail)
        const dParts = String(d.remark || '').split('｜');
        const dCO = d.content_options || (d.content_option ? [d.content_option] : []);
        return {
        item_type: 'demand',
        order_id: d._id,
        demand_id: d._id,
        order_no: d.demand_no,
        scene: d.scene,
        scene_name: SCENE_NAME[d.scene] || d.scene,
        content_options: d.content_options || (d.content_option ? [d.content_option] : []),
        // 需求标题/详细描述(2026-10-17): 标题兜底 content_options[0]
        demand_title: dParts[0] ? dParts[0].trim() : (dCO[0] || ''),
        demand_desc: dParts[1] ? dParts[1].trim() : '',
        location_name: (d.location && d.location.name) || '',
        location_lat: (d.location && d.location.latitude) || null,
        location_lng: (d.location && d.location.longitude) || null,
        start_time: d.start_time,
        duration_h: d.duration_h,
        total_fen: d.total_fen,
        status: 'PENDING',   // 前端映射为"待接单"
        commute: null,
        order_summary: buildOrderSummary({
          order_no: d.demand_no, scene: d.scene, content_options: d.content_options || (d.content_option ? [d.content_option] : []),
          total_fen: d.total_fen, duration_h: d.duration_h, headcount: d.headcount,
          created_at: d.created_at, start_time: d.start_time, location: d.location || null, aa_tier: d.aa_tier
        })
        };
      });
    } catch (e) {
      log.d(`my_orders pending demands query fail: ${e.message}`);
    }
  }

  const ACTIVE_STATUS = ['S0', 'S1', 'S2', 'S3', 'S3.5'];

  const orderItems = orders.map((o, idx) => {
    // 需求标题/详细描述(2026-10-17 新增展示): demandMap 批量反查 + 全角｜拆分(口径同 detail)
    const dmParts = String((demandMap[o.demand_id] && demandMap[o.demand_id].remark) || '').split('｜');
    const item = {
      item_type: 'order',
      order_id: o._id,
      order_no: o.order_no,
      // 需求标题/详细描述(2026-10-17): 订单列表展示; 存量单经 demand_id 反查同样可得
      demand_title: dmParts[0] ? dmParts[0].trim() : ((o.content_options && o.content_options[0]) || ''),
      demand_desc: dmParts[1] ? dmParts[1].trim() : '',
      scene: o.scene,
      scene_name: SCENE_NAME[o.scene] || o.scene,
      content_options: o.content_options || [],
      location_name: (o.location && o.location.name) || '',
      location_lat: (o.location && o.location.latitude) || null,
      location_lng: (o.location && o.location.longitude) || null,
      start_time: o.start_time,
      duration_h: o.duration_h,
      end_time: o.start_time + (o.duration_h || 1) * 3600 * 1000,
      total_fen: o.total_fen,
      status: o.status,
      // 改期待确认红点: 订单处于 S2_5 且改期发起人不是当前查看者（2026-11-10: 原误写 S2.5 永不命中）
      need_confirm: o.status === 'S2_5' && !!(o.pending_modify && o.pending_modify.by_openid !== openid),
      commute: null,
      order_summary: buildOrderSummary(o)
    };

    // 计算到下一单的通勤(当前单结束 → 下一单开始)
    const next = orders[idx + 1];
    if (next && o.location && next.location &&
        o.location.latitude && next.location.latitude) {
      const km = haversineKm(
        o.location.latitude, o.location.longitude,
        next.location.latitude, next.location.longitude
      );
      const est = estimateCommute(km);
      const gapMin = Math.round((next.start_time - item.end_time) / 60000);
      // 预警:间隔时间小于最快通勤方式(驾车)所需时间
      const tight = gapMin < est.drive_min;
      item.commute = {
        to_location: (next.location && next.location.name) || '',
        gap_min: gapMin,
        distance_km: est.distance_km,
        walk_min: est.walk_min,
        bike_min: est.bike_min,
        bus_min: est.bus_min,
        drive_min: est.drive_min,
        tight
      };
    }
    return item;
  });

  // PENDING 待接单需求: 仅 user+all+第一页 置顶拼接(不参与分页计数)
  const list = (pendingDemands.length && filter === 'all' && page === 1)
    ? [...pendingDemands, ...orderItems]
    : orderItems;
  return { ok: true, data: { role, list, page, page_size: pageSize, has_more: orders.length === pageSize } };
}

async function my_counts(ctx) {
  const { event, openid, col, _ } = ctx;
  const role = event.role === 'partner' ? 'partner' : 'user';
  const openidField = role === 'partner' ? 'partner_openid' : 'user_openid';
  const COL = col('order_main');
  // 6 次独立 count 合并为 1 批, 冷启动压到 1s 内
  const [pay, doing, eval, afterSale] = await Promise.all([
    // 待支付 S0 只属于 user 视角(partner 看不到)
    COL.where({ user_openid: openid, status: 'S0', is_deleted: false }).count().catch(() => ({ total: 0 })),
    // 进行中
    COL.where({ [openidField]: openid, status: _.in(['S1','S2','S2_5','S3','S3.5']), is_deleted: false }).count().catch(() => ({ total: 0 })),
    // 待评价
    COL.where({ [openidField]: openid, status: 'S5', is_deleted: false }).count().catch(() => ({ total: 0 })),
    // 售后(双方都能看) — 2026-11-18 评审修复: 裸 $or 非法, 改 _.and([_.or(...)])
    COL.where(_.and([
      _.or([{ user_openid: openid }, { partner_openid: openid }]),
      { status: _.in(['S6','S7','S9','S10','S10.5']) },
      { is_deleted: false }
    ])).count().catch(() => ({ total: 0 }))
  ]);
  return { ok: true, data: {
    role,
    pending_pay: pay.total || 0,
    in_progress: doing.total || 0,
    pending_eval: eval.total || 0,
    after_sales: afterSale.total || 0
  }};
}

async function notice_list(ctx) {
  const { event, openid, col, _, log, buildOrderSummary } = ctx;
  const limit = Math.min(Number(event.limit) || 50, 100);
  const skip = Number(event.skip) || 0;
  // 2026-10-27: list 与 unread 并行, 减少一次串行 DB 往返(客户端 6s 超时下关键)
  const [list, unread] = await Promise.all([
    // 2026-12-21 P3-76: 补 is_deleted 过滤(用 neq(true) 兼容历史无该字段文档), 软删通知不再下发
    col('system_notice').where({ to_openid: openid, type: _.neq('error_scan'), is_deleted: _.neq(true) })
      .orderBy('created_at', 'desc')
      .skip(skip)
      .limit(limit)
      .get(),
    col('system_notice').where({ to_openid: openid, read: false, type: _.neq('error_scan'), is_deleted: _.neq(true) }).count()
  ]);
  // 订单概要(所有订单类通知前置统一概要): 批量关联 order_main
  const orderIds = Array.from(new Set((list.data || []).map((n) => n.order_id).filter(Boolean)));
  const orderMap = {};
  if (orderIds.length) {
    try {
      const orders = await col('order_main').where({ _id: _.in(orderIds) }).limit(100).get();
      (orders.data || []).forEach((o) => { orderMap[o._id] = o; });
    } catch (e) { log.d('notice order join fail:', e.message); }
  }
  // 需求标题/详细描述(2026-10-17 新增展示): 按订单 demand_id 一次批量反查 demand
  const dmIds = Array.from(new Set(Object.values(orderMap).map((o) => o.demand_id).filter(Boolean)));
  const dmMap = {};
  if (dmIds.length) {
    try {
      const dmr = await col('demand').where({ _id: _.in(dmIds) }).limit(dmIds.length).get();
      (dmr.data || []).forEach((d) => { dmMap[d._id] = d; });
    } catch (e) { log.d('notice demand join fail:', e.message); }
  }
  const decorated = (list.data || []).map((n) => {
    const order = n.order_id ? orderMap[n.order_id] : null;
    const dmParts = String((order && dmMap[order.demand_id] && dmMap[order.demand_id].remark) || '').split('｜');
    return Object.assign({}, n, {
      order_summary: order ? buildOrderSummary(order) : '',
      // 2026-11-09: 下发订单当前状态(联表对象已在手, 零额外查询)——通知点击按状态直达操作入口(S0→支付/S1→四确认/其余→详情)
      order_status: order ? order.status : '',
      // 2026-11-10: 通知归属标记——收银台直达前先判是否为该单发单人(cashier_info 服务端仅允许本人),
      // 否则耍伴点「四确认全部完成」S0 通知会被拒「只能查看自己的订单」(联表对象已在手, 零额外查询)
      i_am_creator: !!(order && order.user_openid === openid),
      // 需求标题/详细描述(2026-10-17): 通知列表展示; 标题兜底 content_options[0]
      demand_title: dmParts[0] ? dmParts[0].trim() : (((order && order.content_options) || [])[0] || ''),
      demand_desc: dmParts[1] ? dmParts[1].trim() : ''
    });
  });
  return { ok: true, data: { list: decorated, unread: unread.total } };
}

// @VERIFIED 2026-11-15 已真机验证：since_ts 增量 + server_now（T-10.4，用户「测试通过」）
async function notice_poll(ctx) {
  const { event, openid, col, _ } = ctx;
  if (!/^[a-f0-9]{32}$/i.test(String(event.order_id || ''))) {
    return { ok: false, code: 'oa_bad_order', msg: '缺少有效订单 ID' };
  }
  // 2026-11-15 T-10.4: 增量拉取——since_ts 存在时只取其后新通知；缺省时不加时间条件，行为与旧版完全一致（向后兼容）
  const sinceTs = Number(event.since_ts) || 0;
  const q = { to_openid: openid, order_id: event.order_id, read: false };
  if (sinceTs > 0) q.created_at = _.gt(sinceTs);
  const r = await col('system_notice').where(q)
    .orderBy('created_at', 'desc').limit(20).get().catch(() => ({ data: [] }));
  const list = (r.data || []).map((n) => ({ id: n._id, type: n.type || '', title: n.title || '', body: n.body || '', created_at: n.created_at || 0 }));
  // server_now 供前端校正本地时钟漂移（旧版前端忽略该字段）
  return { ok: true, data: { has_new: list.length > 0, list, server_now: Date.now() } };
}

// @VERIFIED 2026-11-25 已真机验证：select_confirmed_poll 查独立字段 select_alert_acked != true（与消息 read 解耦，缺失字段也命中，REGISTRY #213）
// 2026-11-24: 耍伴被选定强制弹窗触发源——仅查本人未 ack 的 select_confirmed(不联表), 供前端进页面/切前台时查一次
// 2026-11-25 B+: 显隐真值改用独立字段 select_alert_acked(与消息页 read 解耦), 避免消息页标已读吃掉弹窗机会(经验 1529186)
async function select_confirmed_poll(ctx) {
  const { openid, col, _ } = ctx;
  const r = await col('system_notice').where({ to_openid: openid, type: 'select_confirmed', select_alert_acked: _.neq(true) })
    .orderBy('created_at', 'desc').limit(1).get().catch(() => ({ data: [] }));
  const n = (r.data && r.data[0]) || null;
  if (!n) return { ok: true, data: { has: false } };
  const payload = n.action_payload || {};
  return {
    ok: true,
    data: {
      has: true,
      notice: {
        id: n._id,
        title: n.title || '你被选定了',
        body: n.body || '',
        demand_id: payload.demand_id || ''
      }
    }
  };
}

// @VERIFIED 2026-11-25 已真机验证：select_confirmed_ack 写 ack+read（to_openid 鉴权，跨设备不重复弹，REGISTRY #213）
// 2026-11-25 B+: 耍伴点了强制弹窗「确定」→ 写独立 ack 字段(跨设备不再重复弹), 同时标 read 让消息列表消红点
// 与 notice_read 解耦: 消息页标已读只写 read, 不写 ack, 不会吃掉弹窗机会(经验 1529186)
async function select_confirmed_ack(ctx) {
  const { event, openid, col } = ctx;
  const id = event && event.notice_id;
  if (!id) return { ok: false, code: 'oa_no_id', msg: '缺少 notice_id' };
  const now = Date.now();
  const r = await col('system_notice').where({ _id: id, to_openid: openid, type: 'select_confirmed' })
    .update({ data: { select_alert_acked: true, select_alert_acked_at: now, read: true, read_at: now } })
    .catch(() => ({ stats: { updated: 0 } }));
  return { ok: true, data: { updated: (r.stats && r.stats.updated) || 0 } };
}

async function notice_read(ctx) {
  const { event, openid, col } = ctx;
  if (event.notice_id) {
    const r = await col('system_notice').where({ _id: event.notice_id, to_openid: openid, read: false })
      .update({ data: { read: true, read_at: Date.now() } });
    return { ok: true, data: { updated: (r.stats && r.stats.updated) || 0 } };
  }
  await col('system_notice').where({ to_openid: openid, read: false })
    .update({ data: { read: true, read_at: Date.now() } });
  return { ok: true };
}

module.exports = { detail, my_orders, my_counts, notice_list, notice_poll, notice_read, select_confirmed_poll, select_confirmed_ack };
