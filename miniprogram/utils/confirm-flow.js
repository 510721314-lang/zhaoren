'use strict';
// utils/confirm-flow.js —— chat 页四确认域（前端巨页分拆阶段A，归属表 v1.1 段1-6 + v2.0 分区二动作链）
// 逐字搬迁自 pages-v2/chat/chat.js applyConfirmation L246-321（零行为变更）；
// 依赖经 page 首参 ctx 注入（先例 utils/order-poll.js）；禁止 require 页面（循环引用）
// 契约：buildConfirmationView(page, d) → { patch, nextStatus, wasUnlocked, unlocked }
//   - patch：17 键集合（快照守护见 scripts/pages-chat.test.js C17），fallback 合并在此侧完成（约束①）
// @VERIFIED 2026-12-13 已真机验证：加时在途横幅一口价口径（B 端聊天页「加时 1 小时 · 一口价不加价」；v1.6.64）
//   - 实例态同步写回：page.__s1Deadline（轮询 tick 与 confirmItem 窗口校验直读 page 实例，约束/代理A#1）；
//     __confLoaded 纯死写已于 P3-40 偿还删除（2026-11-13，全仓零读取，与 firstLoad 弃置同口径）
//   - 死代码随迁口径（阶段A 双代理审核收口 2026-11-12）：firstLoad 死变量经审核确认全文件零读取点，
//     按「登记弃置」处理不再随迁（补回徒增死代码）；「💳 订单支付」不可达分支随 chat-notice.js 原样随迁（方案 §三-阶段A⑤）

const { callCloud } = require('./cloud.js');
const { TM_TEMPLATES, TM_FIELD } = require('../config/enums.js');
const CONFIG = require('../config/index.js');

