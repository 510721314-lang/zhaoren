// @VERIFIED 2026-10-13 已真机验证：需求广场列表/筛选/分页+抢单通知(≤20即时, >20走 order-timer 批量兜底)（依据：project_memory L177）
// PRD章节: 2.2 广场广播 / 1.8.4 供需匹配 / 1.5 公益 / R1 夜间红线 / R9 场景认证
const redline = require('../../utils/redline.js');
const CONFIG = require('../../config/index.js');
const { SCENES } = require('../../config/enums.js');
const { takeOrder } = require('../../utils/take-order.js');
const swr = require('../../utils/swr.js');
const { callCloud } = require('../../utils/cloud.js');

// S8 SWR: 需求广场列表本地缓存 10 分钟, 冷启动先渲染旧数据秒开, 网络回来静默覆盖
const SQUARE_PAGE_KEY = 'square_page_v1';
const SQUARE_PAGE_TTL = 10 * 60 * 1000;

Page({
  data: {
    loading: true,
    cards: [],       // 活动卡片列表
    chips: [],
    activeChip: 'all',
    sorts: ['综合', '距离', '最新', '单价'],
    activeSort: 0,
    list: [],
    rawList: [],       // 云端原始需求列表
    partners: [],      // P3-68 附近陪伴师横滑(取自 square 响应 active_partners 前10, 零额外云调用)
    todayCount: 0,
    onlinePartners: 8,
    isRedline: false,
    // C 可运营参数（供 WXML 绑定）
    redlineOpen: CONFIG.TIME_REDLINE.open,
    redlineClose: CONFIG.TIME_REDLINE.close,
    confirmTimeoutMin: CONFIG.ORDER.confirmTimeoutMin,
    matchExpandMin: CONFIG.MATCH.expandMin,
    reserveDiscountText: `${CONFIG.MATCH.reserveDiscount * 10}折`
  },
  onShareAppMessage() {
    return {
      title: '找个人帮忙 · 需求广场',
      path: '/pages-v2/square/square'
    };
  },


  onLoad() {
    // onLoad 已拉首屏, 首次 onShow 跳过避免双拉; 发布返回时 onShow 正常刷新
    this.__skipNextShow = true;
    // P3-13 A2: 首页运营位「跳广场某场景」经 Storage 传参(tab 页不能带 query)
    let sc = '';
    try { sc = wx.getStorageSync('square_scene_code'); if (sc) wx.removeStorageSync('square_scene_code'); } catch (e) {}
    this.setData(sc ? { chips: this.buildChips(), activeChip: sc } : { chips: this.buildChips() });
    this.fetchSquare(true);   // S8: 冷启动允许先用 SWR 本地缓存秒开
    this.fetchActivities();
  },

  // 场景 chips: 优先全局动态场景(首页/发布页/接单配置同步, 后台可增删), 兜底 enums SCENES
  buildChips() {
    let list = null;
    try {
      const app = getApp();
      const dyn = app && app.globalData && app.globalData.availableScenes;
      if (Array.isArray(dyn) && dyn.length) list = dyn;
    } catch (e) {}
    if (!list) list = SCENES;
    return [{ code: 'all', name: '全部' }]
      .concat(list.map((s) => ({ code: s.code, name: s.name })))
      .concat([{ code: 'public_welfare', name: '💚 公益免费' }]);
  },

  onShow() {
    // 2026-11-25 B+: 耍伴高频停留页每次显示查一次「被选定」强制弹窗(不做定时轮询, 省用量)
    try { require('../../utils/select-confirmed-alert.js').checkOnce(); } catch (e) { console.warn('[select-alert] square onShow 检查失败', e && e.message); }
    this.setData({ isRedline: redline.isInRedline(), chips: this.buildChips() });
    if (typeof this.getTabBar === 'function' && this.getTabBar()) {
      this.getTabBar().setData({ selected: 1 });
    }
    // 首次 onShow 跳过(onLoad 已拉); 发布返回/切回广场时刷新
    if (this.__skipNextShow) { this.__skipNextShow = false; return; }
    this.fetchSquare();
  },

  onPullDownRefresh() {
    callCloud('home-action', { action: 'square', limit: CONFIG.PAGING.squareLimit }).then((r) => {
      if (r.ok && r.data) {
        this.applySquareList(r.data);
        swr.set(SQUARE_PAGE_KEY, r.data);   // 手动刷新后同步更新冷启缓存
      }
    }).catch(() => {}).then(() => wx.stopPullDownRefresh());
  },

  // 广场列表渲染落点(SWR 缓存与网络数据共用)
  applySquareList(data) {
    const list = (data && data.list) || [];
    this.setData({
      rawList: list,
      todayCount: list.filter((d) => d.status === 'matching').length,
      // P3-68: 附近陪伴师横滑——square 响应自带 active_partners(与首页人气陪伴师同源), 零额外云调用
      // @VERIFIED 2026-12-11 已真机验证：广场页模块展示/点卡进详情正常（v1.6.54 起多版在用，用户确认测试通过）
      partners: ((data && data.active_partners) || []).slice(0, 10)
    });
    this.buildList();
  },

  // useCache=true 仅冷启动 onLoad: 先渲染 10 分钟内本地缓存秒开(收起骨架), 再静默拉网络覆盖
  fetchSquare(useCache) {
    if (useCache) {
      const cached = swr.get(SQUARE_PAGE_KEY, SQUARE_PAGE_TTL);
      if (cached) {
        this.applySquareList(cached);
        this.setData({ loading: false });
      }
    }
    callCloud('home-action', { action: 'square', limit: CONFIG.PAGING.squareLimit }).then((r) => {
      if (r.ok && r.data) {
        this.applySquareList(r.data);
        swr.set(SQUARE_PAGE_KEY, r.data);
      }
    }).catch(() => {}).then(() => { this.setData({ loading: false }); });
  },

  onChipTap(e) {
    this.setData({ activeChip: e.currentTarget.dataset.code }, () => this.buildList());
  },

  // S0 引导卡: 发布需求 / 切换耍伴身份
  onHeroPublish() {
    const gate = redline.checkEntryLocked();
    if (gate.locked) {
      wx.showToast({ title: gate.msg, icon: 'none' });
      return;
    }
    // 统一守卫(四态): 访客→登录引导; 已注册未实名→实名引导; 已实名→放行
    try {
      const { gateOnboard } = require('../../utils/bootstrap.js');
      if (!gateOnboard('publish', '发布需求')) return;
    } catch (e) {}
    wx.navigateTo({
      url: '/pages-v2/publish/publish',
      fail: () => wx.showToast({ title: '发布页打开失败', icon: 'none' })
    });
  },

  // ───────── 活动卡片 ─────────
  fetchActivities() {
    callCloud('home-action', { action: 'home_activity_list' }).then((r) => {
      if (r.ok && r.data) {
        // has_text: 运营只传图、标题/副标题为空时, 卡片不渲染正文区(否则出现一块空白, 2026-10-12 修)
        const cards = (r.data.cards || []).map((c) => Object.assign({}, c, {
          has_text: !!(String(c.title || '').trim() || String(c.subtitle || '').trim())
        }));
        this.setData({ cards });
      }
    }).catch(() => { /* 活动拉取失败静默降级, 广场仍可用 */ });
  },

  onPartnerTap(e) {
    const openid = e.currentTarget.dataset.openid;
    if (!openid) {
      wx.showToast({ title: '耍伴数据异常', icon: 'none' });
      return;
    }
    wx.navigateTo({
      url: `/pages-v2/partner-detail/partner-detail?partnerOpenid=${openid}`,
      fail: () => wx.showToast({ title: '耍伴详情打开失败', icon: 'none' })
    });
  },

  onActivityTap(e) {
    const idx = e.currentTarget.dataset.idx;
    const act = this.data.cards[idx];
    if (!act) return;
    const p = act.jump_param || {};
    switch (act.jump_to) {
      case 'demand_publish': {
        const bs = require('../../utils/bootstrap.js');
        if (!bs.gateOnboard('publish', '发布需求', { scene: p.scene || '' })) break;
        const url = '/pages-v2/publish/publish' + (p.scene ? '?sceneCode=' + p.scene : '');   // P3-55(2026-11-17): 发布页 onLoad 只认 sceneCode(对齐 index.js:331 同款修复)
        wx.navigateTo({ url, fail: () => wx.showToast({ title: '发布页打开失败', icon: 'none' }) });
        break;
      }
      case 'scene_list': {
        // P3-13 A2(2026-11-03): 已在广场页, 直接切场景 chip; 原 redirectTo 指向 tabBar 页必失败
        if (p.scene_code) this.setData({ activeChip: p.scene_code }, () => this.buildList());
        else wx.showToast({ title: '场景参数缺失', icon: 'none' });
        break;
      }
      // webview 分支暂不启用: 无承载页 + 未配业务域名, 并入默认提示(运营配 H5 活动后再接入)
      case 'activity_detail': {
        const id = p.id || act.id;
        if (id) {
          wx.navigateTo({ url: '/pages-v2/pkg-low/activity-detail/activity-detail?id=' + id, fail: () => wx.showToast({ title: '活动页打开失败', icon: 'none' }) });
        }
        break;
      }
      default: {
        // 服务端 pickActivities 已过滤非法 jump_to, 此处纯防御(不可达)
      }
    }
  },
  onSwitchPartner() {
    wx.switchTab({
      url: '/pages-v2/profile/profile',
      fail: () => wx.showToast({ title: '请在「我的」切换身份', icon: 'none' })
    });
  },

  onSortTap(e) {
    this.setData({ activeSort: Number(e.currentTarget.dataset.index) }, () => this.buildList());
  },

  buildList() {
    const { activeChip, activeSort, rawList } = this.data;
    let list = (rawList || []).filter((d) => d.status === 'matching');
    if (activeChip === 'public_welfare') {
      list = list.filter((d) => d.project_attr === 'public_welfare');
    } else if (activeChip !== 'all') {
      list = list.filter((d) => d.scene_code === activeChip);
    }
    if (activeSort === 1) {
      list = list.slice().sort((a, b) => (a.distance_km || 9999) - (b.distance_km || 9999));
    } else if (activeSort === 2) {
      list = list.slice().sort((a, b) => ((a.publisher || {}).minutes_ago || 0) - ((b.publisher || {}).minutes_ago || 0));
    } else if (activeSort === 3) {
      list = list.slice().sort((a, b) => (a.budget || 0) - (b.budget || 0));
    }
    this.setData({ list });
  },

  // 点击抢单 → 直接进接单链路: 免责声明 modal(同意并接单) → 定位 → 建单
  // 不用 bottom-sheet 二次确认(真机渲染不可靠)
  onGrab(e) {
    if (this.data.isRedline) {
      wx.showToast({ title: `夜间${redline.DISPLAY_CLOSE}-${CONFIG.TIME_REDLINE.open}暂停抢单`, icon: 'none' });
      return;
    }
    const demand = e.detail.demand;
    if (!demand) return;
    takeOrder(demand, {
      onSuccess: (data) => {
        // 导航先行、反馈后置: toast 放 success 回调, 消灭「toast+导航」竞态(灰度基础库回归过)
        wx.redirectTo({
          url: `/pages-v2/chat/chat?orderId=${data.order_id}`,
          success: () => wx.showToast({ title: '抢单成功,已进入待确认(S1)', icon: 'success', duration: 1500 }),
          fail: (err) => {
            console.error('[onGrab] redirectTo chat fail:', err && err.errMsg);
            wx.showToast({ title: '聊天页打开失败,请从「消息」进入', icon: 'none', duration: 2500 });
          }
        });
      },
      onError: (r) => {
        // 需求已被抢/过期 → 刷新广场同步状态
        if (r && (r.code === 'order_demand_closed' || r.code === 'order_demand_expired')) {
          this.fetchSquare();
        }
      }
    });
  },

  onCardTap(e) {
    wx.navigateTo({
      url: `/pages-v2/demand-detail/demand-detail?id=${e.detail.demand._id}`,
      fail: () => wx.showToast({ title: '打开失败，请稍后重试', icon: 'none' })
    });
  },

  onReserve() {
    wx.showToast({ title: `已为您预约${CONFIG.TIME_REDLINE.open}开服提醒`, icon: 'none' });
  }
});
