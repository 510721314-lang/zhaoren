// pages-v2/service/service · 服务项目浏览（SOP 卡片列表）
// 数据源：home-action.service_list（只读，不下发 sop_content）；点击卡片进分包 service-detail 看 SOP
const { callCloud } = require('../../utils/cloud.js');
const { SCENES } = require('../../config/enums.js');

Page({
  data: {
    loading: true,
    list: [],
    chips: [],
    activeChip: 'all',
    searchKey: '',   // 搜索关键词（前端过滤已加载 list，不动后端）
    searchPhStyle: '' // 搜索框 placeholder 样式（按深浅色动态计算，规避 var() 在 placeholder 兼容问题）
  },

  // 场景筛选：优先全局动态场景（与广场/发布页同源），兜底 enums SCENES；补 icon/color 供宫格渲染
  buildChips() {
    let list = null;
    const app = (typeof getApp === 'function') ? getApp() : null;
    const dyn = app && app.globalData && app.globalData.availableScenes;
    if (Array.isArray(dyn) && dyn.length) list = dyn;
    if (!list) list = SCENES;
    return [{ code: 'all', name: '全部', icon: '🗂️', color: '#F0F0F0' }]
      .concat(list.map((s) => {
        // 动态源可能缺 icon/color，按 code 与 SCENES 合并兜底
        const base = SCENES.find((x) => x.code === s.code) || {};
        return {
          code: s.code,
          name: s.name,
          icon: s.icon || base.icon || '🛎️',
          color: s.color || base.color || '#F0F0F0'
        };
      }));
  },

  onLoad() {
    // onLoad 已拉首屏，首次 onShow 跳过避免双拉
    this.__skipNextShow = true;
    this.setData({ chips: this.buildChips(), searchPhStyle: this.getSearchPhStyle() });
    this.fetchList();
  },

  onShow() {
    // 深浅色切换后重进页面时刷新 placeholder 颜色
    this.setData({ searchPhStyle: this.getSearchPhStyle() });
    // tabBar 索引：0首页 1广场 2服务 3消息 4我的
    if (typeof this.getTabBar === 'function' && this.getTabBar()) {
      this.getTabBar().setData({ selected: 2 });
    }
    if (this.__skipNextShow) { this.__skipNextShow = false; return; }
    // P3-17: 返回页面时刷新列表(原死分支导致不刷新)
    this.fetchList(this.data.activeChip);
  },

  onPullDownRefresh() {
    this.fetchList(this.data.activeChip).then(() => wx.stopPullDownRefresh());
  },

  fetchList(sceneCode) {
    this.setData({ loading: true });
    // 2026-12-06 修复: 请求序号, 快速切分类/onShow 刷新并发时丢弃过期响应, 防旧分类覆盖新分类
    const token = (this._fetchToken || 0) + 1;
    this._fetchToken = token;
    const data = { action: 'service_list' };
    if (sceneCode && sceneCode !== 'all') data.scene_code = sceneCode;
    return callCloud('home-action', data)
      .then((r) => {
        if (token !== this._fetchToken) return;
        if (r && r.ok && r.data) {
          this.setData({ list: r.data.list || [], loadError: false });
        } else {
          // 2026-12-06 修复: 失败不落空列表, 标记 loadError 供 wxml 区分"加载失败"与"暂无服务"
          this.setData({ loadError: true });
          if (r && r.msg) wx.showToast({ title: r.msg, icon: 'none' });
        }
      })
      .catch(() => {
        if (token !== this._fetchToken) return;
        this.setData({ loadError: true });
      })
      .then(() => {
        if (token !== this._fetchToken) return;
        this.setData({ loading: false });
      });
  },

  onChipTap(e) {
    const code = e.currentTarget.dataset.code;
    if (code === this.data.activeChip) return;
    this.setData({ activeChip: code });
    this.fetchList(code);
  },

  // 2026-12-06: 错误态重试
  onRetry() {
    this.fetchList(this.data.activeChip);
  },

  // 搜索：前端模糊过滤当前已加载 list（name/brief/scene_code），零后端改动
  onSearchInput(e) {
    this.setData({ searchKey: (e.detail.value || '').trim() });
  },

  // placeholder 颜色：小程序 placeholder 对 var() CSS 变量兼容不稳，用 placeholder-style 写死色值 + 按 theme 适配
  getSearchPhStyle() {
    const sys = (typeof wx.getWindowInfo === 'function') ? wx.getWindowInfo() : wx.getSystemInfoSync();
    return (sys && sys.theme === 'dark') ? 'color:#9097A0;' : 'color:#9aa0a6;';
  },

  onCardTap(e) {
    const id = e.currentTarget.dataset.id;
    if (!id) return;
    wx.navigateTo({
      url: `/pages-v2/pkg-low/service-detail/service-detail?id=${id}`,
      fail: () => wx.showToast({ title: '跳转失败', icon: 'none' })
    });
  }
});
