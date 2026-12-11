// @VERIFIED 2026-12-11 已真机验证：附近可接首进 ≤3s 出列表，不再永久骨架（v1.6.53，P3-67 修复，用户确认测试通过）
// 附近可接需求列表: 复用 home-action nearby(按发布时间倒序), 每页20条, 下拉刷新 + 触底加载更多
const { callCloud } = require('../../utils/cloud.js');
const CONFIG = require('../../config/index.js');

Page({
  data: {
    list: [],
    page: 0,           // 已加载到的页码
    pageSize: CONFIG.PAGING.nearbyLimit,
    hasMore: true,
    loading: false,
    loaded: false,
    empty: false
  },
  onShareAppMessage() {
    return {
      title: '找个人帮忙 · 附近可接',
      path: '/pages-v2/index/index'
    };
  },

  onLoad() {
    // P3-67: token 必须初始化，否则首屏响应回来时 `0 !== undefined` 恒真，被误判为过期请求丢弃 → 骨架屏永久悬挂
    this.__loadToken = 0;
    // onLoad 已拉首屏, 首次 onShow 跳过避免双拉
    this.__skipNextShow = true;
    this.loadMore();
  },

  onShow() {
    if (this.__skipNextShow) { this.__skipNextShow = false; return; }
    // 发布/编辑返回: 重置并重新拉第一页, 保证新需求出现在顶部
    this.resetLoadMore();
  },

  onReachBottom() {
    this.loadMore();
  },

  onPullDownRefresh() {
    this.resetLoadMore(() => wx.stopPullDownRefresh());
  },

  resetLoadMore(done) {
    this.__loadToken = (this.__loadToken || 0) + 1; // 刷新版本号: 丢弃在途旧请求结果, 防覆盖
    this.setData({ list: [], page: 0, hasMore: true, loaded: false, empty: false, loading: false });
    this.loadMore(done);
  },

  // 按 page 递增加载 nearby(created_at 降序), page_size 20
  loadMore(done) {
    if (this.data.loading) { if (done) done(); return; }
    if (!this.data.hasMore) { if (done) done(); return; }
    this.setData({ loading: true });
    const token = this.__loadToken || 0;
    const page = this.data.page + 1;
    callCloud('home-action', { action: 'nearby', page, page_size: this.data.pageSize }).then((r) => {
      if (token !== this.__loadToken) {
        // P3-67: 过期请求丢弃时兜底复位 loading，防止任何 token 竞态导致骨架屏悬挂
        this.setData({ loading: false });
        return;
      }
      if (r.ok && r.data) {
        const list = (this.data.list || []).concat(r.data.list || []);
        this.setData({
          list,
          page,
          hasMore: !!r.data.has_more,
          empty: list.length === 0,
          loaded: true,
          loading: false
        });
      } else {
        this.setData({ loading: false, loaded: true });
        wx.showToast({ title: r.msg || '加载失败', icon: 'none' });
      }
    }).catch(() => {
      this.setData({ loading: false, loaded: true });
      wx.showToast({ title: '网络异常,请重试', icon: 'none' });
    }).then(() => { if (done) done(); });
  },

  onMoreTap() {
    this.loadMore();
  },

  onDemandTap(e) {
    const demand = (e.detail && e.detail.demand) || {};
    if (!demand._id) {
      wx.showToast({ title: '需求数据异常', icon: 'none' });
      return;
    }
    wx.navigateTo({
      url: `/pages-v2/demand-detail/demand-detail?id=${demand._id}`,
      fail: () => wx.showToast({ title: '详情页打开失败', icon: 'none' })
    });
  }
});