// 段1(原 L246-252) 进度位与计数 —— 真纯计算
function buildConfirmationView(page, d) {
  const items = d.items || {};
  const both = (f) => !!(items[f] && items[f].user_ok && items[f].partner_ok);
  const progress = {
    time: both('time'), location: both('location'),
    content: both('content'), fee: both('fee')
  };
  const count = [progress.time, progress.location, progress.content, progress.fee].filter(Boolean).length;
  // 段2(原 L254-270) 四项常驻清单 —— 双方均可见「时间/地点/内容/费用」当前值与各自确认状态
  const CONF_META = [
    { f: 'time', cn: '时间', icon: '🕐' },
    { f: 'location', cn: '地点', icon: '📍' },
    { f: 'content', cn: '内容', icon: '📋' },
    { f: 'fee', cn: '费用', icon: '💰' }
  ];
  const isPartner = page.data.role === 'partner';
  const confirmList = CONF_META.map((m) => {
    const it = items[m.f] || {};
    const myOk = isPartner ? !!it.partner_ok : !!it.user_ok;
    const peerOk = isPartner ? !!it.user_ok : !!it.partner_ok;
    return {
      field: m.f, cn: m.cn, icon: m.icon,
      value: page.__changeValueText(m.f, it.value),
      myOk, peerOk, done: myOk && peerOk
    };
  });
  // 段3(原 L271-284) 解锁位与 S1 剩余窗口
  const wasUnlocked = page.data.unlocked;
  const unlocked = !!d.all_confirmed;
  // status 强制用后端返回值, 不做 || 兜底(后端不会返回空 status)
  const nextStatus = d.status && d.status !== page.data.orderStatus ? d.status : page.data.orderStatus;
  // 2026-11-09: S1 剩余窗口 —— 用服务端 s1_expire_at-server_now 差值折算本地截止时间, 抵消双端时钟偏差;
  // created_at 缺失(=0)不倒计时, 禁止 now 兜底
  if (d.s1_expire_at > 0 && d.server_now > 0) {
    page.__s1Deadline = Date.now() + (d.s1_expire_at - d.server_now);
  } else if (nextStatus !== 'S1') {
    page.__s1Deadline = 0;
  }
  const s1Left = (nextStatus === 'S1' && page.__s1Deadline) ? Math.max(0, Math.floor((page.__s1Deadline - Date.now()) / 1000)) : 0;
  // 段4(原 L286-303) 加时/改期在途请求 → 醒目横幅(对方发起且未处理; 常驻至确认/拒绝/超时; 先给订单概要)
  const pm = d.pending_modify;
  const pe = d.pending_extend;
  let pendingBanner = null;
  if (pe && pe.can_respond) {
    pendingBanner = {
      type: 'extend', summary: page.__orderSummary(d),
      title: '⏰ 对方申请加时',
      // 2026-12-13 一口价加时通知改造: 服务端一口价 add_amount_fen 恒 0, 据此区分「一口价不加价」与「暂不计费」
      body: (Number(pe.add_amount_fen) === 0
        ? `加时 ${pe.add_hours} 小时 · 一口价不加价 · 点击去处理 ›`
        : `加时 ${pe.add_hours} 小时（暂不计费）· 点击去处理 ›`),
      canRespond: true
    };
  } else if (pm && pm.can_respond && nextStatus === 'S2_5') {
    pendingBanner = {
      type: 'modify', summary: page.__orderSummary(d),
      title: '📅 对方申请改期',
      body: `改至 ${page.fmtDateTime(pm.new_start_time)} · 点击去处理 ›`,
      canRespond: true
    };
  }
  // 段5(原 L305-318) S1 变更协商在途态(对方接受才生效); 前端只展示必要字段
  const CHANGE_CN = { time: '时间', location: '地点', content: '内容', fee: '费用', other: '其他' };
  const pc = d.pending_change || null;
  const pendingChange = pc ? {
    field: pc.field,
    field_cn: CHANGE_CN[pc.field] || pc.field,
    old_text: page.__changeValueText(pc.field, pc.old_value),
    new_text: page.__changeValueText(pc.field, pc.new_value),
    by_role: pc.by_role || '',
    by_text: pc.by_role === 'user' ? '发单人' : '耍伴',
    reason: pc.reason || '',
    expire_text: pc.expire_at ? `${page.fmtDateTime(pc.expire_at)} 前反馈` : '请在 15 分钟内反馈',
    can_respond: !!pc.can_respond,
    token: pc.token || ''
  } : null;
  // 段6(原 L319-321) 付费后改期/改地点前置校验数据 —— get_confirmation 新增下发; 不读则新校验恒为假
  const s2c = d.s2_change_counts || {};
  const s2Counts = { total: Number(s2c._total) || 0, location: Number(s2c.location) || 0, content: Number(s2c.content) || 0 };
  // 段7 的 patch 装配（原 L322-341 setData 键集合，17 键快照守护；4 个「读旧值条件保留」键按 page.data 求值）
  const patch = {
    items,
    progress,
    confirmedCount: count,
    confirmList,
    unlocked,
    freeChat: unlocked || page.data.freeChat,
    orderStatus: nextStatus,
    startTime: Number(d.start_time) || page.data.startTime || 0,
    pendingBanner,
    pendingChange,
    frozen: !!d.frozen,
    s2Counts,
    s1Left,
    s1Text: s1Left > 0 ? page.__s1Text(s1Left) : '',
    // 2026-11-09: 轮询发现终态时同步停会话标记(im-conv.open 仅进页快照, 轮询期订单取消不会重推)
    chatBlocked: (nextStatus === 'S6' || nextStatus === 'S10') ? true : page.data.chatBlocked,
    // 2026-11-09: 特别授权判定以服务端下发 batch_blocked 为单一真值(本地 scene 判定仅兜底)
    batchBlocked: !!d.batch_blocked || page.data.batchBlocked,
    orderSummary: page.__orderSummary(d)
  };
  return { patch, nextStatus, wasUnlocked, unlocked };
}

// ── 分区二：四确认动作链（批次2a：B1-B3 + B5，逐字搬迁自 chat.js 424-491 / 550-595）──
// 零行为变更：方法内 this 引用已全部改为 page（含嵌套箭头回调，'use strict' 下裸 this 为 undefined）；
// 2a 期经 page.startEdit 调用；2b 起 startEdit 已外移，改模块内自调（禁止二次转发）；本区不触碰 @VERIFIED onShow/startPolling。
// TM_FIELD 已于 P3-37（2026-11-13）收敛为 config/enums.js 单源，本文件随顶部 require 解构引用（原 D-1 局部复制负债已偿还）。

