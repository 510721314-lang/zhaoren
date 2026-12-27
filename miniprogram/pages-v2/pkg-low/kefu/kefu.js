// pkg-low/kefu · 自建客服会话(无订单): 消息复用 IM 体系, 后台客服工作台可见可回
// 流程: kefu_open 拿会话(懒建) → kefu_messages 拉消息(清未读) → send_kefu 发送 → 5s 轮询新消息
const { callCloud } = require('../../../utils/cloud.js');
const CONFIG = require('../../../config/index.js');   // 2026-12-20: 轮询档位后台化(POLL.kefu)

Page({
  data: {
    convId: '',
    loading: true,
    loadError: false,
    messages: [],
    input: '',
    sending: false,
    peerName: '平台客服',
    scrollTop: 0   // 2026-12-21 P3-77: 滚底用超大 scroll-top(scroll-into-view 在本页真机不生效)
  },

  onLoad() {
    this._t = null;
    this.openConv();
  },
  onShow() { this.startPoll(); },
  onHide() { this.stopPoll(); },
  onUnload() { this.stopPoll(); },

  async openConv() {
    const r = await callCloud('im-conv', { action: 'kefu_open' });
    if (!r.ok || !r.data || !r.data.conv) {
      this.setData({ loading: false, loadError: true });
      return;
    }
    const conv = r.data.conv;
    this.setData({
      convId: conv._id,
      peerName: (r.data.peer && r.data.peer.nickname) || '平台客服',
      loading: false,
      loadError: false
    });
    // P3-73 阶段3 3e(2026-12-27): convId 就绪后补建 watch(首次 onShow 早于 kefu_open 返回时 startPoll 拿不到 convId)
    this.__startKefuWatch();
    this.refreshMessages();
  },

  async refreshMessages() {
    if (!this.data.convId) return;
    const r = await callCloud('im-conv', { action: 'kefu_messages', conv_id: this.data.convId });
    if (r.ok && r.data) {
      const list = (r.data.list || []).map((m) => this.toUiMsg(m));
      const last = list[list.length - 1];
      const lastId = last ? last._id : '';
      // @VERIFIED 2026-12-22 已真机验证（v1.6.79）：进入停在底部 + 新消息 ≤22s 自动滚底 + 输入框在屏内（P3-77）
      // 2026-12-21 P3-77: 先渲染 messages, 回调里再设超大 scroll-top —— scroll-into-view 真机不生效(进入/轮询后均停在顶部), scroll-top 由组件钳到最大滚动位=底部
      this.setData({ messages: list }, () => {
        // 仅在新消息到达(或首次进入)时滚底, 轮询无新消息不打扰用户上翻历史
        if (lastId && lastId !== this.__lastKefuId) {
          this.__lastKefuId = lastId;
          // 递增式超大值: 每次变化都触发一次滚动, 值由 scroll-view 自动钳到底部
          this.__kefuST = (this.__kefuST || 0) + 500000;
          this.setData({ scrollTop: this.__kefuST });
        }
      });
    }
  },

  // 渲染消息: user_kefu=用户右绿气泡 / kefu=客服左灰气泡; 客服回复可携带引用(quote 快照)
  toUiMsg(m) {
    const isMine = m.from_role === 'user_kefu';
    return {
      _id: m._id,
      mine: isMine,
      text: m.text || '',
      time: this.fmtTime(m.created_at),
      quote: m.quote && m.quote.text ? {
        fromLabel: m.quote.from_role === 'kefu' ? '客服' : m.quote.from_role === 'partner' ? '耍伴' : '用户',
        text: m.quote.text
      } : null
    };
  },

  fmtTime(ts) {
    if (!ts) return '';
    const d = new Date(ts);
    if (isNaN(d.getTime())) return '';
    const p = (n) => (n < 10 ? '0' + n : '' + n);
    const today = new Date();
    if (d.toDateString() === today.toDateString()) return `${p(d.getHours())}:${p(d.getMinutes())}`;
    return `${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
  },

  startPoll() {
    this.stopPoll();
    // P3-73 阶段3 3e(2026-12-27): im_message watch 仅作变更触发器(信号式), 命中 300ms 防抖后调既有 refreshMessages()
    this.__startKefuWatch();
    this.__kefuTick = 0;
    // 2026-10-28 用量治理: 5s→15s(调用量降约 67%, 客服消息延迟上限 15s)
    // 2026-11-11(配额治理 R2): 15s→30s, 调用量 240→120 次/时; 客服为低频入口, 30s 延迟可接受
    // 2026-12-20(第三批): 30s→60s; 同日恢复 30s; 折中案(60万/月): 30s→20s(异步容忍场景 20s 类微信客服节奏)
    // @VERIFIED 2026-11-11 已真机验证：客服页停留 30s 内收到对方回复
    const tickSec = CONFIG.POLL.kefu || 20; // 2026-12-20 轮询档位后台化(重启生效)
    this._t = setInterval(() => {
      this.__kefuTick += 1;
      // P3-73 阶段3 3e: watch 生效期间降为兜底档(默认 60s); watch 异常时 __kefuWatchActive=false 自动回原 tick 轮询链
      if (this.__kefuWatchActive) {
        const fbMod = Math.max(1, Math.round((CONFIG.WATCH.fallbackPollSec || 60) / tickSec));
        if (this.__kefuTick % fbMod !== 1) return;
      }
      this.refreshMessages();
    }, tickSec * 1000);
  },
  stopPoll() {
    if (this._t) { clearInterval(this._t); this._t = null; }
    if (this.__kefuDebounce) { clearTimeout(this.__kefuDebounce); this.__kefuDebounce = null; }
    this.__stopKefuWatch();
  },

  // ───────── P3-73 阶段3 3e(2026-12-27): 客服消息 watch(信号式) ─────────
  // 前置: admin_config watch_kefu_enabled=1(默认 0 → 全部空操作, 行为与纯轮询现状完全一致)
  // 安全规则: im_message read = doc.p0==auth.openid||doc.p1==auth.openid; 查询用 _.or + '{openid}' 占位
  __kefuWatchEnabled() {
    return !!(CONFIG.WATCH && (CONFIG.WATCH.kefuEnabled === 1 || CONFIG.WATCH.kefuEnabled === true));
  },
  __stopKefuWatch() {
    this.__kefuWatchActive = false;
    if (this.__kefuWatcher) {
      try { this.__kefuWatcher.close(); } catch (e) { console.warn('[kefu] watch close fail', e && e.message); }
      this.__kefuWatcher = null;
    }
  },
  __startKefuWatch() {
    if (!this.__kefuWatchEnabled() || !this.data.convId) return;
    if (this.__kefuWatcher) return;
    try {
      const db = wx.cloud.database();
      const _ = db.command;
      this.__kefuWatcher = db.collection('im_message')
        .where(_.and([
          { conv_id: this.data.convId, is_deleted: false },
          _.or([{ p0: '{openid}' }, { p1: '{openid}' }])
        ]))
        .orderBy('created_at', 'desc')
        .limit(50)
        .watch({
          onChange: (snap) => {
            if (!snap) return;
            if (snap.type === 'init') { this.__kefuWatchActive = true; return; }
            // 变更仅作信号: 300ms 防抖后调既有 refreshMessages(保留未读清零/滚动门禁/幂等)
            if (this.__kefuDebounce) clearTimeout(this.__kefuDebounce);
            this.__kefuDebounce = setTimeout(() => this.refreshMessages(), 300);
          },
          onError: (err) => {
            // 兜底: watch 异常 → 关闭 watcher, 下一 tick 自动恢复原轮询链
            console.warn('[kefu] watch error, fallback to poll', (err && (err.message || err)) || '');
            this.__stopKefuWatch();
          }
        });
    } catch (e) { console.warn('[kefu] watch start fail', e && e.message); }
  },

  onInput(e) { this.setData({ input: e.detail.value }); },

  async sendText() {
    const text = String(this.data.input || '').trim();
    if (!text || this.data.sending) return;
    this.setData({ sending: true });
    const r = await callCloud('im-send', { action: 'send_kefu', conv_id: this.data.convId, text });
    this.setData({ sending: false });
    if (r.ok) {
      this.setData({ input: '' });
      this.refreshMessages();
    } else {
      wx.showToast({ title: r.msg || '发送失败', icon: 'none' });
    }
  },

  // @VERIFIED 2026-11-08 已真机验证：客服页返回回首页（/pages-v2/index/index 是 tabBar 页, 原 navigateTo 必失败 → switchTab）
  onGoBack() { wx.navigateBack({ fail: () => wx.switchTab({ url: '/pages-v2/index/index' }) }); }
});
