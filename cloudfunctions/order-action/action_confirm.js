// order-action · 四确认分组（从 index.js 物理抽出，行为逐字不变）
// 共享符号通过 ctx 注入，禁止反向 require('./index')。
// 区域联营 TP-3(路径 B, 2027-01-01): 费用确认项重拆按「订单快照版本」读取(规范源 _shared/region.js, 修改后跑 sync-region.ps1)
const { resolveOrderRegionRate } = require('./region');

/* ===== 契约类型注解（JSDoc 试点，仅文档/IDE 提示，不改运行时逻辑）=====
 * 试点说明：暂不加 // @ts-check（ctx 注入符号多为隐式 any，强制检查会满屏飘红）；
 * 先以注解固化前后端契约，覆盖足够后再评估纳入 tsc --noEmit 可选检查。
 */

/**
 * 统一响应体（order-action 所有 action 共用）
 * @typedef {Object} ActionResult
 * @property {boolean} ok - 是否成功
 * @property {string} [code] - 失败错误码（ok=false 时）
 * @property {string} [msg] - 失败提示文案（ok=false 时，≤14 字）
 * @property {Object} [data] - 成功时的业务数据
 */

/**
 * 单个确认项结构（时间/地点/内容/费用 之一）
 * @typedef {Object} ConfirmItemField
 * @property {*} value - 项值：time=毫秒时间戳(number) / location={name,latitude,longitude} / content=string[] / fee=分数(number)
 * @property {boolean} user_ok - 发单人是否确认
 * @property {boolean} partner_ok - 耍伴是否确认
 */

/**
 * get_confirmation 返回的确认单数据（前端确认页核心渲染契约）
 * @typedef {Object} ConfirmationData
 * @property {string} order_id
 * @property {string} order_no
 * @property {string} status - 订单状态（S0/S1/...）
 * @property {'user'|'partner'} role - 当前调用方角色
 * @property {string} scene - 场景编码
 * @property {number} total_fen - 订单总额（单位：分）
 * @property {number} start_time - 服务开始时间（毫秒时间戳）
 * @property {Object<string, ConfirmItemField>} items - 四项确认明细（time/location/content/fee）
 * @property {number} confirmed_count - 已确认位数（0-8）
 * @property {number} total_count - 总位数（固定 8）
 * @property {boolean} all_confirmed - 是否已 8 位全齐
 * @property {boolean} batch_blocked - 是否禁止一键全确认（需逐项确认）
 */

/**
 * 读取订单四确认单详情（S1 阶段双方查看确认进度）
 * @param {Object} ctx - 由 order-action/index.js 注入的上下文（含 getOrder/roleOf/getConfirmation 等）
 * @returns {Promise<ActionResult & {data?: ConfirmationData}>} 成功时 data 为确认单；失败时 code/msg
 */