function onTmOption(page, e) {
  const { tm_id, option } = e.detail;
  const field = TM_FIELD[tm_id];
  if (!field) {
    // TM5 等无确认字段的模板
    wx.showToast({ title: '该模板无需确认', icon: 'none' });
    return;
  }
  if (page.data.chatBlocked) {
    wx.showToast({ title: '订单已取消/关闭,无法操作', icon: 'none' });
    return;
  }
  const positive = TM_TEMPLATES[tm_id] && TM_TEMPLATES[tm_id].options && TM_TEMPLATES[tm_id].options[0] === option;
  if (positive) confirmItem(page, field);
  else startEdit(page, field);
}

function confirmItem(page, field) {
  // 2026-11-05: S2 已支付后确认位不再可改(异常数据兜底), 提前拦截避免"确认失败"弹窗
  if (page.data.orderStatus === 'S2') {
    wx.showToast({ title: '已支付,无需再确认', icon: 'none' });
    return;
  }
  // 2026-11-09: S1 窗口已尽前置拦截, 避免白提交后才收到冲突错误
  if (page.data.orderStatus === 'S1' && page.__s1Deadline && Date.now() >= page.__s1Deadline) {
    page._handleOaConflict({ code: 'oa_not_confirmable', msg: '确认窗口已结束' });
    return;
  }
  page.__requestCommSub();   // 2026-10-17: 点按手势内请求「对方发起沟通」订阅授权(耍伴端, 未配模板/已请求过则跳过)
  wx.showLoading({ title: '提交中', mask: true });
  callCloud('order-action', {
    action: 'confirm_item', order_id: page.data.orderId, item: field
  }).then((r) => {
    wx.hideLoading();
    if (!r.ok) {
      page._handleOaConflict(r);   // 2026-11-09: 状态冲突给出路, 不再死路弹窗
      return;
    }
    return page.refreshConfirmation();
  }).catch(() => {
    wx.hideLoading();
    wx.showToast({ title: '网络异常,请重试', icon: 'none' });
  });
}

// 2026-11-09: 四项常驻清单行内确认(不依赖模板卡); 四栅: S1/未确认/无变更在途/会话未停
function onConfirmRow(page, e) {
  const field = (e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.field) || '';
  const it = (page.data.confirmList || []).find((x) => x.field === field);
  if (!field || !it) return;
  if (page.data.orderStatus !== 'S1') {
    wx.showToast({ title: '当前状态不可确认', icon: 'none' });
    return;
  }
  if (page.data.chatBlocked) {
    wx.showToast({ title: '订单已取消/关闭', icon: 'none' });
    return;
  }
  if (page.data.pendingChange) {
    wx.showToast({ title: '有变更待对方反馈', icon: 'none' });
    return;
  }
  if (it.myOk) {
    wx.showToast({ title: '该项已确认', icon: 'none' });
    return;
  }
  confirmItem(page, field);
}

// ───────── ⑥ 一键全部确认(需求发布者; 批量置本方四项确认位) ─────────
// 后端 confirm_all 原子置本方 4 位 + version+1; 不定向消息, 不破坏"完成前仅模板消息"红线
function onConfirmAll(page) {
  if (page.data.chatBlocked) {
    wx.showToast({ title: '订单已取消/关闭,无法确认', icon: 'none' });
    return;
  }
  // 2026-11-09: 特别授权场景必须逐项确认, 不允许一键全部确认
  if (page.data.batchBlocked) {
    wx.showToast({ title: '该订单需逐项确认', icon: 'none' });
    return;
  }
  // 2026-11-05: S2 已支付后不再允许四确认操作（正常数据不会出现, 异常数据兜底）
  if (page.data.orderStatus === 'S2') {
    wx.showToast({ title: '已支付,无需再确认', icon: 'none' });
    return;
  }
  // P3-70(2026-12-13): 订阅授权必须留在本次点击的同步栈内——原放在 showModal success 回调里,
  // 微信判定非用户手势而静默拒绝(fail 回调为空, 表现为点了没反应)
  page.__requestCommSub();
  wx.showModal({
    title: '全部确认',
    content: '将一次性确认 时间/地点/内容/费用 四项。对方已确认的项将即时完成,全部完成即进入待支付。确认后如需修改将全部重置。',
    confirmText: '全部确认', // 上限 4 字符
    cancelText: '再想想',
    confirmColor: '#07C160',
    fail: () => wx.showToast({ title: '弹窗调用失败', icon: 'none' }),
    success: (res) => {
      if (!res.confirm) return;
      wx.showLoading({ title: '提交中', mask: true });
      callCloud('order-action', {
        action: 'confirm_all', order_id: page.data.orderId
      }).then((r) => {
        wx.hideLoading();
        if (!r.ok) {
          page._handleOaConflict(r);   // 2026-11-09: 状态冲突给出路, 不再死路弹窗
          return;
        }
        wx.showToast({ title: '已全部确认', icon: 'success' });
        // 一键确认只置数据层确认位, 不生成消息卡 → 补齐消息流缺失的确认卡, 让双方都看到全部4项
        page.__sendMissingConfirmCards().then(() => page.refreshConfirmation());
      }).catch(() => {
        wx.hideLoading();
        wx.showToast({ title: '网络异常,请重试', icon: 'none' });
      });
    }
  });
}


