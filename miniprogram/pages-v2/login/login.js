// @VERIFIED 2026-10-13 已真机验证：微信一键登录 + openid.js 17 函数同源 + 失败计数原子化（依据：project_memory L109-111）
// PRD章节: 3.1.1 登录授权 / 1.6.1 用户类型分流 / R5 年龄红线
// 首期仅开放微信一键登录, 手机号/密码方式待上线前再接入
const redline = require('../../utils/redline.js');
const CONFIG = require('../../config/index.js');

const { callCloud } = require('../../utils/cloud.js');

Page({
  data: {
    agreeItems: [
      { key: 'user', label: '《用户服务协议》' },
      { key: 'privacy', label: '《隐私政策》' },
      { key: 'face', label: '《人脸信息处理声明》' }
    ],
    agreements: { user: false, privacy: false, face: false },
    allChecked: false,
    logging: false,
    rejected: false,
    rejectReason: '',
    age: null,
    hasEmergency: false,
    statusBarHeight: 20,
    isRedline: false
  },

  onShow() {
    this.setData({ isRedline: redline.isInRedline() });
  },
  onShareAppMessage() {
    return {
      title: '找个人帮忙',
      path: '/pages-v2/index/index'
    };
  },

  onLoad() {
    try {
      const info = wx.getWindowInfo ? wx.getWindowInfo() : wx.getSystemInfoSync();
      this.setData({ statusBarHeight: info.statusBarHeight || 20 });
    } catch (e) {}
    this.peekExistingUser();
  },

  peekExistingUser() {
    callCloud('user-login', { action: 'peek_login' }).then((r) => {
      if (!r.ok || !r.data || !r.data.found || !r.data.user) return;
      const u = r.data.user;
      this.setData({ age: u.age || null });
    });
  },

  toggleAgreement(e) {
    const key = e.currentTarget.dataset.key;
    const agreements = Object.assign({}, this.data.agreements);
    agreements[key] = !agreements[key];
    this.setData({
      agreements,
      allChecked: agreements.user && agreements.privacy && agreements.face
    });
  },

  openAgreement(e) {
    const key = e.currentTarget.dataset.key;
    if (key === 'user') {
      wx.navigateTo({ url: '/pages-v2/agreement/agreement', fail: () => wx.showToast({ title: '页面加载失败', icon: 'none' }) });
    } else if (key === 'privacy') {
      wx.navigateTo({ url: '/pages-v2/privacy/privacy', fail: () => wx.showToast({ title: '页面加载失败', icon: 'none' }) });
    } else {
      wx.showModal({
        title: '人脸信息处理声明',
        content: '我们仅在实名认证环节采集您的人脸信息，用于公安身份核验，核验后不留存原始人脸图像，详见完整声明。',
        showCancel: false,
        confirmText: '我知道了'
      });
    }
  },

  onLogin() {
    if (!this.data.allChecked || this.data.logging) return;
    this.setData({ logging: true });

    wx.showLoading({ title: '登录中…', mask: true });
    callCloud('user-login', { action: 'login' }).then((r) => {
      wx.hideLoading();
      if (!r.ok || !r.data || !r.data.user) {
        this.setData({ logging: false });
        wx.showModal({ title: '登录失败', content: r.msg || '请稍后重试', showCancel: false });
        return;
      }
      const u = r.data.user;
      // 实名闸门后移: 登录即可进首页, 实名仅在发布需求/接单等关键操作时要求
      if (u.is_realname_done) {
        wx.removeStorageSync('pending_realname');  // 后端返回已实名 → 清前端残留标记
      } else {
        wx.setStorageSync('pending_realname', true);
      }
      this.afterVerified(u);
    }).catch(() => {
      wx.hideLoading();
      this.setData({ logging: false });
      wx.showToast({ title: '网络异常', icon: 'none' });
    });
  },

  afterVerified(user) {
    // R5：年龄校验
    if (user.age && user.age < CONFIG.ADULT_AGE) {
      this.setData({
        logging: false,
        rejected: true,
        rejectReason: `您的年龄为${user.age}周岁，本平台仅向${CONFIG.ADULT_AGE}周岁及以上用户提供服务`
      });
      return;
    }
    // 评审修复(2026-10-23): 登录成功必须持久化登录态。此前只写 v2_login_ok,
    // bootstrap.isLoggedIn() 恒 false → 我的页 isGuest=true → 点登录走 partner intent → 死循环
    try { const app = getApp(); if (app && app.setLoginUser) app.setLoginUser(user); } catch (e) {}
    wx.setStorageSync('v2_login_ok', true);
    require('../../utils/report.js').report('login_success', {});
    // 访客引导链: 有 pending intent 时继续下一步(未实名→实名; 已实名→回原动作), 不再一律回首页
    try {
      const bs = require('../../utils/bootstrap.js');
      const it = bs.getOnboardIntent();
      if (it) {
        this.setData({ logging: false });
        if (!user.is_realname_done) {
          wx.showModal({
            title: '还差一步',
            content: `完成实名认证后即可${it.label || '继续操作'}。`,
            confirmText: '去实名',
            cancelText: '稍后',
            success: (res) => {
              if (res.confirm) {
                wx.navigateTo({
                  url: '/pages-v2/pkg-low/realname/realname',
                  fail: () => { bs.clearOnboardIntent(); this.askUserType(); }
                });
              } else {
                bs.clearOnboardIntent();
                this.askUserType();
              }
            }
          });
          return;
        }
        bs.resumeOnboardIntentAfterReset();
        return;
      }
    } catch (e) {}
    this.askUserType();
  },

  askUserType() {
    // 机构登录入口已取消，登录成功直接进首页
    this.setData({ logging: false });
    wx.switchTab({ url: '/pages-v2/index/index', fail: () => {} });
  },

  backReject() {
    this.setData({ rejected: false, logging: false });
  },

  onReserve() { require('../../utils/redline.js').reserveNotice(); }
});