async function get_confirmation(ctx) {
  const { order_id, openid, getOrder, roleOf, getConfirmation, CONFIRM_FIELDS, allConfirmed, getConfig, isFrozen } = ctx;
  if (!order_id) return { ok: false, code: 'oa_no_order', msg: '缺少订单 ID' };
  const order = await getOrder(order_id);
  if (!order) return { ok: false, code: 'oa_not_found', msg: '订单不存在' };
  const role = roleOf(order, openid);
  if (!role) return { ok: false, code: 'oa_not_participant', msg: '你不是该订单参与方' };

  const conf = await getConfirmation(order_id);
  if (!conf) return { ok: false, code: 'oa_no_confirm_doc', msg: '确认单不存在' };

  let confirmedCount = 0;
  const fields = {};
  for (const f of CONFIRM_FIELDS) {
    const it = conf.items[f] || {};
    if (it.user_ok) confirmedCount++;
    if (it.partner_ok) confirmedCount++;
    fields[f] = { value: it.value, user_ok: !!it.user_ok, partner_ok: !!it.partner_ok };
  }

  // 2026-11-09: 特别授权场景由服务端统一下发 batch_blocked, 前端以此为单一真值(后台 scene_list.batch_confirm 配置即生效)
  const cfg = await getConfig();
  const sceneList = (cfg && Array.isArray(cfg.scene_list)) ? cfg.scene_list : [];
  const sceneEntry = sceneList.find((s) => s && s.code === order.scene);
  const batchBlocked = order.scene === 'W9' || !!(sceneEntry && sceneEntry.batch_confirm === false);
  // 2026-11-09: S1 剩余窗口下发(与 order-timer/action_timeout.js 同口径: created_at + s1_timeout_min);
  // created_at 缺失返回 0, 前端不倒计时(禁止 now 兜底, 避免据此误判窗口)
  const s1Min = Number(cfg && cfg.s1_timeout_min) > 0 ? Number(cfg.s1_timeout_min) : 15;
  const s1ExpireAt = order.created_at ? order.created_at + s1Min * 60000 : 0;

  const pm = order.pending_modify;
  const pe = order.pending_extend;
  return {
    ok: true,
    data: {
      order_id,
      order_no: order.order_no,
      status: order.status,
      role,
      scene: order.scene || '',
      total_fen: order.total_fen || 0,
      start_time: order.start_time || 0,
      items: fields,
      confirmed_count: confirmedCount,
      total_count: 8,
      all_confirmed: allConfirmed(conf.items),
      batch_blocked: batchBlocked,
      // 2026-11-10(评审修复): 付费后改期/改地点前置校验所需(纯新增字段) —— 前端点击前即可判断冻结与变更次数上限
      frozen: isFrozen(order),
      s2_change_counts: order.s2_change_counts || {},
      // 2026-11-09: S1 截止时间 + 服务端当前时间(前端用差值抵消双端时钟偏差)
      s1_expire_at: s1ExpireAt,
      server_now: Date.now(),
      version: conf.version || 1,
      pending_modify: pm ? {
        by_openid: pm.by_openid,
        by_role: pm.by_role,
        new_start_time: pm.new_start_time,
        reason: (pm.reason || '').slice(0, 60),
        can_respond: pm.by_openid !== openid
      } : null,
      pending_extend: pe ? {
        by_openid: pe.by_openid,
        by_role: pe.by_role,
        add_hours: pe.add_hours,
        add_amount_fen: pe.add_amount_fen,
        reason: (pe.reason || '').slice(0, 60),
        can_respond: pe.by_openid !== openid
      } : null,
      // 2026-11-04: S1 变更协商（时间/地点/内容/费用/其他）在途态，供前端渲染接受/拒绝卡片
      pending_change: order.pending_change ? {
        field: order.pending_change.field,
        old_value: order.pending_change.old_value,
        new_value: order.pending_change.new_value,
        by_openid: order.pending_change.by_openid,
        by_role: order.pending_change.by_role,
        reason: (order.pending_change.reason || '').slice(0, 60),
        expire_at: order.pending_change.expire_at || 0,
        token: order.pending_change.token || '',
        can_respond: order.pending_change.by_openid !== openid
      } : null
    }
  };
}

/**
 * 修改某一确认项的值（会重置该项双方确认位，其余三项确认位保持原状——2026-11-22 口径）
 * @param {Object} ctx - 注入上下文
 * @param {Object} ctx.event - 入参
 * @param {'time'|'location'|'content'|'fee'} ctx.event.item - 确认项（须 ∈ CONFIRM_FIELDS）
 * @param {number|Object|string[]} ctx.event.value - 新值：time=未来毫秒时间戳 / location={name,latitude,longitude} / content=string[] / fee=正整数(分)
 * @returns {Promise<ActionResult & {data?: {item:string, reset:boolean, version:number, confirmed_count:number, total_count:number}}>}
 */