// ── 分区二（续）：编辑/提交/响应链（批次2b：B7-B17，逐字搬迁自 chat.js 499-820）──
// 零行为变更：方法内 this 引用已全部改为 page；startEdit/applyChange 模块内自调；依赖 page.refreshConfirmation /
// page.__s2SameValue（D-4 留页）/ page._handleApplyFail（B4 留页）；CONFIG 由模块自行 require。

// ───────── 调整确认项(2026-11-04: 改为发起变更 change_apply, 对方接受后才改值并重置8位) ─────────
// 2026-11-05: S2 已支付待履约另开「地点/内容」协商通道(费用/时间一律禁止, 时间走订单详情「申请改期」)
function startEdit(page, field) {
  const st = page.data.orderStatus;
  if (st !== 'S1' && st !== 'S2') {
    wx.showToast({ title: '订单当前状态不可修改', icon: 'none' });
    return;
  }
  if (st === 'S2' && field !== 'location' && field !== 'content') {
    wx.showToast({ title: field === 'time' ? '请到详情页申请改期' : '该阶段不可修改此项', icon: 'none' });
    return;
  }
  // 2026-11-05: S2 距履约不足后台下限(bMinHours)时，点「修改」立即提示，避免选完/填完提交才报错
  if (st === 'S2') {
    // 2026-11-10(评审修复+用户需求): 付费后改期/改地点前置判定 —— 不符合条件点按钮即给明确提示, 不进入编辑态
    // 顺序与服务端同口径(开关→冻结→时间窗→次数), 文案对齐服务端 msg
    if (!CONFIG.S2_CHANGE || CONFIG.S2_CHANGE.enabled === false) {
      wx.showModal({ title: '暂不可变更', content: '该阶段变更功能未开启', showCancel: false, confirmText: '知道了' });
      return;
    }
    if (page.data.frozen) {
      wx.showModal({ title: '暂不可变更', content: '订单争议处理中，暂不可变更', showCancel: false, confirmText: '知道了' });
      return;
    }
    const bMinH = (CONFIG.S2_CHANGE && CONFIG.S2_CHANGE.bMinHours) || 1;
    const startTs = Number(page.data.startTime) || 0;
    // 2026-11-08 评审修复: 履约时间缺失时原实现直接放行(fail-open), 用户白走选点/提交才被后端拒
    if (!startTs) {
      if (page.__s2RefreshTried) {
        wx.showModal({
          title: '订单信息未加载',
          content: '请下拉刷新后重试',
          showCancel: false,
          confirmText: '知道了'
        });
        return;
      }
      // 先重取一次确认单; 取到时间则回到本方法继续原流程, 仍取不到则提示(只重试一次)
      page.__s2RefreshTried = true;
      wx.showLoading({ title: '加载中', mask: true });
      page.refreshConfirmation().then(() => {
        wx.hideLoading();
        startEdit(page, field);
        page.__s2RefreshTried = false;
      });
      return;
    }
    if (startTs - Date.now() < bMinH * 3600000) {
      wx.showModal({
        title: '暂不可修改',
        content: startTs <= Date.now()
          ? '已过约定履约时间，请按原信息履约或申请取消订单'
          : `距履约不足 ${bMinH} 小时，请按原信息履约或申请取消订单`,
        showCancel: false,
        confirmText: '知道了'
      });
      return;
    }
    // 次数上限(服务端同口径: 发起即计入, 被拒/超时同样消耗; 用量以云端下发为准, 禁止本地自增)
    const s2cfg = CONFIG.S2_CHANGE || {};
    const used = page.data.s2Counts || { total: 0, location: 0, content: 0 };
    const fieldCn = field === 'location' ? '地点' : '内容';
    if (used.total >= (s2cfg.totalMax || 2)) {
      wx.showModal({ title: '暂不可变更', content: `本单变更次数已达上限（${s2cfg.totalMax || 2} 次）`, showCancel: false, confirmText: '知道了' });
      return;
    }
    if (used[field] >= (s2cfg.perFieldMax || 1)) {
      wx.showModal({ title: '暂不可变更', content: `「${fieldCn}」变更次数已达上限（${s2cfg.perFieldMax || 1} 次）`, showCancel: false, confirmText: '知道了' });
      return;
    }
  }
  // 有在途变更时后端会拒绝(oa_change_pending), 前端提前拦截避免白提交
  if (page.data.pendingChange) {
    wx.showToast({ title: '有变更待对方反馈,暂不可改', icon: 'none' });
    return;
  }
  if (field === 'location') {
    wx.chooseLocation({
      success: (res) => {
        const value = {
          name: res.name || res.address || '服务地点',
          address: res.address || '',
          latitude: res.latitude,
          longitude: res.longitude,
          city: ''
        };
        applyChange(page, 'location', value);
      },
      // 2026-11-08 评审修复: 原实现无 fail, 定位被拒/地图失败时完全静默; 取消仍保持静默不扰民
      fail: (err) => {
        const msg = (err && err.errMsg) || '';
        if (/cancel/i.test(msg)) return;
        wx.showModal({
          title: '无法选择地点',
          content: '未获得定位权限或地图打开失败, 请在设置中开启定位后重试',
          showCancel: false,
          confirmText: '知道了'
        });
      }
    });
    return;
  }
  if (field === 'time') {
    const d = new Date(Date.now() + 24 * 3600 * 1000);
    page.setData({
      editSheet: 'time',
      editDate: `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`,
      editTimeHm: '10:00'
    });
    return;
  }
  if (field === 'content') {
    const cur = (page.data.items && page.data.items.content && Array.isArray(page.data.items.content.value))
      ? page.data.items.content.value : [];
    const opts = cur.map((name) => ({ name, checked: true }));
    page.setData({ editSheet: 'content', editContentOpts: opts });
    return;
  }
  if (field === 'fee') {
    const cur = (page.data.items && page.data.items.fee && page.data.items.fee.value) || 0;
    page.setData({ editSheet: 'fee', editFeeYuan: cur ? (cur / 100).toFixed(2) : '' });  // 2026-11-15 M5: 回填补零两位小数（S1 生效；S2 禁改 fee 属设计内守卫 L246-255，模拟器负路径已验证）
  }
}

