// PRD章节: 3.5.1 费用与支付 / 3.7 保险
// P0-3: 接云端 payment-mock —— cashier_info(收银台摘要) + mock_pay(支付,S0→S2)
// 红线: 金额一律"分"整数,前端只做展示换算; 支付资格/状态/幂等全部由后端裁决
const redline = require('../../utils/redline.js');
const CONFIG = require('../../config/index.js');

const { callCloud } = require('../../utils/cloud.js');

function pad(n) { return n < 10 ? '0' + n : '' + n; }

Page({
  data: {
    order: null,
    scene: null,
    // 金额：分 → 元(仅展示)
    serviceFee: '0.00',    // 服务费 = 应付总额(保险0元平台承担,AA不入支付)
    insuranceFee: '0.00',  // 保险费 = 0（平台承担）
    aaFeeText: '线下自理',  // AA不进入支付
    totalFee: '0.00',       // 合计
    totalFen: 0,
    unitPriceYuan: '0.00',  // 单价(分/小时 → 元/小时)
    needAaPromise: false,   // 非 0-50 元档需勾选承诺书(后端强制)
    aaChecked: false,
    paying: false,
    loading: false,
    loadError: false,
    loadErrorMsg: '',
    isRedline: false,
    // C 可运营参数（供 WXML 绑定）
    arriveDays: CONFIG.WITHDRAW.arriveDays
  },

  fetchData(options) {
    const orderId = (options && options.orderId) || this.__orderId || '';
    if (!/^[a-f0-9]{32}$/i.test(orderId)) {
      this.setData({ loading: false, loadError: true, loadErrorMsg: '缺少有效订单 ID,请从正确入口进入' });
      return;
    }
    this.__orderId = orderId;
    this.setData({ loading: true, loadError: false });
    // 兜底: 云调用 8s 未落定则转入错误态+重试, 避免卡死在永恒空白骨架
    this.__cashTimer && clearTimeout(this.__cashTimer);
    this.__cashTimer = setTimeout(() => {
      console.error('[pay-cashier-debug] cashier_info timeout(8s)');
      this.setData({ loading: false, loadError: true, loadErrorMsg: '支付页加载超时,请点击重试' });
    }, 8000);
    callCloud('payment-mock', { action: 'cashier_info', order_id: orderId }).then((r) => {
      clearTimeout(this.__cashTimer);
      if (!r.ok) {
        this.setData({ loading: false, loadError: true, loadErrorMsg: r.msg || '加载失败' });
        return;
      }
      const d = r.data;
      const st = Number(d.start_time) || 0;
      const dt = st ? new Date(st) : null;
      const hours = d.duration_h || 1;
      const totalFen = d.total_fen || 0;
      this.setData({
        loading: false,
        // 2026-11-10 修复: 本地 8s 超时可能先置 loadError=true, 而云调用上限 12s;
        // 成功分支必须复位, 否则 8~12s 才返回时会话已拿到订单却仍显示「加载超时」
        loadError: false,
        order: {
          order_no: d.order_no,
          status: d.status,
          service_date: dt ? `${dt.getFullYear()}-${pad(dt.getMonth() + 1)}-${pad(dt.getDate())}` : '',
          service_time: dt ? `${pad(dt.getHours())}:${pad(dt.getMinutes())}` : '',
          location: d.location || {},
          duration_hours: hours
        },
        scene: { code: d.scene_code },
        sceneContentText: (d.content_options || []).join('/'),
        serviceFee: (totalFen / 100).toFixed(2),
        unitPriceYuan: (totalFen / hours / 100).toFixed(2),
        isFixedPricing: d.pricing_type === 'fixed',
        totalFee: (totalFen / 100).toFixed(2),
        totalFen: totalFen,
        needAaPromise: !!d.need_aa_promise,
        aaChecked: false
      });
    }).catch((e) => {
      clearTimeout(this.__cashTimer);
      console.error('[pay-cashier-debug] cashier_info rejected', e);
      this.setData({ loading: false, loadError: true, loadErrorMsg: '网络异常,请重试' });
    });
  },
  onShareAppMessage() {
    return {
      title: '找个人帮忙',
      path: '/pages-v2/index/index'
    };
  },


  onLoad(options) {
    // P3-02: onLoad 已拉首屏, 首次 onShow 跳过避免双拉
    this.__skipNextShow = true;
    this.fetchData(options);
  },

  onUnload() {
    this.__cashTimer && clearTimeout(this.__cashTimer);
  },

  reload() {
    this.fetchData({});
  },

  onShow() {
    this.setData({ isRedline: redline.isInRedline() });
    // P3-02: 从后台/其他页返回时刷新收银台, 避免订单已取消/超时仍显示可支付
    if (this.__skipNextShow) { this.__skipNextShow = false; return; }
    this.reload();
  },

  toggleAa() {
    this.setData({ aaChecked: !this.data.aaChecked });
  },

  onPay() {
    if (this.data.paying) return;
    const order = this.data.order;
    if (!order) return;
    if (order.status !== 'S0') {
      wx.showToast({ title: '订单当前状态不可支付', icon: 'none' });
      return;
    }
    if (this.data.needAaPromise && !this.data.aaChecked) {
      wx.showToast({ title: '请先勾选AA承诺书', icon: 'none' });
      return;
    }
    // 支付二次确认: 中性文案(提审合规, 不出现"内测/模拟"字样)
    wx.showModal({
      title: '确认下单',
      content: `合计 ¥${this.data.totalFee} · 确认后进入支付流程, 订单生效`,
      confirmText: '确认支付',
      cancelText: '再想想',
      success: (res) => {
        if (!res.confirm) return;
        this._doPay();
      }
    });
  },

  _doPay() {
    if (this.data.paying) return; // 重入锁: 防连点/重复提交
    this.setData({ paying: true });
    wx.showLoading({ title: '支付中…', mask: true });
    callCloud('payment-mock', {
      action: 'mock_pay',
      order_id: this.__orderId,
      aa_promise_checked: !!this.data.aaChecked
    }).then((r) => {
      wx.hideLoading();
      if (!r.ok) {
        this.setData({ paying: false });
        wx.showModal({ title: '支付失败', content: r.msg || '请稍后重试', showCancel: false });
        return;
      }
      require('../../utils/report.js').report('order_pay', { order_id: this.__orderId, amount_fen: (r.data && r.data.total_fen) || 0 });
      // 导航先行、反馈后置: 支付成功直接引导进入履约界面(订单详情页), toast 放 success 回调
      wx.redirectTo({
        url: `/pages-v2/order-detail/order-detail?orderId=${this.__orderId}`,
        success: () => wx.showToast({ title: '支付成功，进入履约', icon: 'success', duration: 1800 }),
        fail: (err) => {
          console.error('[pay] redirectTo order-detail fail:', err && err.errMsg);
          // 兜底: 返回上一页, 仍提示支付成功
          wx.navigateBack({ fail: () => {} });
          wx.showToast({ title: '支付成功', icon: 'success', duration: 1800 });
        }
      });
    }).catch(() => {
      wx.hideLoading();
      this.setData({ paying: false });
      wx.showToast({ title: '网络异常,请重试', icon: 'none' });
    });
  },

  openAgreement() {
    wx.navigateTo({ url: '/pages-v2/agreement/agreement', fail: () => wx.showToast({ title: '页面加载失败', icon: 'none' }) });
  },
  onReserve() { require('../../utils/redline.js').reserveNotice(); }
});