async function update_item(ctx) {
  const { event, order_id, openid, CONFIRM_FIELDS, getOrder, roleOf, getConfig, splitOrderAmount, col, _, getConfirmation, log, casStatus, writeNotice, sendCommSub, FIELD_CN, db } = ctx;
  const { item, value } = event;
  if (!order_id) return { ok: false, code: 'oa_no_order', msg: '缺少订单 ID' };
  if (CONFIRM_FIELDS.indexOf(item) < 0) {
    return { ok: false, code: 'oa_bad_item', msg: '确认项只能是 时间/地点/内容/费用' };
  }
  const order = await getOrder(order_id);
  if (!order) return { ok: false, code: 'oa_not_found', msg: '订单不存在' };
  const role = roleOf(order, openid);
  if (!role) return { ok: false, code: 'oa_not_participant', msg: '你不是该订单参与方' };
  if (order.status !== 'S1') {
    return { ok: false, code: 'oa_not_editable', msg: '订单当前状态不可修改确认项' };
  }
  // 2026-11-04: 有在途变更时禁止直接改值，避免与 change_apply 协商链路互相覆盖
  if (order.pending_change) {
    return { ok: false, code: 'oa_change_pending', msg: '有变更待对方反馈，请先处理后再修改' };
  }

  const config = await getConfig();
  const now = Date.now();

  let updateOrder = null;
  if (item === 'time') {
    const ts = Number(value);
    if (!ts || ts <= now) return { ok: false, code: 'oa_time_future', msg: '服务时间必须是未来时间' };
  } else if (item === 'location') {
    if (!value || !value.name || !value.latitude || !value.longitude) {
      return { ok: false, code: 'oa_location_invalid', msg: '地点信息不完整' };
    }
  } else if (item === 'content') {
    if (!Array.isArray(value)) return { ok: false, code: 'oa_content_invalid', msg: '服务内容格式有误' };
  } else if (item === 'fee') {
    const fee = Number(value);
    if (!Number.isInteger(fee) || fee <= 0) {
      return { ok: false, code: 'oa_fee_invalid', msg: '费用必须是整数(分)' };
    }
    // P3-51(2026-11-17): 同 action_change 口径——fee=订单总额, 校验按 pricing_type 折算(update_item 前端无入口, 同步修防休眠链复发)
    let lo = 0, hi = 0, hasRange = false;
    if (order.pricing_type !== 'fixed' && order.rate_fen) {
      const dur = Number(order.duration_h) || 1;
      lo = (config.rate_min_fen || 3000) * dur;
      hi = (config.rate_max_fen || 10000) * dur;
      hasRange = true;
    } else {
      const fLo = Number(config.fixed_price_min_fen), fHi = Number(config.fixed_price_max_fen);
      if (Number.isFinite(fLo) && fLo > 0) { lo = fLo; hasRange = true; }
      if (Number.isFinite(fHi) && fHi > 0) { hi = fHi; hasRange = true; }
      if (hi <= 0) hi = Infinity;   // 审核修正: 只配 min 不配 max 时 hi=0 会使 fee>hi 恒真全拒(2026-11-17)
    }
    if (hasRange && (fee < lo || fee > hi)) {
      return { ok: false, code: 'oa_fee_out_of_range',
        msg: `费用超出允许区间(${Math.round(lo / 100)}元-${Math.round(hi / 100)}元),请修改后再发起` };
    }
    const clampedFee = fee;
    // TP-3: 费率按订单快照版本读取(区域单); 存量/全局单 → 原全局费率(语义逐字保留); 位于任何落库之前, fail-closed 直接拒绝
    let regionRate;
    try {
      regionRate = await resolveOrderRegionRate({ db, order, globalRateFen: config.platform_fee_rate_fen });
    } catch (e) {
      if (!(e && e.regionError)) throw e;
      return { ok: false, code: e.code, msg: '订单区域结算规则不可用,请稍后再试' };
    }
    const { feeFen } = splitOrderAmount(clampedFee, regionRate.rateFen);

    const youthLimit = config.youth_limit_fen || 20000;
    const [u, p] = await Promise.all([
      col('user_account').where({ openid: order.user_openid }).limit(1).get(),
      col('user_account').where({ openid: order.partner_openid }).limit(1).get()
    ]);
    const isYouth = (doc) => doc && doc.age !== null && doc.age !== undefined && doc.age >= 18 && doc.age <= 22;
    const uYouth = u.data && u.data[0] && isYouth(u.data[0]);
    const pYouth = p.data && p.data[0] && isYouth(p.data[0]);
    if ((uYouth || pYouth) && clampedFee > youthLimit) {
      return { ok: false, code: 'oa_youth_limit', msg: '18-22 岁用户单笔订单上限 200 元' };
    }
    updateOrder = { total_fen: clampedFee, fee_fen: feeFen, partner_income_fen: clampedFee - feeFen };
  }

  const conf = await getConfirmation(order_id);
  if (!conf) return { ok: false, code: 'oa_no_confirm_doc', msg: '确认单不存在' };

  // 2026-12-03 C-P2-3: 只重置被改项的双方确认位, 其余三项保持原状(附录A#4 / 2026-11-22 口径, 与 modify_confirm 一致)
  const newItems = {};
  for (const f of CONFIRM_FIELDS) {
    if (f === item) {
      newItems[f] = { value, user_ok: false, partner_ok: false };
    } else {
      newItems[f] = { value: conf.items[f].value, user_ok: conf.items[f].user_ok, partner_ok: conf.items[f].partner_ok };
    }
  }
  const newConfirmedCount = (() => {
    let c = 0;
    for (const f of CONFIRM_FIELDS) { if (newItems[f].user_ok) c++; if (newItems[f].partner_ok) c++; }
    return c;
  })();

  const v = conf.version || 1;
  let occRes;
  try {
    occRes = await col('order_confirmations').where({ _id: conf._id, version: v }).update({ data: {
      items: newItems,
      version: v + 1,
      updated_at: now
    }});
  } catch (e) {
    log.d(`update_item occ fail: ${e.message}`);
    return { ok: false, code: 'oa_update_fail', msg: '修改失败,请稍后重试' };
  }
  if (!occRes.stats || occRes.stats.updated !== 1) {
    return { ok: false, code: 'oa_conflict', msg: '确认信息刚被对方更新,请刷新后重试' };
  }

  const orderPatch = { updated_at: now };
  if (item === 'fee') Object.assign(orderPatch, updateOrder);
  if (item === 'time') orderPatch.start_time = Number(value);
  if (item === 'location') orderPatch.location = value;
  if (item === 'content') orderPatch.content_options = value;
  const orderWon = await casStatus(order_id, 'S1', orderPatch);
  if (!orderWon) {
    return { ok: false, code: 'oa_conflict', msg: '订单状态已变化,请刷新后重试' };
  }

  log.d(`confirm item updated: order=${order.order_no} item=${item} by=${role}, item reset`);
  // 2026-10-30: await 落库, 防函数 return 后异步写被回收(与 payment-mock 同口径)
  await writeNotice({
    to_openid: role === 'user' ? order.partner_openid : order.user_openid,
    order_id, type: 'modify',
    title: '订单沟通',
    body: `对方修改了「${FIELD_CN[item] || item}」,需重新确认`,
    action_key: 'jump_chat', action_payload: { order_id }
  });
  // 2026-10-17: 用户(发单人)提交修改/沟通 → 耍伴端微信订阅消息(离端即时提醒); 未配模板/未授权/发送失败一律降级, 不阻断
  if (role === 'user') {
    try { await sendCommSub(order, config, item); } catch (e) { log.w(`comm sub fail: ${e && (e.errMsg || e.message)}`); }
  }
  return {
    ok: true,
    data: { item, reset: true, version: v + 1, confirmed_count: newConfirmedCount, total_count: 8 }
  };
}