// 2026-11-05: S2 聊天页顶部「改地点/改内容」入口(仅这两项开放)
function onS2ChangeTap(page, e) {
  startEdit(page, e.currentTarget.dataset.field);
}

function closeEditSheet(page) { page.setData({ editSheet: '' }); }

function onEditDate(page, e) { page.setData({ editDate: e.detail.value }); }
function onEditTimeHm(page, e) { page.setData({ editTimeHm: e.detail.value }); }
function onEditFeeInput(page, e) { page.setData({ editFeeYuan: e.detail.value }); }
function onEditContentChange(page, e) {
  const selected = e.detail.value || [];
  page.setData({
    editContentOpts: page.data.editContentOpts.map((o) =>
      Object.assign({}, o, { checked: selected.indexOf(o.name) >= 0 }))
  });
}

function confirmEditTime(page) {
  const { editDate, editTimeHm } = page.data;
  if (!editDate || !editTimeHm) {
    wx.showToast({ title: '请选择日期和时间', icon: 'none' });
    return;
  }
  const [y, mo, d] = editDate.split('-').map(Number);
  const [h, mi] = editTimeHm.split(':').map(Number);
  const ts = new Date(y, mo - 1, d, h, mi, 0).getTime();
  if (!ts || ts <= Date.now()) {
    wx.showToast({ title: '服务时间必须是未来时间', icon: 'none' });
    return;
  }
  applyChange(page, 'time', ts);
}

