// PRD章节: 3.4 IM聊天 / 3.4.1.1 模板消息四确认 / 3.4.2 限制规则 / 3.4.4 消息留存
// P0-2: 全部接云端 —— im-conv(open/messages) + im-send(send_template/send_text)
//       + order-action(get_confirmation/confirm_item/change_apply/change_respond)
// 红线: 四确认完成前仅可发送系统模板消息(后端强制); 确认状态为双方8位模型, 双侧确认才算该项完成
const redline = require('../../utils/redline.js');
const CONFIG = require('../../config/index.js');
const { TM_TEMPLATES, TM_FIELD, normalizeStatus } = require('../../config/enums.js');
const { getScene } = redline;

const { callCloud } = require('../../utils/cloud.js');
const once = require('../../utils/once-anchor.js');
// 前端巨页分拆阶段A（归属表 v1.1）：四确认数据加工域 / 弹窗编排域外移（零行为变更，转发壳保持调用面不变）
const confirmFlow = require('../../utils/confirm-flow.js');
const chatNotice = require('../../utils/chat-notice.js');

Page({
  data: {
    statusBarHeight: 20,
    orderId: '',
    orderNo: '',
    scene: null,
    sceneName: '',
    counterpart: '',
    role: '',
    // 四确认原始 items {time:{value,user_ok,partner_ok},...}
    items: null,
    progress: { time: false, location: false, content: false, fee: false },
    confirmedCount: 0,
    // 2026-11-08: 四项确认常驻清单(双方均可见四项内容与各自确认进度, 不依赖模板卡是否已发)
    confirmList: [],
    unlocked: false,     // 四确认 4/4(双侧)
    freeChat: false,     // 后端允许自由文本
    chatBlocked: false,  // S6/S10
    batchBlocked: false, // 2026-11-09: 特别授权场景(W9 等)禁用一键全部确认
    s1Left: 0,           // 2026-11-09: S1 剩余秒数(轮询 tick 重算, 0=不显示倒计时条)
    s1Text: '',          // 2026-11-09: 倒计时展示文本(X分XX秒)
    orderStatus: '',
    startTime: 0,        // 2026-11-05: 履约开始时间戳(来自 get_confirmation), 供 S2 变更窗口前置拦截
    pendingBanner: null, // 加时/改期在途请求醒目横幅
    pendingChange: null, // 2026-11-04: S1 变更协商在途(时间/地点/内容/费用/其他), 对方接受后才生效
    s2MinH: (CONFIG.S2_CHANGE && CONFIG.S2_CHANGE.bMinHours) || 1, // 2026-11-05: S2 变更下限(文案随后台覆盖)
    s2Enabled: CONFIG.S2_CHANGE ? CONFIG.S2_CHANGE.enabled !== false : true,
    orderSummary: '',    // 订单概要(弹窗/横幅前置)
    messages: [],
    // C5 模板快捷键
    quickKeys: [
      { id: 'TM1', icon: '🕐', name: '时间' },
      { id: 'TM2', icon: '📍', name: '地点' },
      { id: 'TM3', icon: '📋', name: '内容' },
      { id: 'TM4', icon: '💰', name: '费用' },
      { id: 'TM5', icon: '✨', name: '其他' }
    ],
    otherUsedCount: 0,
    // C6 输入
    inputText: '',
    rateCooldown: 0,     // 私信频控倒计时(秒); >0 时发送按钮置灰
    // 编辑弹层: '' | 'time' | 'content' | 'fee' | 'other' (location 走 chooseLocation 无弹层)
    editSheet: '',
    editDate: '',
    editTimeHm: '',
    editFeeYuan: '',
    editContentOpts: [],
    otherText: '',      // TM5「特殊需求」文本(other 变更)
    // 滚动锚点
    scrollToView: '',
    msgFail: false,
    loading: false,
    loadError: false,
    loadErrorMsg: '',
    isRedline: false,
    kefuResponseMin: CONFIG.IM.kefuResponseMin
  },
  onShareAppMessage() {
    return {
      title: '找个人帮忙',
      path: '/pages-v2/index/index'
    };
  },


  // 2026-11-05: S2 变更入口文案与开关随 config_public 覆盖刷新(data() 初值仅为兜底)
  __refreshS2Text() {
    const c = CONFIG.S2_CHANGE || {};
    const patch = {};
    const h = c.bMinHours || 1;
    const enabled = c.enabled !== false;
    if (h !== this.data.s2MinH) patch.s2MinH = h;
    if (enabled !== this.data.s2Enabled) patch.s2Enabled = enabled;
    if (Object.keys(patch).length) this.setData(patch);
  },

  onLoad(options) {
    this.__refreshS2Text();
    try {
      const info = wx.getWindowInfo ? wx.getWindowInfo() : wx.getSystemInfoSync();
      this.setData({ statusBarHeight: info.statusBarHeight || 20, payTimeoutMin: CONFIG.ORDER.payTimeoutMin || 30 }); // 2026-12-06: 待支付时限跟随配置
    } catch (e) {}
    this.__orderId = (options && options.orderId) || '';
    // 2026-11-10(用户反馈): 详情页「申请变更(地点/内容)」带 s2 参数跳转, 数据就绪后直达改地点
    this.__s2Auto = (options && options.s2) || '';
    this.__convId = '';
    this.__pollTimer = null;
    this.fetchData();
  },

  // @VERIFIED 2026-11-10 已真机验证：回前台立即补拉一次提示，不再等首个轮询 tick
  onShow() {
    this.__refreshS2Text();
    this.setData({ isRedline: redline.isInRedline() });
    this.startPolling();
    // 2026-11-10(提示滞后): 回前台立即补拉一次, 不再等首个 15s tick; 首次 onShow 由 onLoad.fetchData 覆盖, 跳过防双拉
    if (this.__resumed) this.pollOrderChat(); else this.__resumed = true;
  },
  // P3-06: onHide 也清频控定时器(原仅 onUnload 清, 隐藏时仍在跑); onUnload 额外清 scroll 定时器
  onHide() { this.stopPolling(); this.clearRateTimer(); },
  onUnload() { this.stopPolling(); this.clearRateTimer(); if (this.__scrollTimer) { clearTimeout(this.__scrollTimer); this.__scrollTimer = null; } },

  // ───────── 数据加载 ─────────
  fetchData() {
    if (!/^[a-f0-9]{32}$/i.test(this.__orderId)) {
      this.setData({ loading: false, loadError: true, loadErrorMsg: '缺少有效订单 ID,请从正确入口进入' });
      return;
    }
    this.setData({ loading: true, loadError: false });
    const orderId = this.__orderId;
    callCloud('im-conv', { action: 'open', order_id: orderId }).then((r) => {
      if (!r.ok) {
        this.setData({ loading: false, loadError: true, loadErrorMsg: r.msg || '会话打开失败' });
        return;
      }
      const d = r.data;
      this.__convId = d.conv_id;
      const scene = getScene(d.scene);
      this.setData({
        orderId: d.order_id,
        orderNo: d.order_no || '',
        scene,
        sceneName: d.scene_name || (scene ? scene.name : ''),
        counterpart: (d.peer && d.peer.nickname) || '',
        role: d.role || '',
        freeChat: !!d.free_chat,
        chatBlocked: !!d.chat_blocked,
        // 2026-11-09: 特别授权场景由 scene_list.batch_confirm 或 W9 兜底判定
        batchBlocked: !!((scene && (scene.code === 'W9' || scene.batchConfirm === false)) || d.scene === 'W9'),
        orderStatus: normalizeStatus(d.status) || '',   // P3-12: 云端点号状态归一为下划线
        loading: false
      }, () => {
        // 系统事件条(本地展示)
        const sysMsg = {
          _id: 'sys_order_created', msg_type: 'system',
          content: `订单已创建(${d.order_no || ''}),请双方完成结构化四确认`,
          created_at: this.nowTime()
        };
        this.setData({ messages: [sysMsg] });
        return Promise.all([
          callCloud('order-action', { action: 'get_confirmation', order_id: orderId }),
          callCloud('im-conv', { action: 'messages', conv_id: d.conv_id })
        ]).then(([conf, msgs]) => {
          if (conf.ok) this.applyConfirmation(conf.data);
          if (msgs.ok) {
            this.renderMessages(msgs.data.messages);
            // 首次全量拉取后落增量游标(取已返回消息的最大 created_at, 避免用响应时间跳过并发新消息)
            this.__bumpMsgTs(msgs.data.messages);
          }
          // P3-75(2026-12-21): 首拉任一失败即置可见失败态, 避免「消息空+四确认0/4」静默假象
          const bad = !conf.ok || !msgs.ok;
          if (bad !== this.data.msgFail) this.setData({ msgFail: bad });
          this.scrollBottom();
          this.__maybeGuideConfirm(conf, msgs);
          this.__loadCommTmpl();
          // P3-73 阶段2(2026-12-22): 首拉完成且 convId 就绪后挂 watch(总闸关闭时为空操作)
          this.__startMsgWatch();
        });
      });
    }).catch(() => {
      this.setData({ loading: false, loadError: true, loadErrorMsg: '网络异常,请检查网络后重试' });
    });
  },

  // 订单概要文本(加时/改期横幅用): #订单号 · 场景 · ¥金额 · 服务时间
  __orderSummary(d) {
    const scene = getScene(d.scene);
    const parts = [];
    if (d.order_no) parts.push(`#${d.order_no}`);
    if (scene && scene.name) parts.push(scene.name);
    // 2026-11-10 修复: 金额保留两位小数(原 toFixed(0) 把 19.90 元显示成 ¥20)
    if (d.total_fen) parts.push(`¥${(d.total_fen / 100).toFixed(2)}`);
    if (d.start_time) parts.push(this.fmtDateTime(d.start_time));
    return parts.join(' · ');
  },

  // 首次进入四确认引导: 订单 S1 且双方都未发起过任何确认模板时, 引导先发起「时间」确认
  // 判断依据: 消息流里无 template 卡(发模板不写 order_confirmations, 以消息流为准)
  __maybeGuideConfirm(conf, msgs) {
    // 2026-10-30(§34): 引导幂等键落 Storage(once:guide:<order_id>:S1), 重进聊天页不再重复弹
    const guideKey = 'guide:' + (this.data.orderId || '') + ':S1';
    if (once.has(guideKey)) return;
    const d = (conf && conf.ok && conf.data) || null;
    const list = (msgs && msgs.ok && msgs.data && msgs.data.messages) || [];
    if (!d || d.status !== 'S1' || d.all_confirmed) return;
    if (list.some((m) => m && m.type === 'template')) return; // 已有确认卡, 不重复引导
    once.mark(guideKey);
    wx.showModal({
      title: '开始四确认',
      content: '订单已创建。请与对方逐项确认「时间／地点／内容／费用」: 点确定一次发齐四张确认卡, 双方逐项确认后进入待支付。',
      confirmText: '去确认',
      cancelText: '稍后',
      confirmColor: '#07C160',
      fail: () => {},
      success: (res) => {
        // 2026-11-08: 一次发齐四项确认卡(原仅发 TM1, 导致窗口内只看到「时间」一项)
        if (res.confirm) this.__sendAllConfirmTemplates();
      }
    });
  },

  // 2026-11-08: 串行发齐四项确认模板卡(时间/地点/内容/费用)。
  // 用 Promise 串行而非定时器, 保证消息流顺序稳定; 单项失败不阻断后续项。
  __sendAllConfirmTemplates() {
    const ids = ['TM1', 'TM2', 'TM3', 'TM4'];
    return ids.reduce((p, id) => p.then(() => this.sendTemplate(id).catch(() => {})), Promise.resolve());
  },

  reload() { this.fetchData(); },

  // 2026-10-17: 耍伴端「对方发起沟通」订阅消息(一次性订阅, 离端即时提醒): 进页静默拉模板 ID, 用户点按确认动作时再请求授权并落库
  // 未配模板/未授权一律静默降级 —— 端内弹窗(见 applyNotices)始终生效, 订阅消息仅作离端补充通道
  // @VERIFIED 2026-11-14 已真机验证：Android 真机送达实证 __paidTmplId 与 admin_config 一致（REGISTRY #171）
  __loadCommTmpl() {
    if (this.data.role !== 'partner' || this.data.orderStatus !== 'S1') return;
    callCloud('admin-action', { action: 'config_public' }).then((r) => {
      const t = (r && r.ok && r.data && r.data.sub_msg && r.data.sub_msg.confirm_comm) || null;
      this.__commTmplId = (t && t.tmpl_id) || '';
      // 方案E(2026-11-14): 同批拉「支付提醒」模板 id, 与沟通授权共用同一手势
      const tp = (r && r.ok && r.data && r.data.sub_msg && r.data.sub_msg.paid) || null;
      this.__paidTmplId = (tp && tp.tmpl_id) || '';
    }).catch(() => {});
  },
  // 请求订阅授权(须在用户点按手势内调用, 否则微信拒绝); 授权结果落库 partner_profile.sub_msgs.confirm_comm(与接单设置页同口径)
  // @VERIFIED 2026-11-14 已真机验证：单手势 2 模板授权→支付送达服务通知+点卡片跳详情（REGISTRY #171）
  __requestCommSub() {
    if (this.__subReqDone || this.data.role !== 'partner' || this.data.orderStatus !== 'S1') return;
    // 方案E(2026-11-14): 单次手势同时请求「沟通/支付」两个模板(微信单次上限 3 个), 未配的项自动剔除
    const ids = [this.__commTmplId || '', this.__paidTmplId || ''].filter(Boolean);
    if (!ids.length) return;                                 // 未配任何模板 → 仅端内弹窗
    this.__subReqDone = true;
    wx.requestSubscribeMessage({
      tmplIds: ids,
      success: (res) => {
        // 方案E: 按 id 分别落库授权结果(id 与模板 key 的对应关系见 __commTmplId/__paidTmplId)
        const pairs = [[this.__commTmplId || '', 'confirm_comm'], [this.__paidTmplId || '', 'paid']];
        pairs.forEach((pair) => {
          const id = pair[0], key = pair[1];
          if (!id || !res || res[id] === undefined) return;
          const accept = res[id] === 'accept';
          callCloud('partner-action', { action: 'sub_authorize', tmpl: key, authorized: accept, count: accept ? 1 : 0 }).catch(() => {});
        });
      },
      fail: () => {}
    });
  },

  // ───────── 四确认状态 ─────────
  applyConfirmation(d) {
    // 前端巨页分拆阶段A（归属表 v1.1，零行为变更）：段1-6 数据加工域→utils/confirm-flow.js（返回 17 键 patch+实例态写回），
    // 段9-15 弹窗编排域→utils/chat-notice.js（保持 setData 回调内时序，约束②）；本函数为编排壳，@VERIFIED 标记随迁 chat-notice.js
    const view = confirmFlow.buildConfirmationView(this, d);
    this.setData(view.patch, () => {
      this.updateMsgStatuses();
      // 2026-11-10(用户反馈): 详情页带 s2 参数进入 → 状态/履约时间/变更次数已就绪, 直接进入改地点(只触发一次)
      if (this.__s2Auto && view.nextStatus === 'S2') {
        const autoField = this.__s2Auto;
        this.__s2Auto = '';
        this.startEdit(autoField);
      }
      chatNotice.runConfirmationPopups(this, d, view.nextStatus, view);
    });
  },

  refreshConfirmation() {
    return callCloud('order-action', { action: 'get_confirmation', order_id: this.data.orderId })
      .then((r) => {
        if (r.ok) this.applyConfirmation(r.data);
        // 如果后端返回的 status 和当前不同但没触发 setData(比如 applyConfirmation 里 nextStatus 没变化),
        // 也强制检查一次 orderStatus 是否需要更新
        const ns = r.ok && r.data ? normalizeStatus(r.data.status) : '';
        if (ns && ns !== this.data.orderStatus) {
          this.setData({ orderStatus: ns });   // P3-12: 归一后再比较, 避免点号/下划线恒不等
        }
      }).catch(() => {});
  },

  // ───────── 消息渲染(增量合并 + 条件滚底) ─────────
  renderMessages(list) {
    const incoming = (list || []).map((m) => this.toUiMsg(m));
    // 增量合并: 保留系统消息 + 按 _id 去重追加
    const sysIdx = this.data.messages.findIndex((x) => x._id === 'sys_order_created');
    const sys = sysIdx >= 0 ? [this.data.messages[sysIdx]] : [];
    const sysIds = new Set(sys.map((s) => s._id));
    const existingIds = new Set(this.data.messages.map((m) => m._id).filter((x) => x !== 'sys_order_created'));
    const merged = sys.concat(this.data.messages.filter((m) => m._id !== 'sys_order_created'), incoming.filter((m) => !existingIds.has(m._id)));
    // 只在有新消息时滚底(用户上翻历史不被拉回)
    const shouldScroll = incoming.some((m) => !existingIds.has(m._id));
    // F12(2026-11-14): 无新消息时跳过全量 messages setData——15s 轮询空转不再重复写; 模板卡状态由 applyConfirmation 链的 updateMsgStatuses 刷新
    if (!shouldScroll) return;
    this.setData({ messages: merged }, () => {
      this.updateMsgStatuses();
      this.scrollBottom();
    });
  },

  toUiMsg(m) {
    const ui = {
      _id: m.msg_id,
      direction: m.is_mine ? 'out' : 'in',
      created_at: this.fmtTime(m.created_at)
    };
    if (m.type === 'template') {
      const field = TM_FIELD[m.template_id];
      const q = this.enrichedQuestion(m.template_id, field);
      return Object.assign(ui, {
        msg_type: 'template', tm_id: m.template_id,
        question: q, picked: '', status: 'pending'
      });
    }
    return Object.assign(ui, {
      msg_type: 'text', content: m.text, is_read: false
    });
  },

  // 把订单真实值注入模板卡问题文案(时间/地点/内容/费用)
  enrichedQuestion(tmId, field) {
    const tm = TM_TEMPLATES[tmId];
    if (!tm) return '';
    const items = this.data.items;
    if (!field || !items || !items[field]) return tm.question;
    const v = items[field].value;
    try {
      if (field === 'time' && v) {
        return `${tm.question}(${this.fmtDateTime(v)})`;
      }
      if (field === 'location' && v && v.name) {
        return `${tm.question}:${v.name}`;
      }
      if (field === 'content' && Array.isArray(v) && v.length) {
        return `${tm.question}:${v.join('、')}`;
      }
      if (field === 'fee' && v) {
        return `${tm.question}:合计 ${(Number(v) / 100).toFixed(2)} 元`;
      }
    } catch (e) {}
    return tm.question;
  },

  // 确认状态变化后,同步历史模板卡的状态/已选
  updateMsgStatuses() {
    const items = this.data.items;
    const role = this.data.role;
    if (!items || !role) return;
    const peerRole = role === 'user' ? 'partner' : 'user';
    let changed = false;
    const messages = this.data.messages.map((m) => {
      if (m.msg_type !== 'template') return m;
      const field = TM_FIELD[m.tm_id];
      if (!field || !items[field]) return m;
      const it = items[field];
      const myOk = !!it[role + '_ok'];
      const peerOk = !!it[peerRole + '_ok'];
      const positive = (TM_TEMPLATES[m.tm_id] && TM_TEMPLATES[m.tm_id].options && TM_TEMPLATES[m.tm_id].options[0]) || '';
      const status = (myOk && peerOk) ? 'confirmed' : (myOk ? 'replied' : 'pending');
      const picked = myOk ? positive : '';
      // F12(2026-11-14): 状态/已选无变化则不触发全量 setData(确认后回写/轮询重入不再重复写)
      if (m.status !== status || m.picked !== picked) changed = true;
      return Object.assign({}, m, { status, picked });
    });
    if (changed) this.setData({ messages });
  },

  // @VERIFIED 2026-12-21 已真机验证：拉取失败出现「消息加载异常」提示条、恢复后自动消失（P3-75）
  refreshMessages() {
    if (!this.__convId) return Promise.resolve();
    return callCloud('im-conv', {
      action: 'messages', conv_id: this.__convId, after_ts: this.__lastMsgTs || 0
    })
      .then((r) => {
        if (r.ok) {
          this.renderMessages(r.data.messages);
          this.__bumpMsgTs(r.data.messages);
        }
        // P3-75(2026-12-21): 轮询失败可见化, 成功自动复位
        const bad = !r.ok;
        if (bad !== this.data.msgFail) this.setData({ msgFail: bad });
      })
      .catch((e) => {
        console.warn('[chat] msg load fail', e && e.message);
        if (!this.data.msgFail) this.setData({ msgFail: true });
      });
  },

  // 增量游标: 取本批消息最大 created_at(服务端 messages 支持 after_ts)
  __bumpMsgTs(list) {
    const max = (list || []).reduce((a, m) => Math.max(a, Number(m && m.created_at) || 0), this.__lastMsgTs || 0);
    if (max > (this.__lastMsgTs || 0)) this.__lastMsgTs = max;
  },

  // 订单侧低频轮询(四确认 + 通知合并 1 次调用), 由 startPolling 每 4 轮触发
  pollOrderChat() {
    if (!this.__orderId) return Promise.resolve();
    return callCloud('order-action', {
      action: 'chat_poll', order_id: this.__orderId, with_confirm: true, with_notice: true
    }).then((r) => {
      if (!r || !r.ok) return;
      const d = r.data || {};
      if (d.confirmation) this.applyConfirmation(d.confirmation);
      if (d.notices) this.applyNotices(d.notices);
    }).catch(() => {});
  },

  // ───────── 轮询(5s, 2026-12-20 折中案·60万/月预算, 用户批准) ─────────
  // 用量账: 消息 1 次/5s(720/时, 准实时体感) + 四确认&通知(敏感态 S0/S1/S2/S2_5 为 1 次/10s = 360/时, 其余 1 次/120s = 30/时)
  //   即 1,080 次/时(敏感状态) 或 750 次/时(其余状态); 历史链 8s→15s(10-26)→30s(12-20 第三批)→15s(12-20 恢复)→5s(12-20 折中案, 核心交互准实时)
  //   代价: 敏感态水位 ≈45.5 万/月(76%); 30 日活口径需 P3-73 watch 实时化兜底(触发线: 日活≥25 或用量 45 万, 已达线边缘)
  startPolling() {
    this.stopPolling();
    if (!this.__orderId) return;
    // P3-73 阶段2(2026-12-22): onShow 经此处重建 watch(先 stopPolling 已关闭旧 watcher); 总闸关闭时为空操作
    this.__startMsgWatch();
    this.__pollTick = 0;
    // 2026-12-20 轮询档位后台化: tick 与通知取模均读 CONFIG.POLL(后台 poll_* 可配, 重启小程序生效); 缺键回退当前线上档
    const tickSec = CONFIG.POLL.chat || 5;
    const modFast = Math.max(1, Math.round((CONFIG.POLL.chatNoticeFast || 10) / tickSec));
    const modSlow = Math.max(1, Math.round((CONFIG.POLL.chatNoticeSlow || 120) / tickSec));
    this.__pollTimer = setInterval(() => {
      if (this.data.loading || this.data.loadError) return;
      this.__pollTick += 1;
      // 2026-11-09: S1 倒计时随 tick 重算(复用 5s 轮询, 不新增定时器); 5s 粒度下倒计时刷新更顺滑
      if (this.data.orderStatus === 'S1' && this.__s1Deadline) {
        const left = Math.max(0, Math.floor((this.__s1Deadline - Date.now()) / 1000));
        if (left !== this.data.s1Left) this.setData({ s1Left: left, s1Text: this.__s1Text(left) });
      }
      // P3-73 阶段2(2026-12-22): watch 生效期间消息由 watch 推送, 轮询降为兜底档(默认 60s, 兼清未读);
      // watch 异常时 __watchActive=false 自动回退每 tick 5s 轮询链(轮询代码完整保留, 零体验悬崖)
      if (this.__watchActive) {
        const fbMod = Math.max(1, Math.round((CONFIG.WATCH.fallbackPollSec || 60) / tickSec));
        if (this.__pollTick % fbMod === 1) this.refreshMessages();
      } else {
        this.refreshMessages();
      }
      // 四确认/通知降频(首轮即拉): 通知有本地去重与横幅兜底
      // 2026-11-11(配额治理 R1): S0/S1/S2/S2_5 保持 60s(四确认与改期窗口对延迟敏感), 其余状态放宽到 120s
      // 2026-12-20 折中案: tick 5s, 取模联动 12/24(60s/120s 频率语义不变)
      // 2026-12-20 敏感态加密(用户批准·AB均采用): S0/S1/S2/S2_5 60s→10s(取模 12→2)——S1 四确认 8 步协商 15 分钟硬窗口、
      //   S1 变更协商 10 分钟窗口、S2_5 改期 10 分钟窗口的可见延迟从均值 30s 降到 5s; 非敏感态保持 120s
      // @VERIFIED 2026-11-11 已真机验证：S1 四确认 60s 内刷新、S3 加时全链路（S2.6 履约申请→加时申请→对方待确认弹窗）、消息 15s 不受影响
      // 2026-12-23(L0-3 评审修复): 敏感态白名单补 S2_6(开始履约确认窗)/S3_6(完毕确认窗)；比较前 normalizeStatus 防点号回写不命中
      const fastStatus = ['S0', 'S1', 'S2', 'S2_5', 'S2_6', 'S3_6'].indexOf(normalizeStatus(this.data.orderStatus)) >= 0;
      if (this.__pollTick % (fastStatus ? modFast : modSlow) === 1) this.pollOrderChat();
    }, tickSec * 1000);
  },
  stopPolling() {
    if (this.__pollTimer) { clearInterval(this.__pollTimer); this.__pollTimer = null; }
    // P3-73 阶段2: onHide/onUnload 经 stopPolling 一并关闭 watcher(设计稿 5.3 生命周期口径)
    this.__stopMsgWatch();
  },

  // ───────── P3-73 阶段2(2026-12-22): chat 消息 watch 实时化(单点灰度) ─────────
  // 前置: admin_config watch_enabled=1(默认 0 → 全部方法空操作, 行为与纯 5s 轮询现状完全一致)
  // 安全规则: im_message read = doc.p0==auth.openid||doc.p1==auth.openid; 查询必须用 _.or + '{openid}' 占位(2026-12-22 探针 GO)
  __watchEnabled() {
    return !!(CONFIG.WATCH && (CONFIG.WATCH.enabled === 1 || CONFIG.WATCH.enabled === true));
  },
  __stopMsgWatch() {
    this.__watchActive = false;
    if (this.__msgWatcher) {
      try { this.__msgWatcher.close(); } catch (e) { console.warn('[chat] watch close fail', e && e.message); }
      this.__msgWatcher = null;
    }
  },
  __startMsgWatch() {
    if (!this.__watchEnabled() || !this.__convId || !this.__orderId) return;
    if (this.__msgWatcher) return;
    try {
      const db = wx.cloud.database();
      const _ = db.command;
      const role = this.data.role;
      const apply = (docs) => {
        const list = (docs || []).filter((d) => d && d.is_deleted !== true).map((d) => ({
          msg_id: d._id,
          is_mine: d.from_role === role,
          type: d.type,
          text: d.text,
          template_id: d.template_id || '',
          created_at: d.created_at
        }));
        if (!list.length) return;
        this.renderMessages(list);
        this.__bumpMsgTs(list);
      };
      this.__msgWatcher = db.collection('im_message')
        .where(_.and([
          { conv_id: this.__convId, is_deleted: false },
          _.or([{ p0: '{openid}' }, { p1: '{openid}' }])
        ]))
        .orderBy('created_at', 'desc')
        .limit(50)
        .watch({
          onChange: (snap) => {
            if (!snap) return;
            if (snap.type === 'init') {
              this.__watchActive = true;
              apply(snap.docs);
              return;
            }
            apply((snap.docChanges || []).map((c) => c.doc));
          },
          onError: (err) => {
            // 兜底: watch 异常 → 关闭 watcher, 下一 tick 自动恢复 5s 轮询链
            console.warn('[chat] watch error, fallback to poll', (err && (err.message || err)) || '');
            this.__stopMsgWatch();
          }
        });
    } catch (e) {
      console.warn('[chat] watch start fail, fallback to poll', e && e.message);
      this.__stopMsgWatch();
    }
  },

  // ───────── 订单动态通知展示（实现外移 utils/chat-notice.js 分区二；@VERIFIED 2026-11-10/2026-10-18 两枚标记同迁；
  //    本函数为调用面不变的转发壳，wxml/轮询链调用点零改） ─────────
  applyNotices(d) {
    chatNotice.applyNotices(this, d);
  },

  // ───────── C4 模板卡选项点击（批次2a：确认链实现外移 utils/confirm-flow.js 分区二，本区仅留转发壳）─────────
  // 零行为变更：wxml 绑定名与调用面不变；@VERIFIED（onShow L108 / startPolling L408）不在本区
  onTmOption(e) { confirmFlow.onTmOption(this, e); },
  confirmItem(field) { confirmFlow.confirmItem(this, field); },
  onConfirmRow(e) { confirmFlow.onConfirmRow(this, e); },

  // 2026-11-09: 确认类操作命中状态冲突时, 刷新订单态并给一次性说明(修复死路弹窗)
  // 命中码=状态已流转/窗口已尽; 说明弹窗按 §34 幂等(once:s1close:<order_id>:S1), 重进不再重复弹, toast 兜底
  _handleOaConflict(r) {
    const code = (r && r.code) || '';
    // 2026-12-03 6c: oa_conflict 纳入(confirm_item/confirm_all version OCC 冲突)→ 刷新确认位 + 幂等提示, 避免停在旧状态
    if (['oa_not_confirmable', 'oa_not_editable', 'oa_status_conflict', 'oa_change_window_closed', 'oa_conflict'].indexOf(code) < 0) {
      wx.showModal({ title: '确认失败', content: (r && r.msg) || '请稍后重试', showCancel: false, confirmText: '知道了' });
      return;
    }
    this.refreshConfirmation();
    const key = 's1close:' + (this.data.orderId || '') + ':S1';
    if (once.has(key)) {
      wx.showToast({ title: String((r && r.msg) || '订单状态已变化').slice(0, 14), icon: 'none' });
      return;
    }
    once.mark(key);
    wx.showModal({
      title: '确认窗口已结束',
      content: '四确认窗口已结束或订单状态已变化, 请以订单详情页最新状态为准。',
      showCancel: false,
      confirmText: '知道了',
      confirmColor: '#07C160',
      fail: () => {}
    });
  },

  // 2026-11-09: 变更提交失败分流 —— 窗口将尽关弹层并给「逐项确认」出路, 不再死路弹窗
  _handleApplyFail(r) {
    const code = (r && r.code) || '';
    if (code === 'oa_change_window_closed') {
      this.setData({ editSheet: '' });   // 先关弹层, 顶部常驻四确认清单立即可见可点
      this.refreshConfirmation();
      wx.showModal({
        title: '确认窗口即将结束',
        content: '剩余时间不足以完成变更协商。请在四项清单中逐项「确认」, 或取消订单释放需求。',
        confirmText: '去确认',
        cancelText: '我知道了',
        confirmColor: '#07C160',
        fail: () => {},
        success: (res) => {
          if (res.confirm) wx.showToast({ title: '请在清单中逐项确认', icon: 'none' });
        }
      });
      return;
    }
    if (code === 'oa_change_limit') {
      // 2026-11-10 修复: 次数文案改为跟随后台配置(原写死 2 次/4 次, 与默认 1 次/2 次冲突)
      const sc = CONFIG.S2_CHANGE || {};
      wx.showModal({ title: '变更次数已达上限', content: `每项最多变更${sc.perFieldMax || 1}次、整单最多${sc.totalMax || 2}次。如仍有分歧,可取消订单后重新发布需求。`, showCancel: false, confirmText: '知道了' });
      return;
    }
    // 状态类冲突先刷新本地状态再提示(文案来自服务端, 随状态更新)
    if (['oa_change_pending', 'oa_not_editable', 'oa_status_conflict', 'oa_s2c_window_closed'].indexOf(code) >= 0) {
      this.refreshConfirmation();
    }
    wx.showModal({ title: '提交失败', content: (r && r.msg) || '请稍后重试', showCancel: false, confirmText: '知道了' });
  },

  // ───────── ⑥ 一键全部确认（批次2a：实现在 confirm-flow.onConfirmAll）─────────
  onConfirmAll() { confirmFlow.onConfirmAll(this); },

  // 一键确认后补齐消息流缺失的确认卡(confirm_all 只置确认位不产生消息卡; 串行补发, 避免消息乱序)
  __sendMissingConfirmCards() {
    const missing = Object.keys(TM_FIELD).filter((tmId) =>
      !this.data.messages.some((m) => m && m.msg_type === 'template' && m.tm_id === tmId));
    if (!missing.length) return Promise.resolve();
    return missing.reduce((chain, tmId) => chain
      .then(() => new Promise((r) => setTimeout(r, 300))) // 等 confirm_all 落库, 补卡状态取最新 items
      .then(() => this.sendTemplate(tmId)), Promise.resolve());
  },

  // ───────── 调整确认项（批次2b：编辑/提交/响应链实现外移 utils/confirm-flow.js 分区二）─────────
  // 零行为变更：wxml 绑定名与调用面不变；applyChange 无外部调用点，不设壳（模块内自调）
  startEdit(field) { confirmFlow.startEdit(this, field); },
  onS2ChangeTap(e) { confirmFlow.onS2ChangeTap(this, e); },
  closeEditSheet() { confirmFlow.closeEditSheet(this); },
  onEditDate(e) { confirmFlow.onEditDate(this, e); },
  onEditTimeHm(e) { confirmFlow.onEditTimeHm(this, e); },
  onEditFeeInput(e) { confirmFlow.onEditFeeInput(this, e); },
  onEditContentChange(e) { confirmFlow.onEditContentChange(this, e); },
  confirmEditTime() { confirmFlow.confirmEditTime(this); },
  confirmEditContent() { confirmFlow.confirmEditContent(this); },
  confirmEditFee() { confirmFlow.confirmEditFee(this); },
  onOtherInput(e) { confirmFlow.onOtherInput(this, e); },
  confirmEditOther() { confirmFlow.confirmEditOther(this); },
  onRespondChange(e) { confirmFlow.onRespondChange(this, e); },

  // ───────── C5 模板快捷键 ─────────
  onQuickKey(e) {
    const tmId = e.currentTarget.dataset.id;
    if (this.data.chatBlocked) {
      wx.showToast({ title: '订单已取消/关闭,无法发送', icon: 'none' });
      return;
    }
    // 2026-11-04: 「其他」不再发空模板卡, 直接收集文本 → other 变更(仅 S1, 接受后不重置确认位)
    if (tmId === 'TM5') {
      if (this.data.orderStatus !== 'S1') {
        wx.showToast({ title: '当前状态不可提交特殊需求', icon: 'none' });
        return;
      }
      if (this.data.pendingChange) {
        wx.showToast({ title: '有变更待对方反馈,暂不可改', icon: 'none' });
        return;
      }
      this.setData({ editSheet: 'other', otherText: '' });
      return;
    }
    this.sendTemplate(tmId);
  },

  sendTemplate(tmId) {
    if (this.__sendingTm) return Promise.resolve(); // P2-04(2026-12-03): 在途锁, 防连点重复发同一张确认卡
    this.__sendingTm = true;
    const { guardSwitch } = require('../../utils/bootstrap.js');
    if (!guardSwitch('im')) { this.__sendingTm = false; return Promise.resolve(); }
    return callCloud('im-send', {
      action: 'send_template', order_id: this.data.orderId, template_id: tmId
    }).then((r) => {
      if (!r.ok) {
        wx.showModal({ title: '发送失败', content: r.msg || '请稍后重试', showCancel: false });
        return;
      }
      const messages = this.data.messages.concat([this.toUiMsg(r.data.msg)]);
      this.setData({ messages }, () => {
        this.updateMsgStatuses();
        this.scrollBottom();
      });
      // TM5 使用计数 → 达阈值弹客服介入(wx.showModal 原生弹窗)
      if (tmId === 'TM5') {
        const otherUsedCount = this.data.otherUsedCount + 1;
        this.setData({ otherUsedCount });
        if (otherUsedCount >= CONFIG.IM.otherKefuThreshold) {
          this.askKefu();
        }
      }
    }).catch(() => {
      wx.showToast({ title: '网络异常,请重试', icon: 'none' });
    }).finally(() => {
      this.__sendingTm = false;
    });
  },

  // ───────── 客服介入 ─────────
  askKefu() {
    wx.showModal({
      title: '申请客服介入',
      content: `您多次使用「其他」模板消息沟通，系统检测到双方可能需要平台协助。客服将在${CONFIG.IM.kefuResponseMin}分钟内接入会话，协助双方完成确认。`,
      confirmText: '申请介入',
      cancelText: '暂不需要',
      fail: () => wx.showToast({ title: '弹窗调用失败', icon: 'none' }),
      success: (res) => {
        if (!res.confirm) return;
        wx.showToast({ title: `已申请,客服将在${CONFIG.IM.kefuResponseMin}分钟内接入`, icon: 'none' });
      }
    });
  },

  // ───────── C6 自由输入(四确认后) ─────────
  onTextInput(e) { this.setData({ inputText: e.detail.value }); },

  // 频控倒计时(服务端 im_rate_limited 下发 retry_after 秒)
  startRateCooldown(sec) {
    this.clearRateTimer();
    this.setData({ rateCooldown: Math.max(1, parseInt(sec, 10) || 1) });
    this._rateTimer = setInterval(() => {
      const left = this.data.rateCooldown - 1;
      if (left <= 0) { this.clearRateTimer(); this.setData({ rateCooldown: 0 }); }
      else this.setData({ rateCooldown: left });
    }, 1000);
  },
  clearRateTimer() {
    if (this._rateTimer) { clearInterval(this._rateTimer); this._rateTimer = null; }
  },

  sendText() {
    const { guardSwitch } = require('../../utils/bootstrap.js');
    if (!guardSwitch('im')) return;
    const text = this.data.inputText.trim();
    if (!text) return;
    if (this._textSending) return; // 2026-12-06 修复: 在途锁, 防连点重复发送同一文本
    if (this.data.rateCooldown > 0) {
      wx.showToast({ title: `请稍候 ${this.data.rateCooldown} 秒再发送`, icon: 'none' });
      return;
    }
    if (!this.data.freeChat) {
      wx.showToast({ title: '四项确认完成前仅可发送模板消息', icon: 'none' });
      return;
    }
    this._textSending = true;
    callCloud('im-send', {
      action: 'send_text', order_id: this.data.orderId, text
    }).then((r) => {
      if (!r.ok) {
        wx.showToast({ title: r.msg || '发送失败', icon: 'none' });
        if (r.code === 'im_template_only') this.refreshConfirmation();
        // 命中频控: 启动本地倒计时与服务端窗口对齐
        if (r.code === 'im_rate_limited' && r.retry_after) this.startRateCooldown(r.retry_after);
        return;
      }
      this.setData({ inputText: '' });
      const messages = this.data.messages.concat([this.toUiMsg(r.data.msg)]);
      this.setData({ messages }, () => this.scrollBottom());
    }).catch(() => {
      wx.showToast({ title: '网络异常,请重试', icon: 'none' });
    }).then(() => { this._textSending = false; });
  },

  // ───────── 待支付横幅 ─────────
  goPay() {
    if (this.data.orderStatus !== 'S0') return;
    wx.navigateTo({
      url: `/pages-v2/pay/pay?orderId=${this.data.orderId}`,
      fail: () => wx.showToast({ title: '打开失败，请稍后重试', icon: 'none' })
    });
  },

  // 2026-11-03(A+C·A): 左上 ‹ 恢复「返回上一页」语义。原实现误绑 goOrderDetail(redirectTo)，
  // 会销毁聊天页并强制落到订单详情，消息页→聊天后无法返回。
  goBack() {
    const pages = getCurrentPages();
    if (pages.length > 1) wx.navigateBack({ delta: 1 });
    else wx.switchTab({ url: '/pages-v2/index/index', fail: () => {} });
  },

  // ───────── C1 订单卡片入口 ─────────
  goOrderDetail() {
    if (!this.data.orderId) return;
    wx.redirectTo({
      url: `/pages-v2/order-detail/order-detail?orderId=${this.data.orderId}`,
      fail: () => wx.showToast({ title: '打开失败，请稍后重试', icon: 'none' })
    });
  },

  // ───────── 工具 ─────────
  nowTime() {
    const d = new Date();
    return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  },
  fmtTime(ms) {
    if (!ms) return '';
    const d = new Date(Number(ms));
    return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  },
  // 2026-11-05: S2 同值判定(与后端 action_change_s2 sameValue 同口径: 内容按集合比较, 地点按 name+经纬度)
  __s2SameValue(field, value) {
    const it = (this.data.items || {})[field] || {};
    const cur = it.value;
    if (field === 'content') {
      const a = Array.isArray(cur) ? cur.slice().sort() : [];
      const b = Array.isArray(value) ? value.slice().sort() : [];
      return a.length === b.length && a.every((x, i) => x === b[i]);
    }
    if (field === 'location') {
      if (!cur || !value) return false;
      return String(cur.name || '') === String(value.name || '')
        && Number(cur.latitude) === Number(value.latitude)
        && Number(cur.longitude) === Number(value.longitude);
    }
    return false;
  },
  fmtDateTime(ms) {
    if (!ms) return '';
    const d = new Date(Number(ms));
    return `${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  },
  // 2026-11-09: S1 倒计时文本(X分XX秒 / XX秒)
  __s1Text(left) {
    const mm = Math.floor(left / 60), ss = left % 60;
    return mm > 0 ? mm + '分' + (ss < 10 ? '0' : '') + ss + '秒' : ss + '秒';
  },
  // 2026-11-04: 变更值统一展示(时间/地点/内容/费用/其他), 旧值新值同口径
  __changeValueText(field, v) {
    if (field === 'time') return this.fmtDateTime(v) || '未设置';
    if (field === 'fee') return '¥' + (Number(v || 0) / 100).toFixed(2);
    if (field === 'location') return (v && v.name) ? String(v.name) : '未设置';
    if (field === 'content') {
      const arr = Array.isArray(v) ? v : (v ? [v] : []);
      return arr.length ? arr.join('/') : '未设置';
    }
    return String(v || '') || '未填写';
  },
  // @VERIFIED 2026-12-21 已真机验证：进入聊天页停在最新一条、对方新消息 ≤5s 自动滚到底（P3-74 锚点前缀修复）
  scrollBottom() {
    // P3-06: 跟踪 setTimeout, 卸载时清理, 避免对已卸载页面 setData
    if (this.__scrollTimer) { clearTimeout(this.__scrollTimer); this.__scrollTimer = null; }
    this.__scrollTimer = setTimeout(() => {
      const last = this.data.messages[this.data.messages.length - 1];
      // P3-74(2026-12-21): 锚点 id 加前缀——scroll-into-view 目标 id 不能以数字开头,
      // 消息 _id 为 ObjectId 十六进制(常以数字开头), 真机不滚动
      this.setData({ scrollToView: last ? 'msg-' + last._id : '' });
    }, 50);
  },
  onReserve() { require('../../utils/redline.js').reserveNotice(); }
});