// 2026-11-22: 8 位全齐即推进 S1→S0（幂等分支兜底：防「变更接受已全齐但状态未推进」的卡单）
// 尽力推进：CAS 落空（订单已流转/被取消）静默返回原状态，不阻断主流程
async function promoteS0IfDone(ctx, order, openid, now) {
  const { order_id, getConfig, casStatus, logStatus, writeNotice, log } = ctx;
  const config = await getConfig();
  const payExpire = now + (config.s0_timeout_min || 30) * 60 * 1000;
  const won = await casStatus(order_id, 'S1', {
    status: 'S0', pay_expire_at: payExpire, updated_at: now
  }, 'confirm_done');
  if (!won) return order.status;
  await logStatus(order_id, 'S1', 'S0', 'four_confirm_done', openid);
  writeNotice({
    to_openid: order.user_openid, order_id, type: 'confirm_done',
    title: '四确认全部完成',
    body: '订单已进入待支付,请在30分钟内完成支付',
    action_key: 'jump_pay', action_payload: { order_id }
  });
  writeNotice({
    to_openid: order.partner_openid, order_id, type: 'confirm_done',
    title: '四确认全部完成',
    body: '订单已进入待支付,等待发单人付款',
    action_key: 'jump_order', action_payload: { order_id }
  });
  log.d(`four confirm done (promote): order=${order.order_no || order_id} → S0`);
  return 'S0';
}