function confirmEditContent(page) {
  const value = page.data.editContentOpts.filter((o) => o.checked).map((o) => o.name);
  if (!value.length) {
    wx.showToast({ title: '请至少保留一项服务内容', icon: 'none' });
    return;
  }
  applyChange(page, 'content', value);
}

function confirmEditFee(page) {
  // 字符串解析转分，避开浮点运算金额（红线）；限制最多两位小数
  const s = String(page.data.editFeeYuan || '').trim();
  const m = s.match(/^(\d{1,7})(?:\.(\d{1,2}))?$/);
  if (!m) {
    wx.showToast({ title: '金额最多两位小数', icon: 'none' });
    return;
  }
  const cents = m[2] ? (m[2].length === 1 ? m[2] + '0' : m[2]) : '0';
  const fen = Number(m[1]) * 100 + Number(cents);
  if (!Number.isInteger(fen) || fen <= 0) {
    wx.showToast({ title: '请输入有效金额', icon: 'none' });
    return;
  }
  applyChange(page, 'fee', fen);
}

// TM5「特殊需求」输入 → other 变更(后端只记 extra_note, 不重置 8 位)
function onOtherInput(page, e) { page.setData({ otherText: e.detail.value }); }

function confirmEditOther(page) {
  const txt = String(page.data.otherText || '').trim();
  if (!txt) {
    wx.showToast({ title: '请填写特殊需求', icon: 'none' });
    return;
  }
  // 与后端 order_reason_max_len 同源(缺省 200)
  if (txt.length > CONFIG.ORDER.reasonMaxLen) {
    wx.showToast({ title: `最多 ${CONFIG.ORDER.reasonMaxLen} 字`, icon: 'none' });
    return;
  }
  applyChange(page, 'other', txt);
}

// 发起变更(后端 change_apply): 仅记录在途申请, 对方接受后才改值 + 重置 8 位
// 2026-11-05: S2 走 s2_change_apply(仅地点/内容, 原因必填≥10字), 接受后只改该项、不重置确认位
function applyChange(page, field, value) {
  const isS2 = page.data.orderStatus === 'S2';
  // 2026-11-05 修复: 前端原先无条件先弹原因, 未改动也要求填原因; 服务端 oa_s2c_same 在原因校验之前, 本地提前拦截
  if (isS2 && page.__s2SameValue(field, value)) {
    wx.showToast({ title: '内容未变更,无需提交', icon: 'none' });
    return;
  }
  const submit = (reason, reasonType) => {
    const payload = { action: isS2 ? 's2_change_apply' : 'change_apply', order_id: page.data.orderId, field, value };
    if (isS2) { payload.reason = reason; payload.reason_type = reasonType; }
    wx.showLoading({ title: '提交中', mask: true });
    callCloud('order-action', payload).then((r) => {
      wx.hideLoading();
      if (!r.ok) {
        page._handleApplyFail(r);   // 2026-11-09: 分流 —— 窗口将尽给「逐项确认」出路
        return;
      }
      page.setData({ editSheet: '' });
      // 2026-11-10(用户需求): 发起成功弹窗引导进入处理界面(原仅 2 秒 toast 易错过);
      // 弹窗关闭后本页「变更」卡片即处理/查看入口, 同时刷新一次确认态
      wx.showModal({
        title: '变更申请已发出',
        content: '已通知对方处理。等待反馈期间暂停确认与修改，可在本页「变更」卡片查看进度。',
        showCancel: false,
        confirmText: '去查看',
        confirmColor: '#07C160',
        fail: () => wx.showToast({ title: '已提交,等待对方反馈', icon: 'none' })
      });
      return page.refreshConfirmation();
    }).catch(() => {
      wx.hideLoading();
      wx.showToast({ title: '网络异常,请重试', icon: 'none' });
    });
  };
  if (!isS2) { submit(''); return; }
  // S2 变更：先选结构化原因类型（便于审计），再填不少于 10 字的具体说明
  // 2026-11-11 配置化: 后台 reason_labels.changeLocation/changeContent 下发(bootstrap→ORDER.change*ReasonTypes), 此处仅兜底默认(冷启动生效); ActionSheet 上限 6 项, slice 防呆
  const cfgTypes = field === 'location' ? CONFIG.ORDER.changeLocationReasonTypes : CONFIG.ORDER.changeContentReasonTypes;
  const TYPE_OPTS = ((Array.isArray(cfgTypes) && cfgTypes.length) ? cfgTypes : (field === 'location'
    ? [{ k: 'location_change', t: '地点变动' }, { k: 'time_conflict', t: '时间冲突' }, { k: 'other', t: '其他' }]
    : [{ k: 'content_adjust', t: '内容调整' }, { k: 'time_conflict', t: '时间冲突' }, { k: 'other', t: '其他' }])).slice(0, 6);
  wx.showActionSheet({
    itemList: TYPE_OPTS.map((o) => o.t),
    success: (a) => {
      const picked = TYPE_OPTS[a.tapIndex];
      if (!picked) return;
      wx.showModal({
        title: '变更原因',
        editable: true,
        placeholderText: '请具体说明（不少于10字），勿填“有事/测试”',
        confirmText: '提交',
        cancelText: '取消',
        success: (res) => {
          if (!res.confirm) return;
          const reason = String(res.content || '').trim();
          if (reason.replace(/[^\u4e00-\u9fa5a-zA-Z0-9]/g, '').length < (CONFIG.ORDER.reasonMinLen || 10)) {
            wx.showToast({ title: '原因不少于10字', icon: 'none' });
            return;
          }
          submit(reason, picked.k);
        },
        fail: () => wx.showToast({ title: '弹窗调用失败', icon: 'none' })
      });
    },
    fail: (e) => {
      if (e && /cancel/.test(e.errMsg || '')) return;
      wx.showToast({ title: '请选择原因类型', icon: 'none' });
    }
  });
}

