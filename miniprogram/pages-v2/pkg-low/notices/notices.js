const { callCloud } = require('../../../utils/cloud.js');
const CONFIG = require('../../../config/index.js');   // 2026-12-20: 轮询档位后台化(POLL.notices)

// 时间戳: 输出 ISO 8601 本地时区格式 YYYY-MM-DDTHH:MM:SS±HH:MM
function fmtAgo(ts) {
  if (!ts) return '';
  const d = new Date(ts);
  if (isNaN(d.getTime())) return '';
  const pad = (n) => (n < 10 ? '0' + n : '' + n);
  const y = d.getFullYear();
  const mo = pad(d.getMonth() + 1);
  const day = pad(d.getDate());
  const h = pad(d.getHours());
  const mi = pad(d.getMinutes());
  const s = pad(d.getSeconds());
  const offMin = -d.getTimezoneOffset(); // 东八区 = 480 -> +08:00
  const sign = offMin >= 0 ? '+' : '-';
  const offAbs = Math.abs(offMin);
  const oz = `${sign}${pad(Math.floor(offAbs / 60))}:${pad(offAbs % 60)}`;
  return `${y}-${mo}-${day}T${h}:${mi}:${s}${oz}`;
}

Page({
  data: {
    list: [],
    unread: 0,
    loading: true,
    empty: false,
    pageSize: 5,        // 产品定版: 消息通知一次加载 5 条
    hasMore: false,     // 是否还有下一页(limit+1 法精确判断)
    loadingMore: false
  },

  onShareAppMessage() {
    return {
      title: '找个人帮忙',
      path: '/pages-v2/index/index'
    };
  },

  onShow() {
    this.loadList(true);
    // 2026-10-30(提示滞后批4): 停留期间轮询, 新通知不再需要退出重进才能看到
    this.startNoticePoll();
  },
  onHide() { this.stopNoticePoll(); },
  onUnload() { this.stopNoticePoll(); },
  onPullDownRefresh() {
    this.loadList(true).then(() => wx.stopPullDownRefresh());
  },
  onReachBottom() { this.loadList(false); },

  // 2026-10-30(提示滞后批4): 通知页停留轮询 —— 每 30s 静默比对「首条 _id+created_at 与未读数」,
  // 有变化才 setData; 不闪 loading、失败静默; 已分页时若首条变化则重置回第一页(2026-11-10 修: 原逻辑新通知进不了列表)
  // 2026-11-11(配额治理 R2): 15s→30s, 调用量 240→120 次/时; 本页为低频停留页, 30s 内看到新通知可接受
  // 2026-12-11(配额治理第二批): 30s→60s, 调用量 120→60 次/时; 60s 内看到新通知可接受
  // 2026-12-20(第三批): 60s→120s; 同日恢复 60s; 折中案(60万/月): 60s→10s(主动查看页 10s 足够)
  // @VERIFIED 2026-11-11 已真机验证：停留消息中心 30s 内收到新通知，分页后新通知重置回第一页
  startNoticePoll() {
    this.stopNoticePoll();
    // P3-73 阶段3(2026-12-27): system_notice watch 仅作触发器(信号式), 命中 300ms 防抖后调既有 pollNoticeOnce()
    this.__startNoticeWatch();
    this.__pollTick = 0;
    const tickSec = CONFIG.POLL.notices || 10;
    this._noticeTimer = setInterval(() => {
      this.__pollTick += 1;
      // watch 生效期间降为兜底档(默认 60s); watch 异常时 __watchActive=false 自动恢复 10s 轮询链
      if (this.__watchActive) {
        const fbMod = Math.max(1, Math.round((CONFIG.WATCH.fallbackPollSec || 60) / tickSec));
        if (this.__pollTick % fbMod !== 1) return;
      }
      this.pollNoticeOnce();
    }, tickSec * 1000); // 2026-12-20 轮询档位后台化(重启生效)
  },
  stopNoticePoll() {
    if (this._noticeTimer) { clearInterval(this._noticeTimer); this._noticeTimer = null; }
    this.__stopNoticeWatch();
  },
  // ───────── P3-73 阶段3(2026-12-27): 消息中心 watch(信号式) ─────────
  // 安全规则: system_notice read = doc.to_openid == auth.openid(2026-12-27 控制台已生效), 查询用 '{openid}' 占位
  // 信号式: 不消费推送文档内容(仅作触发器), 数据仍由既有 notice_list 云函数下发
  __watchEnabled() {
    const w = CONFIG.WATCH;
    return !!(w && (w.noticesEnabled === 1 || w.noticesEnabled === true));
  },
  __stopNoticeWatch() {
    this.__watchActive = false;
    if (this.__noticeDebounce) { clearTimeout(this.__noticeDebounce); this.__noticeDebounce = null; }
    if (this.__noticeWatcher) {
      try { this.__noticeWatcher.close(); } catch (e) { console.warn('[notices] watch close fail', e && e.message); }
      this.__noticeWatcher = null;
    }
  },
  __startNoticeWatch() {
    if (!this.__watchEnabled() || this.__noticeWatcher) return;
    try {
      const db = wx.cloud.database();
      this.__noticeWatcher = db.collection('system_notice')
        .where({ to_openid: '{openid}' })
        .orderBy('created_at', 'desc')
        .limit(1)
        .watch({
          onChange: (snap) => {
            if (!snap) return;
            if (snap.type === 'init') { this.__watchActive = true; return; }
            if (this.__noticeDebounce) clearTimeout(this.__noticeDebounce);
            this.__noticeDebounce = setTimeout(() => this.pollNoticeOnce(), 300);
          },
          onError: (err) => {
            // 兜底: watch 异常 → 关闭 watcher, 下一 tick 自动恢复 10s 轮询链
            console.warn('[notices] watch error, fallback to poll', (err && (err.message || err)) || '');
            this.__stopNoticeWatch();
          }
        });
    } catch (e) {
      console.warn('[notices] watch start fail, fallback to poll', e && e.message);
      this.__stopNoticeWatch();
    }
  },
  // @VERIFIED 2026-11-10 已真机验证：首条 _id|created_at 变化即重置回第一页，新通知必现
  async pollNoticeOnce() {
    // 在飞门锁 + 首屏/触底加载中跳过(单次最长 12s, 与 15s 周期可能叠加)
    if (this.__polling || this.data.loading || this.data.loadingMore) return;
    this.__polling = true;
    const r = await callCloud('order-action', { action: 'notice_list', limit: this.data.pageSize + 1 }, { timeout: 12000 }).catch(() => null);
    this.__polling = false;
    if (!r || !r.ok || !r.data) return;   // 失败静默, 不复用 loadList 的失败 toast
    const fetched = (r.data.list || []).map((n) => ({ ...n, time_ago: fmtAgo(n.created_at) }));
    const hasMore = fetched.length > this.data.pageSize;
    const page = hasMore ? fetched.slice(0, this.data.pageSize) : fetched;
    // 本地刚点过已读时 10s 内不回写未读(防服务端延迟导致角标数字回弹)
    const unreadNext = (this.__localReadAt && Date.now() - this.__localReadAt < 10000)
      ? this.data.unread : (r.data.unread || 0);
    const sig = (x) => ((x && x._id) ? `${x._id}|${x.created_at || 0}` : '');
    const changed = sig(page[0]) !== sig((this.data.list || [])[0]);
    if (changed) {
      // 2026-11-10(提示滞后): 首条变化即重置回第一页 —— 原实现「已分页只同步未读」导致新通知永远进不了列表
      this.setData({ list: page, unread: unreadNext, empty: page.length === 0, hasMore });
    } else if (unreadNext !== this.data.unread) {
      this.setData({ unread: unreadNext });
    }
  },

  // reset=true: 首屏/返回页面/下拉刷新, 从头拉第一页替换; reset=false: 触底/更多追加下一页
  // limit+1 技巧: 请求 pageSize+1 条, 实际回满则判定有下一页, 只展示前 pageSize 条;
  // 无需后端改 hasMore, 也不会在总数恰为页数倍数时多发一次空请求
  async loadList(reset) {
    if (reset) {
      this.setData({ loading: true });
    } else {
      if (this.data.loadingMore || !this.data.hasMore || this.data.loading) return;
      this.setData({ loadingMore: true });
    }
    const skip = reset ? 0 : this.data.list.length;
    // 通知列表含联表装饰; 显式 timeout 12s 与全局默认一致(2026-10-27 默认 6s→12s, 冗余但无害, 保留作自文档并防将来默认回退)
    const r = await callCloud('order-action', { action: 'notice_list', limit: this.data.pageSize + 1, skip }, { timeout: 12000 });
    if (r && r.ok && r.data) {
      const fetched = (r.data.list || []).map((n) => ({ ...n, time_ago: fmtAgo(n.created_at) }));
      const hasMore = fetched.length > this.data.pageSize;
      const page = hasMore ? fetched.slice(0, this.data.pageSize) : fetched;
      const list = reset ? page : this.data.list.concat(page);
      this.setData({
        list,
        unread: r.data.unread || 0,
        empty: reset && list.length === 0,
        loading: false,
        loadingMore: false,
        hasMore
      });
    } else {
      // 失败不再静默: 给用户可操作提示, 并保留 console 便于排障
      const msg = (r && r.msg) || '加载失败，请下拉重试';
      console.error('[notices] load fail', (r && r.code) || '', msg);
      this.setData({ loading: false, loadingMore: false });
      wx.showToast({ title: msg, icon: 'none' });
    }
  },

  // @VERIFIED 2026-12-07 已真机验证：#264 通知已读后消息页系统通知角标即时同步（v1.6.39）
  // #264(2026-12-06): 乐观同步上一页(消息页)「系统通知」角标。
  // 根因: notice_read 云端异步写未提交时返回消息页, 消息页 onShow 的 notice_list 读到旧未读数(如 945),
  // 之后无再刷新入口只能切 tab。这里按本地已知读态即时下发, 并置 10s 本地读窗防云端旧值回写覆盖。
  _syncPrevUnread(kind) {
    const pages = getCurrentPages();
    const prev = pages[pages.length - 2];
    if (!prev || prev.route !== 'pages-v2/message/message' || !prev.data) return;
    const entries = prev.data.entries || {};
    const sys = entries.system || {};
    const cur = Number(sys.unread_count || 0);
    const next = kind === 'all' ? 0 : Math.max(0, cur - 1);
    prev.__localReadAt = Date.now();
    // 整对象合并而非路径写: entries.system 初始可能为 null, 路径写会失败
    prev.setData({ entries: Object.assign({}, entries, { system: Object.assign({}, sys, { unread_count: next }) }) });
  },

  // 点单条: 标记已读 + 根据 action_key 跳转
  async onTapItem(e) {
    const n = e.currentTarget.dataset.notice;
    if (!n) return;
    // 标记已读
    callCloud('order-action', { action: 'notice_read', notice_id: n._id }).catch(() => {});
    // 2026-10-30: 通知首页刷新角标(首页 onShow 见脏标记才走实时未读查询)
    try { wx.setStorageSync('notice_unread_dirty', 1); } catch (e) {}
    // 更新本地
    this.__localReadAt = Date.now();   // 2026-10-30: 10s 内轮询不回写未读, 防数字回弹
    this.setData({
      list: this.data.list.map((x) => x._id === n._id ? { ...x, read: true } : x),
      // P3-14: 已读通知再次点击不再递减未读数
      unread: n.read ? this.data.unread : Math.max(0, this.data.unread - 1)
    });
    // #264: 已读态同步到消息页角标(已读项不重复递减)
    if (!n.read) this._syncPrevUnread('one');
    // 跳转
    // 2026-11-09: 状态直达优先 —— 通知带订单当前状态(每次进页/轮询实时联表)时按状态直达操作入口:
    // S0→收银台 / S1→四确认聊天页 / 其余→订单详情; 无 order_status(老数据/非订单通知)走原 action_key 分支
    const oidDirect = (n.action_payload && n.action_payload.order_id) || n.order_id;
    if (oidDirect && n.order_status) {
      // 2026-11-10: S0 只有发单人能进收银台(服务端 cashier_info 校验 user_openid);
      // 耍伴点「四确认全部完成」S0 通知原会误跳收银台报「只能查看自己的订单」, 非发单人一律落到订单详情(天然显示等待支付)
      if (n.order_status === 'S0' && n.i_am_creator) {
        wx.navigateTo({ url: `/pages-v2/pay/pay?orderId=${oidDirect}`, fail: () => wx.showToast({ title: '支付页打开失败', icon: 'none' }) });
        return;
      }
      if (n.order_status === 'S1') {
        wx.navigateTo({ url: `/pages-v2/chat/chat?orderId=${oidDirect}`, fail: () => wx.showToast({ title: '聊天页打开失败', icon: 'none' }) });
        return;
      }
      wx.navigateTo({ url: `/pages-v2/order-detail/order-detail?orderId=${oidDirect}`, fail: () => wx.showToast({ title: '订单页打开失败', icon: 'none' }) });
      return;
    }
    const key = n.action_key;
    const payload = n.action_payload || {};
    if (key === 'jump_chat') {
      // 2026-11-03(方案A): 有 order_id 的聊天类通知统一进订单详情(与消息页口径一致);
      // 聊天仍可从详情页「进入聊天完成四确认」进入; 无订单号的纯消息通知留在通知页。
      const oid = payload.order_id || n.order_id;
      if (oid) {
        wx.navigateTo({ url: `/pages-v2/order-detail/order-detail?orderId=${oid}`, fail: () => wx.showToast({ title: '详情页暂不可用', icon: 'none' }) });
      } else {
        wx.showToast({ title: '该通知暂无关联订单', icon: 'none' });
      }
    } else if (key === 'jump_order' || key === 'jump_accept_modify') {
      wx.navigateTo({ url: `/pages-v2/order-detail/order-detail?orderId=${payload.order_id || n.order_id}`, fail: () => wx.showToast({ title: '订单页打开失败', icon: 'none' }) });
    } else if (key === 'jump_pay') {
      // 2026-11-10: jump_pay 仅发单人可进收银台; 非本人(i_am_creator=false)改去订单详情, 避免报「只能查看自己的订单」
      const payOrderId = payload.order_id || n.order_id;
      const payUrl = n.i_am_creator === false
        ? `/pages-v2/order-detail/order-detail?orderId=${payOrderId}`
        : `/pages-v2/pay/pay?orderId=${payOrderId}`;
      wx.navigateTo({ url: payUrl, fail: () => wx.showToast({ title: '页面打开失败', icon: 'none' }) });
    } else if (key === 'jump_evaluate') {
      wx.navigateTo({ url: `/pages-v2/order-detail/order-detail?orderId=${payload.order_id || n.order_id}`, fail: () => wx.showToast({ title: '订单页打开失败', icon: 'none' }) });
    } else if (key === 'jump_wallet') {
      wx.switchTab({ url: '/pages-v2/profile/profile', fail: () => wx.showToast({ title: '个人中心打开失败', icon: 'none' }) });
    } else if (key === 'jump_demand') {
      wx.navigateTo({ url: `/pages-v2/demand-detail/demand-detail?id=${payload.demand_id || ''}`, fail: () => wx.showToast({ title: '需求页打开失败', icon: 'none' }) });
    } else if (key === 'jump_accept_config') {
      // 2026-10-30: 订阅额度用尽通知 → 直达「接单配置」重新开启催办提醒
      wx.navigateTo({ url: '/pages-v2/pkg-low/accept-config/accept-config', fail: () => wx.showToast({ title: '接单配置打开失败', icon: 'none' }) });
    }
  },

  // 全部标已读
  async onMarkAll() {
    callCloud('order-action', { action: 'notice_read' }).catch(() => {});
    // 2026-10-30: 通知首页刷新角标(同上, 走 Storage 脏标记)
    try { wx.setStorageSync('notice_unread_dirty', 1); } catch (e) {}
    this.__localReadAt = Date.now();   // 2026-10-30: 10s 内轮询不回写未读, 防数字回弹
    this.setData({
      list: this.data.list.map((x) => ({ ...x, read: true })),
      unread: 0
    });
    // #264: 全部已读同步到消息页角标
    this._syncPrevUnread('all');
    wx.showToast({ title: '已全部标记', icon: 'none' });
  }
});