/**
 * 单项确认（当前角色勾选某一项）
 * @param {Object} ctx - 注入上下文
 * @param {Object} ctx.event - 入参
 * @param {'time'|'location'|'content'|'fee'} ctx.event.item - 确认项
 * @returns {Promise<ActionResult>} 成功时 data 含 role/confirmed_count/total_count/all_confirmed/status（结构同 confirm_all）
 */
async function confirm_item(ctx) {
  const { event, order_id, openid, CONFIRM_FIELDS, getOrder, roleOf, getConfirmation, wxCtx, db, log, writeAudit, col, _, allConfirmed, getConfig, casStatus, logStatus, writeNotice, FIELD_CN } = ctx;
  const { item } = event;
  if (!order_id) return { ok: false, code: 'oa_no_order', msg: '缺少订单 ID' };
  if (CONFIRM_FIELDS.indexOf(item) < 0) {
    return { ok: false, code: 'oa_bad_item', msg: '确认项只能是 时间/地点/内容/费用' };
  }
  const order = await getOrder(order_id);
  if (!order) return { ok: false, code: 'oa_not_found', msg: '订单不存在' };
  const role = roleOf(order, openid);
  if (!role) return { ok: false, code: 'oa_not_participant', msg: '你不是该订单参与方' };
  if (order.status !== 'S1') {
    return { ok: false, code: 'oa_not_confirmable', msg: '订单当前状态不可确认' };
  }
  // 2026-11-04: 变更协商未闭环前不得确认，防止带着未审阅的新值把 8 位集满进入 S0
  if (order.pending_change) {
    return { ok: false, code: 'oa_change_pending', msg: '有变更待对方反馈，确认暂停' };
  }

  const conf = await getConfirmation(order_id);
  if (!conf) return { ok: false, code: 'oa_no_confirm_doc', msg: '确认单不存在' };

  const okKey = role + '_ok';
  const clientIp = (wxCtx && wxCtx.CLIENTIP) || '';
  const device = String(event.device || '').slice(0, 200);
  if (conf.items[item][okKey]) {
    // 2026-12-03 C-P2-2: 幂等判断前重读 fresh, 防并发 update_item 重置确认位后 conf 过时→误判已确认→误推进 S0
    const fresh = await getConfirmation(order_id);
    const fItems = fresh && fresh.items;
    if (fItems && fItems[item][okKey] && fresh.version === conf.version) {
      let cnt = 0;
      for (const f of CONFIRM_FIELDS) {
        if (fItems[f].user_ok) cnt++;
        if (fItems[f].partner_ok) cnt++;
      }
      // 2026-11-22: 8 位已全齐却仍停在 S1（如变更接受路径未推进）时补推进，避免反复点确认也无出路
      let idemStatus = order.status;
      if (allConfirmed(fItems)) idemStatus = await promoteS0IfDone(ctx, order, openid, Date.now());
      await writeAudit(db, log, { openid, role, category: 'consent', action: 'order_confirm_item', target_type: 'order', target_id: order_id, detail: { item, role, idempotent: true }, result: 'ok', client_ip: clientIp, device });
      return { ok: true, data: { item, idempotent: true, confirmed_count: cnt, total_count: 8, all_confirmed: allConfirmed(fItems), status: idemStatus } };
    }
    // conf 过时(对方已重置该项或改版本): fall through 到写入分支, 旧 version OCC 命中冲突→oa_conflict 引导刷新
  }

  const now = Date.now();
  // 2026-12-03 C-P2-2: 加 version OCC, 防与 update_item 并发把确认套用到未审阅新值(对齐全链路 update_item/change_*)
  const cv = conf.version || 1;
  let occ;
  try {
    occ = await col('order_confirmations').where({ _id: conf._id, version: cv }).update({ data: {
      ['items.' + item + '.' + okKey]: true,
      version: cv + 1,
      updated_at: now
    }});
  } catch (e) {
    log.d(`confirm_item fail: ${e.message}`);
    return { ok: false, code: 'oa_confirm_fail', msg: '确认失败,请稍后重试' };
  }
  if (!occ.stats || occ.stats.updated !== 1) {
    return { ok: false, code: 'oa_conflict', msg: '确认信息刚被对方更新,请刷新后重试' };
  }

  const fresh = await getConfirmation(order_id);
  const freshItems = (fresh && fresh.items) || conf.items;
  let cnt = 0;
  for (const f of CONFIRM_FIELDS) {
    if (freshItems[f].user_ok) cnt++;
    if (freshItems[f].partner_ok) cnt++;
  }
  const done = allConfirmed(freshItems);

  let newStatus = order.status;
  if (done) {
    const config = await getConfig();
    const payExpire = now + (config.s0_timeout_min || 30) * 60 * 1000;
    const won = await casStatus(order_id, 'S1', {
      status: 'S0', pay_expire_at: payExpire, updated_at: now
    }, 'confirm_done');
    if (won) {
      await logStatus(order_id, 'S1', 'S0', 'four_confirm_done', openid);
      newStatus = 'S0';
      writeNotice({
        to_openid: order.user_openid, order_id, type: 'confirm_done',
        title: '四确认全部完成',
        body: '订单已进入待支付,请在30分钟内完成支付',
        action_key: 'jump_pay', action_payload: { order_id }
      });
      writeNotice({
        to_openid: order.partner_openid, order_id, type: 'confirm_done',
        title: '四确认全部完成',
        body: '订单已进入待支付,等待发单人付款',
        action_key: 'jump_order', action_payload: { order_id }
      });
      log.d(`four confirm done: order=${order.order_no} → S0, pay_expire=${payExpire}`);
    } else {
      const latest = await getOrder(order_id);
      newStatus = latest ? latest.status : 'S1';
      if (newStatus !== 'S0') {
        return { ok: false, code: 'oa_status_conflict', msg: '订单状态已变化,请刷新后重试' };
      }
    }
  }

  await writeAudit(db, log, { openid, role, category: 'consent', action: 'order_confirm_item', target_type: 'order', target_id: order_id, detail: { item, role, confirmed_count: cnt, status: newStatus }, result: 'ok', client_ip: clientIp, device });
  await writeNotice({
    to_openid: role === 'user' ? order.partner_openid : order.user_openid,
    order_id, type: `confirm:${item}`,
    title: '订单沟通',
    body: `对方已确认「${FIELD_CN[item] || item}」`,
    action_key: 'jump_chat', action_payload: { order_id }
  });
  return {
    ok: true,
    data: {
      item, role, confirmed_count: cnt, total_count: 8,
      all_confirmed: done, status: newStatus
    }
  };
}