// 在途变更: 对方反馈(接受=改值+重置8位; 拒绝=原值不变+确认位保留)
function onRespondChange(page, e) {
  const decision = e.currentTarget.dataset.decision;
  const pc = page.data.pendingChange;
  if (!pc) return;
  if (decision !== 'accept' && decision !== 'reject') return;
  const isAccept = decision === 'accept';
  // 2026-11-05: S2 变更走 s2_change_respond, 接受只改该项(其余确认位不动)
  const isS2 = page.data.orderStatus === 'S2';
  wx.showModal({
    title: isAccept ? '接受变更' : '拒绝变更',
    content: isAccept
      ? (isS2
        ? `「${pc.field_cn}」将改为 ${pc.new_text}。接受后按新信息履约，其余确认项不受影响。`
        : `「${pc.field_cn}」将改为 ${pc.new_text}。接受后该项即视为双方已确认，其余项确认状态不变。`)
      : `「${pc.field_cn}」保持原值 ${pc.old_text}，已完成的确认位不受影响。`,
    confirmText: isAccept ? '接受' : '拒绝',
    cancelText: '取消',
    confirmColor: isAccept ? '#07C160' : '#E64340',
    fail: () => wx.showToast({ title: '弹窗调用失败', icon: 'none' }),
    success: (res) => {
      if (!res.confirm) return;
      wx.showLoading({ title: '提交中', mask: true });
      callCloud('order-action', {
        action: isS2 ? 's2_change_respond' : 'change_respond',
        order_id: page.data.orderId, decision, token: pc.token
      }).then((r) => {
        wx.hideLoading();
        if (!r.ok) {
          wx.showModal({ title: '处理失败', content: r.msg || '请稍后重试', showCancel: false });
          return;
        }
        wx.showToast({
          title: !isAccept
            ? '已拒绝,原值不变'
            : (isS2 ? '已接受,信息已更新'
              : (pc.field === 'other' ? '已接受,已记录其他事项' : '已接受,该项已确认')),
          icon: 'none', duration: 2000
        });
        return page.refreshConfirmation();
      }).catch(() => {
        wx.hideLoading();
        wx.showToast({ title: '网络异常,请重试', icon: 'none' });
      });
    }
  });
}

module.exports = { buildConfirmationView, onTmOption, confirmItem, onConfirmRow, onConfirmAll, startEdit, onS2ChangeTap, closeEditSheet, onEditDate, onEditTimeHm, onEditFeeInput, onEditContentChange, confirmEditTime, confirmEditContent, confirmEditFee, onOtherInput, confirmEditOther, applyChange, onRespondChange };
