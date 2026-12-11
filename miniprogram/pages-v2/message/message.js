// @VERIFIED 2026-10-13 已真机验证：消息页系统通知复用 notice_list 渲染+未读徽标+点击跳订单详情（依据：project_memory L172, L178）
// PRD章节: 3.4 消息体系 / 3.5.2 订单状态 / 3.4.4 留存规则
// P0-5: 接云端 im-conv my_convs, 删除 mock conversations 依赖
const redline = require('../../utils/redline.js');
const CONFIG = require('../../config/index.js');

const { callCloud } = require('../../utils/cloud.js');

Page({
  data: {
    retentionText: `未成单记录保留${CONFIG.MESSAGE_RETENTION.unDealDays}天 · 成单后保留至订单完成${CONFIG.MESSAGE_RETENTION.dealtDays}天`,
    orderList: [],
    entries: { system: null },
    isRedline: false,
    loading: false,
    loadError: false,
    loadErrorMsg: '',
    pageSize: 5,         // 每页会话条数(产品定版: 消息列表一次性加载 5 条; 触底加载更多翻页)
    hasMore: false,      // 是否还有下一页
    loadingMore: false   // 加载更多进行中
  },
  onShareAppMessage() {
    return {
      title: '找个人帮忙',
      path: '/pages-v2/index/index'
    };
  },


  onLoad() {
    // onLoad 已拉首屏, 首次 onShow 跳过避免双拉; 聊完返回 onShow 刷新未读数
    this.__skipNextShow = true;
    // 产品定版每页 5 条: 不再被 config_public 的 msg_page_size(云端当前 10)顶回,
    // 直接首屏拉 5 条(首屏 0 阻塞 RTT); im-conv 以前端传入 limit 为准, 恒返回 5 条。
    // 注: 云端 admin_config.msg_page_size 待 R4 补录管理员后同步改为 5, 保持 SSOT 一致。
    this.fetchData(true);
  },

  fetchData(reset) {
    // reset=true: 首屏/onShow刷新/重试 → 从头拉第一页替换列表; reset=false: 点「更多」追加下一页
    if (reset) {
      this.setData({ loading: true, loadError: false });
    } else {
      this.setData({ loadingMore: true });
    }
    const skip = reset ? 0 : this.data.orderList.length;
    // my_convs 含多段联表(会话/用户/订单/需求); 显式 timeout 12s 与全局默认一致(2026-10-27 默认 6s→12s, 冗余但无害, 保留作自文档并防将来默认回退)
    callCloud('im-conv', { action: 'my_convs', limit: this.data.pageSize, skip }, { timeout: 12000 }).then((r) => {
      if (!r.ok) {
        this.setData({ loading: false, loadingMore: false, loadError: true, loadErrorMsg: r.msg || '加载失败' });
        return;
      }
      const page = (r.data && r.data.list) || [];
      const decorated = this.decorateList(page);
      if (reset) {
        this.setData({
          orderList: decorated,
          hasMore: !!r.data.hasMore,
          loading: false,
          loadingMore: false
        });
        this.fetchSystemEntry();   // M2 系统通知入口(2026-10-10): 接 notice_list, 出未读徽标+最近一条摘要
      } else {
        this.setData({
          orderList: this.data.orderList.concat(decorated),
          hasMore: !!r.data.hasMore,
          loadingMore: false
        });
      }
    }).catch(() => {
      this.setData({ loading: false, loadingMore: false, loadError: true, loadErrorMsg: '网络异常,请重试' });
    });
  },

  // M2 系统通知入口(2026-10-10): 复用 order-action notice_list 取未读数与最近一条通知,
  // 使「需求发布成功 / 抢单提醒 / 评价提醒」等站内通知在消息页有入口与红点(此前 entries.system 恒为 null 不显示)
  // @VERIFIED 2026-12-07 已真机验证：#264 通知已读后本页系统通知角标即时同步（v1.6.39）
  fetchSystemEntry() {
    callCloud('order-action', { action: 'notice_list', limit: 1 }, { timeout: 12000 }).then((r) => {
      if (!r || !r.ok) return;
      const latest = (r.data && r.data.list && r.data.list[0]) || null;
      const unread = Number((r.data && r.data.unread) || 0);
      // #264(2026-12-06): 通知页本地标记已读后 10s 内不用云端回写值覆盖角标。
      // 根因: notice_read 云端异步写未提交时返回本页, onShow 的 notice_list 仍读到旧未读数(如 945),
      // 此后无再刷新入口, 只能切 tab 才归零。与通知页 __localReadAt 同款 10s 读窗一致。
      const unreadNext = (this.__localReadAt && Date.now() - this.__localReadAt < 10000)
        ? Number((this.data.entries && this.data.entries.system && this.data.entries.system.unread_count) || 0)
        : unread;
      this.setData({
        entries: Object.assign({}, this.data.entries, {
          system: {
            avatar_icon: '🔔',
            counterpart: '系统通知',
            last_msg: latest ? (latest.title || latest.body || '') : '暂无新通知',
            last_msg_at: latest ? this.formatTime(latest.created_at) : '',
            unread_count: unreadNext
          }
        })
      });
    }).catch(() => {});
  },

  // 会话装饰: 排序/未读/概要(userEnter 后端已生成 order_summary)
  decorateList(list) {
    return list.map((c) => {
      const peer = c.peer || {};
      const sceneName = c.scene_name || '';
      const peerName = peer.nickname || '';
      const lastText = c.last_msg_text || '';
      return Object.assign({}, c, {
        _id: c.conv_id,     // WXML 列表 key
        counterpart: peerName,
        avatar: (peer.avatar && /^(https?:|cloud:\/\/)/.test(peer.avatar)) ? peer.avatar : '',
        order_status: c.status || '',
        sceneName,
        displayTitle: peerName && sceneName ? `${peerName} · ${sceneName}` : (peerName || sceneName || '会话'),
        summary: lastText,
        unread_count: c.unread || 0,
        is_read: !c.unread,
        order_summary: c.order_summary || null // 统一订单概要结构化{l1,l2,l3}(my_convs 后端生成)
      });
    }).map((it) => Object.assign(it, { last_msg_at_display: this.formatTime(it.last_msg_at) }));
  },

  // 加载更多(底部「更多」按钮)
  onLoadMore() {
    if (this.data.loadingMore || !this.data.hasMore || this.data.loading) return;
    this.fetchData(false);
  },

  reload() {
    this.fetchData(true);
  },

  onShow() {
    this.setData({ isRedline: redline.isInRedline() });
    if (typeof this.getTabBar === 'function' && this.getTabBar()) {
      this.getTabBar().setData({ selected: 3 });
    }
    // 首次 onShow 跳过(onLoad 已拉); 之后进入消息列表刷新未读数
    if (this.__skipNextShow) { this.__skipNextShow = false; return; }
    if (!this.data.loading) this.fetchData(true);
  },

  // 消息时间戳格式化: 输出 ISO 8601 本地时区格式 YYYY-MM-DDTHH:MM:SS±HH:MM
  formatTime(ts) {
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
    // P3-07: 改为友好展示(今天/昨天/本年/跨年), 不再输出完整 ISO 8601
    const now = new Date();
    const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
    const tms = d.getTime();
    if (tms >= todayStart) return `${h}:${mi}`;
    if (tms >= todayStart - 86400000) return `昨天 ${h}:${mi}`;
    if (now.getFullYear() === y) return `${mo}-${day} ${h}:${mi}`;
    return `${y}-${mo}-${day} ${h}:${mi}`;
  },

  // M1 长按菜单已于 2026-10-28 移除入口并删除实现（删除仅改本地数组、刷新即回，属半实现，提审期不暴露）；
  //   如需恢复「置顶」：从 git 历史（v1.6.56 之前）取回 onLongPress 实现，并在 message.wxml 会话项加回 bindlongpress="onLongPress"

  // 2026-11-03(A+C·C): 卡片主体 → 订单详情; 右侧「💬」仍走 onConvTap → 聊天。
  // 无 order_id 的会话(如客服占位)回落到聊天, 避免死点。
  onCardTap(e) {
    const id = e.currentTarget.dataset.id;
    const target = this.data.orderList.find((c) => c._id === id);
    const orderId = (target && target.order_id) || '';
    if (!orderId) { this.onConvTap(e); return; }
    wx.navigateTo({
      url: `/pages-v2/order-detail/order-detail?orderId=${orderId}`,
      fail: () => wx.showToast({ title: '详情页暂不可用', icon: 'none' })
    });
  },

  onConvTap(e) {
    const id = e.currentTarget.dataset.id;
    const target = this.data.orderList.find((c) => c._id === id);
    if (!target) return;
    // 本地立即清未读数
    const orderList = this.data.orderList.map((c) => c._id === id ? Object.assign({}, c, { unread_count: 0, is_read: true }) : c);
    this.setData({ orderList });
    wx.navigateTo({
      url: `/pages-v2/chat/chat?orderId=${target.order_id || ''}`,
      fail: () => wx.showToast({ title: '跳转失败', icon: 'none' })
    });
  },

  // M2 固定入口
  onSystemTap() {
    wx.navigateTo({ url: '/pages-v2/pkg-low/notices/notices', fail: () => wx.showToast({ title: '通知页暂不可用', icon: 'none' }) });
  },
  // 「全部订单消息」入口 → 全部订单列表（与 profile.onOrderEntry 同口径，tab=all）
  onAllOrders() {
    wx.navigateTo({
      url: '/pages-v2/orders/orders?tab=all',
      fail: () => wx.showToast({ title: '跳转失败', icon: 'none' })
    });
  },
  onReserve() { require('../../utils/redline.js').reserveNotice(); }
});