/**
 * 一键全部确认（当前角色勾选全部四项；特别授权场景 W9/batch_confirm=false 禁止，须逐项）
 * @param {Object} ctx - 注入上下文
 * @param {Object} ctx.event - 入参
 * @param {string} [ctx.event.device] - 设备标识（审计留痕，可选，截断 200 字）
 * @returns {Promise<ActionResult & {data?: {role:string, confirmed_count:number, total_count:number, all_confirmed:boolean, status:string}}>} 8 位全齐则推进 S1→S0
 */
async function confirm_all(ctx) {
  const { event, order_id, openid, CONFIRM_FIELDS, getOrder, roleOf, getConfirmation, wxCtx, db, log, writeAudit, col, _, allConfirmed, getConfig, casStatus, logStatus, writeNotice } = ctx;
  if (!order_id) return { ok: false, code: 'oa_no_order', msg: '缺少订单 ID' };
  const order = await getOrder(order_id);
  if (!order) return { ok: false, code: 'oa_not_found', msg: '订单不存在' };
  const role = roleOf(order, openid);
  if (!role) return { ok: false, code: 'oa_not_participant', msg: '你不是该订单参与方' };
  if (order.status !== 'S1') {
    return { ok: false, code: 'oa_not_confirmable', msg: '订单当前状态不可确认' };
  }
  // 2026-11-04: 变更协商未闭环前不得一键全确认，防未审阅新值把 8 位集满
  if (order.pending_change) {
    return { ok: false, code: 'oa_change_pending', msg: '有变更待对方反馈，确认暂停' };
  }
  // 2026-11-09: 特别授权场景(W9 等, scene_list.batch_confirm=false 或 W9 兜底)禁一键全部确认, 必须逐项确认
  const cfg = await getConfig();
  const sceneList = (cfg && Array.isArray(cfg.scene_list)) ? cfg.scene_list : [];
  const sceneEntry = sceneList.find((s) => s && s.code === order.scene);
  if (order.scene === 'W9' || (sceneEntry && sceneEntry.batch_confirm === false)) {
    return { ok: false, code: 'oa_batch_confirm_blocked', msg: '该订单需逐项确认,不支持一键全部确认' };
  }
  const conf = await getConfirmation(order_id);
  if (!conf) return { ok: false, code: 'oa_no_confirm_doc', msg: '确认单不存在' };

  const okKey = role + '_ok';
  const clientIp = (wxCtx && wxCtx.CLIENTIP) || '';
  const device = String(event.device || '').slice(0, 200);

  const now = Date.now();
  // 2026-12-03 C-P2-2: 加 version OCC, 防与 update_item 并发把一键确认套用到未审阅新值
  const cv = conf.version || 1;
  const bitPatch = { version: cv + 1, updated_at: now };
  for (const f of CONFIRM_FIELDS) { bitPatch['items.' + f + '.' + okKey] = true; }
  let occ;
  try {
    occ = await col('order_confirmations').where({ _id: conf._id, version: cv }).update({ data: bitPatch });
  } catch (e) {
    log.d(`confirm_all fail: ${e.message}`);
    return { ok: false, code: 'oa_confirm_fail', msg: '确认失败' };
  }
  if (!occ.stats || occ.stats.updated !== 1) {
    return { ok: false, code: 'oa_conflict', msg: '确认信息刚被对方更新,请刷新后重试' };
  }

  const fresh = await getConfirmation(order_id);
  const freshItems = (fresh && fresh.items) || conf.items;
  let cnt = 0;
  for (const f of CONFIRM_FIELDS) {
    if (freshItems[f].user_ok) cnt++;
    if (freshItems[f].partner_ok) cnt++;
  }
  const done = allConfirmed(freshItems);
  let newStatus = order.status;
  if (done) {
    const config = await getConfig();
    const payExpire = now + (config.s0_timeout_min || 30) * 60 * 1000;
    const won = await casStatus(order_id, 'S1', { status: 'S0', pay_expire_at: payExpire, updated_at: now }, 'confirm_done');
    if (won) {
      await logStatus(order_id, 'S1', 'S0', 'four_confirm_done', openid);
      newStatus = 'S0';
      writeNotice({
        to_openid: order.user_openid, order_id, type: 'confirm_done',
        title: '四确认全部完成',
        body: '订单已进入待支付,请在30分钟内完成支付',
        action_key: 'jump_pay', action_payload: { order_id }
      });
      writeNotice({
        to_openid: order.partner_openid, order_id, type: 'confirm_done',
        title: '四确认全部完成',
        body: '订单已进入待支付,等待发单人付款',
        action_key: 'jump_order', action_payload: { order_id }
      });
    } else {
      const latest = await getOrder(order_id);
      newStatus = latest ? latest.status : 'S1';
      if (newStatus !== 'S0') {
        return { ok: false, code: 'oa_status_conflict', msg: '订单状态已变化,请刷新后重试' };
      }
    }
  }
  await writeAudit(db, log, { openid, role, category: 'consent', action: 'order_confirm_all', target_type: 'order', target_id: order_id, detail: { role, confirmed_count: cnt, status: newStatus }, result: 'ok', client_ip: clientIp, device });
  await writeNotice({
    to_openid: role === 'user' ? order.partner_openid : order.user_openid,
    order_id, type: 'confirm_all',
    title: '订单沟通',
    body: '对方已一键确认全部四项',
    action_key: 'jump_chat', action_payload: { order_id }
  });
  return { ok: true, data: { role, confirmed_count: cnt, total_count: 8, all_confirmed: done, status: newStatus } };
}

// 2026-10-26 用量治理: 聊天页轮询聚合 —— 四确认 + 订单通知合并为 1 次调用
// 客户端每 4 轮(60s)调用一次; 消息由 im-conv.messages(after_ts) 单独增量拉取
/**
 * 聊天页轮询聚合（四确认 + 订单通知合并一次调用；客户端每 4 轮约 60s 调一次）
 * @param {Object} ctx - 注入上下文
 * @param {Object} ctx.event - 入参
 * @param {boolean} [ctx.event.with_confirm] - 是否返回确认单（true 时 data.confirmation = get_confirmation 的 data）
 * @param {boolean} [ctx.event.with_notice] - 是否返回未读通知（true 时 data.notices = {has_new, list}）
 * @returns {Promise<ActionResult & {data?: {confirmation?: ConfirmationData, notices?: {has_new:boolean, list:Array}}}>}
 */
async function chat_poll(ctx) {
  const { event, openid, order_id, col } = ctx;
  if (!order_id) return { ok: false, code: 'oa_no_order', msg: '缺少订单 ID' };
  const out = {};
  if (event.with_confirm === true) {
    const c = await get_confirmation(ctx);
    if (c.ok) out.confirmation = c.data;
  }
  if (event.with_notice === true) {
    const r = await col('system_notice')
      .where({ to_openid: openid, order_id, read: false })
      .orderBy('created_at', 'desc').limit(20).get().catch(() => ({ data: [] }));
    const list = (r.data || []).map((n) => ({
      id: n._id, type: n.type || '', title: n.title || '', body: n.body || '', created_at: n.created_at || 0
    }));
    out.notices = { has_new: list.length > 0, list };
  }
  return { ok: true, data: out };
}

module.exports = { get_confirmation, update_item, confirm_item, confirm_all, chat_poll };
