// PRD章节: 2.2 需求详情 / 3.3 发布流程 / R9 场景认证校验
const redline = require('../../utils/redline.js');
const { getScene } = redline;
const CONFIG = require('../../config/index.js');
const { takeOrder } = require('../../utils/take-order.js');
const { callCloud } = require('../../utils/cloud.js');
// 2026-10-27: 定位统一收口 getLocationSafe(8s 必收敛, 超时按定位失败处理)
const { getLocationSafe } = require('../../utils/location.js');

Page({
  data: {
    demand: null,
    scene: null,
    role: 'partner',
    certified: true,   // 接单方场景签署在后端(create_from_take 强校验), 前端不灰态拦截
    recommendPartners: [],
    isOwner: false,
    loading: false,
    loadError: false,
    isRedline: false,
    // C 可运营参数（供 WXML 绑定）
    confirmTimeoutMin: CONFIG.ORDER.confirmTimeoutMin,
    loadErrMsg: '',
    // 2026-11-15 选单立项: 发布者视角的报名名单
    applicants: [],
    applicantCount: 0
  },

  onLoad(options) {
    // onLoad 已拉首屏, 首次 onShow 跳过; 之后 onShow(编辑/接单返回)静默刷新
    this.__skipNextShow = true;
    this.fetchData(options);
  },

  fetchData(options, needLoading) {
    this.__lastOptions = options || {};
    const id = options && options.id;
    if (!id) {
      this.setData({ loading: false, loadError: true });
      return;
    }
    // 轻量重取(补距离)不闪骨架屏; 首次/手动刷新 showLoading
    if (needLoading !== false) this.setData({ loading: true, loadError: false });
    const payload = { action: 'detail', demand_id: id };
    // 耍伴(非发布者)将实时定位随详情请求带给后端, 用于计算履约地址到 TA 的距离
    if (this.__viewerCoords) {
      payload.viewer_lat = this.__viewerCoords.latitude;
      payload.viewer_lng = this.__viewerCoords.longitude;
    }
    callCloud('demand-publish', payload).then((r) => {
      if (r.ok && r.data) {
        this.__renderDemand(r.data);
      } else {
        this.setData({ loading: false, loadError: true, loadErrMsg: (r.msg || r.code || '详情加载失败') });
      }
    }).catch(() => {
      this.setData({ loading: false, loadError: true, loadErrMsg: '详情加载失败' });
    });
  },

  __renderDemand(demand) {
    const scene = getScene(demand.scene_code);
    this.setData({
      demand,
      scene,
      isOwner: !!demand.is_owner,
      role: demand.is_owner ? 'user' : 'partner',
      locDisplay: demand.is_owner ? '' : this.__buildLocDisplay(demand),
      // 推荐耍伴横滑区(后端未上线/无候选时为 [], 自动隐藏)
      recommendPartners: Array.isArray(demand.recommend_partners) ? demand.recommend_partners : [],
      loading: false
    });
    // 仅耍伴(非发布者)端触发实时定位: 授权后坐标随详情请求带回, 后端据此返回履约地址到TA的距离
    if (!demand.is_owner && !this.__viewerCoords) {
      this.__collectViewerLoc(demand._id);
    }
    // 2026-11-15 选单立项: 发布者拉取报名名单
    this.__loadApplicants(demand);
    this.__scheduleOwnerWatch(demand);
  },

  // 2026-11-15 选单立项: 发布者查看报名名单(仅 select 模式且本人发布)
  __loadApplicants(demand) {
    if (!demand || !demand.is_owner || demand.match_mode !== 'select') return;
    callCloud('demand-match', { action: 'applicant_list', demand_id: demand._id }).then((r) => {
      if (r && r.ok && r.data) {
        this.setData({
          applicants: Array.isArray(r.data.list) ? r.data.list : [],
          applicantCount: r.data.applicant_count || 0
        });
      }
    }).catch(() => { /* 名单加载失败不阻断详情展示 */ });
  },

  // 2026-11-15 选单立项: 发布者确认选择某位报名耍伴(二次确认 + 防连点)
  onSelectApplicant(e) {
    const token = e.currentTarget.dataset.token;
    const name = e.currentTarget.dataset.name || '该耍伴';
    if (!token || this.__confirming) return;
    this.__confirming = true;
    wx.showModal({
      title: '确认选择',
      content: `确认选择「${name}」承接该需求？对方收到通知后需尽快接单。`,
      confirmText: '确认', // 上限 4 字符
      cancelText: '取消',
      success: (mr) => {
        if (!mr.confirm) { this.__confirming = false; return; }
        callCloud('demand-match', {
          action: 'confirm_apply', demand_id: this.data.demand._id, partner_token: token
        }).then((r) => {
          this.__confirming = false;
          if (r && r.ok) {
            wx.showToast({ title: '已确认,等待对方接单', icon: 'none', duration: 2000 });
          } else {
            const tip = {
              confirm_conflict: '该需求已确认其他耍伴',
              confirm_not_applicant: '该耍伴未报名',
              confirm_closed: '该需求已不可确认'
            }[(r && r.code) || ''];
            wx.showToast({ title: tip || '确认失败', icon: 'none' });
          }
          this.reload();
        }).catch(() => {
          this.__confirming = false;
          wx.showToast({ title: '确认失败,请稍后重试', icon: 'none' });
        });
      },
      fail: () => { this.__confirming = false; }
    });
  },

  // 耍伴实时定位(仅非发布者触发; 授权失败/拒绝/超时 → 兜底仅显示地址, 不阻断页面)
  __collectViewerLoc(id) {
    // 2026-10-27: getLocationSafe 8s 必收敛; 保持原 wgs84 坐标系
    getLocationSafe({ type: 'wgs84' }).then((loc) => {
      if (!loc.ok) return;   // 定位拒绝/不可用/超时: 保持显示履约地址, 距离留空
      if (typeof loc.latitude !== 'number' || typeof loc.longitude !== 'number') return;
      this.__viewerCoords = { latitude: loc.latitude, longitude: loc.longitude };
      // 轻量重取详情补 distanceKm, 不闪骨架屏(坐标已缓存, 后续 reload 单次请求)
      if (id && id === (this.__lastOptions && this.__lastOptions.id)) {
        this.fetchData(this.__lastOptions || {}, false);
      }
    });
  },

  // 拼展示文案:📍{地址} · 距您 X km(无定位则仅地址; 连地址也无则提示定位不可用)
  __buildLocDisplay(demand) {
    const addr = (demand && demand.address_text) || (demand.location && demand.location.name) || '';
    const dk = demand ? demand.distance_km : null;
    if (!addr) return '📍 定位不可用';
    let text = `📍${addr}`;
    if (typeof dk === 'number' && isFinite(dk)) text += ` · 距您 ${dk} km`;
    return text;
  },

  reload() { this.fetchData(this.__lastOptions || {}); },

  // 发布者端接单感知: 停留详情页期间耍伴接单 → 自动跳转确认页(用 detail_light 轮询, 不自增浏览)
  // 2026-10-28 用量治理: 5s→15s(调用量降约 67%, 接单感知延迟上限 15s)
  // 2026-12-11 配额治理: 15s→30s(云函数调用周期余量紧张, 调用量再降约 50%, 接单感知延迟上限 30s)
  // 2026-12-20 配额治理第三批(40万/月第2步): 30s→60s; 同日恢复 30s; 折中案(60万/月): 30s→10s(接单低频事件, 10s 近实时体感成本减半)
  __scheduleOwnerWatch(demand) {
    const owner = !!(demand && demand.is_owner);
    if (!owner || this.__ownerPrompted || this.__ownerPoll) return;
    this.__ownerPollLaunch = Date.now();
    // P3-73 阶段3(2026-12-27): demand watch 仅作触发器(信号式), 命中 300ms 防抖后调既有 __pollOwnerLight()
    this.__startOwnerDataWatch();
    this.__ownerTick = 0;
    const tickSec = CONFIG.POLL.demandDetail || 10;
    this.__ownerPoll = setInterval(() => {
      this.__ownerTick += 1;
      // watch 生效期间降为兜底档(默认 60s); watch 异常时自动恢复 10s 轮询链
      if (this.__ownerWatchActive) {
        const fbMod = Math.max(1, Math.round((CONFIG.WATCH.fallbackPollSec || 60) / tickSec));
        if (this.__ownerTick % fbMod !== 1) return;
      }
      this.__pollOwnerLight();
    }, tickSec * 1000); // 2026-12-20 轮询档位后台化(重启生效)
    this.__pollOwnerLight();
  },
  __pollOwnerLight() {
    if (this.__ownerPrompted) return;
    const id = this.__lastOptions && this.__lastOptions.id;
    if (!id) return;
    callCloud('demand-publish', { action: 'detail_light', demand_id: id }).then((r) => {
      const d = (r.ok && r.data) || null;
      if (!d || !d.is_owner) { this.stopOwnerPoll(); return; }
      if (d.status && d.status !== 'matching') {
        this.stopOwnerPoll();
        // 2026-10-30: 仅订单处于 S2(已支付待履约/四确认)才提示"去确认"; 订单已推进到 S3 及以后时
        // 弹「已有人接单, 是否前往核对确认」属过期提示, 且每次重进详情页都会再弹一次
        if (d.order_id && d.order_status === 'S2' && !this.__ownerPrompted) {
          // 2026-10-30: 持久化幂等锚 —— 内存标记随页面销毁失效, 重进详情页会再弹一次(§34)
          let onceDone = false;
          try { onceDone = !!wx.getStorageSync('once:owner_prompt:' + id); } catch (e) {}
          if (onceDone) return;
          try { wx.setStorageSync('once:owner_prompt:' + id, 1); } catch (e) {}
          this.__ownerPrompted = true;
          wx.showModal({
            title: '👥 已有人接单',
            content: '耍伴已接单并发起确认，是否前往核对确认？',
            confirmText: '去确认',
            cancelText: '稍后',
            confirmColor: '#07C160',
            success: (res) => {
              if (res.confirm) {
                wx.redirectTo({
                  url: `/pages-v2/chat/chat?orderId=${d.order_id}`,
                  fail: () => { this.__ownerPrompted = false; }
                });
              }
              // 点"稍后": 停轮询, 留在详情页, 不反复弹; 需求发布者之后可从订单/消息进入
            },
            fail: () => { this.__ownerPrompted = false; }
          });
        }
      } else if (this.__ownerPollLaunch && Date.now() - this.__ownerPollLaunch > 90000) {
        this.stopOwnerPoll();
      }
    }).catch(() => {});
  },
  stopOwnerPoll() {
    if (this.__ownerPoll) { clearInterval(this.__ownerPoll); this.__ownerPoll = null; }
    this.__stopOwnerDataWatch();
  },
  // ───────── P3-73 阶段3(2026-12-27): 需求详情 watch(信号式, 仅发布者视角) ─────────
  // 安全规则: demand read = doc.creator_openid == auth.openid(2026-12-27 控制台已生效), 查询用 '{openid}' 占位
  // 信号式: 不消费推送文档内容(仅作触发器), 状态/订单号仍由既有 detail_light 云函数下发
  __stopOwnerDataWatch() {
    this.__ownerWatchActive = false;
    if (this.__ownerDebounce) { clearTimeout(this.__ownerDebounce); this.__ownerDebounce = null; }
    if (this.__ownerWatcher) {
      try { this.__ownerWatcher.close(); } catch (e) { console.warn('[demand-detail] watch close fail', e && e.message); }
      this.__ownerWatcher = null;
    }
  },
  __startOwnerDataWatch() {
    const w = CONFIG.WATCH;
    if (!w || (w.demandEnabled !== 1 && w.demandEnabled !== true) || this.__ownerWatcher) return;
    const id = this.__lastOptions && this.__lastOptions.id;
    if (!id) return;
    try {
      const db = wx.cloud.database();
      const _ = db.command;
      this.__ownerWatcher = db.collection('demand')
        .where(_.and([{ _id: id }, { creator_openid: '{openid}' }]))
        .limit(1)
        .watch({
          onChange: (snap) => {
            if (!snap) return;
            if (snap.type === 'init') { this.__ownerWatchActive = true; return; }
            if (this.__ownerDebounce) clearTimeout(this.__ownerDebounce);
            this.__ownerDebounce = setTimeout(() => this.__pollOwnerLight(), 300);
          },
          onError: (err) => {
            // 兜底: watch 异常 → 关闭 watcher, 下一 tick 自动恢复 10s 轮询链
            console.warn('[demand-detail] watch error, fallback to poll', (err && (err.message || err)) || '');
            this.__stopOwnerDataWatch();
          }
        });
    } catch (e) {
      console.warn('[demand-detail] watch start fail, fallback to poll', e && e.message);
      this.__stopOwnerDataWatch();
    }
  },

  onShareAppMessage() {
    const d = this.data.demand || {};
    const scene = this.data.scene || {};
    const title = d.title || d.remark || d.project_name || (scene.name ? `${scene.name}帮忙需求` : '找个人帮忙');
    const id = d._id || (this.__lastOptions && this.__lastOptions.id) || '';
    return {
      title: String(title).slice(0, CONFIG.SHARE.titleMax),
      path: `/pages-v2/demand-detail/demand-detail?id=${id}`,
      imageUrl: ''
    };
  },

  onShow() {
    this.setData({ isRedline: redline.isInRedline() });
    // 编辑需求/其他页返回时刷新详情(P1-o: 原 onShow 不刷数据导致编辑后看到旧内容)
    if (this.__skipNextShow) { this.__skipNextShow = false; return; }
    this.reload();
  },

  onHide() { this.stopOwnerPoll(); },
  onUnload() { this.stopOwnerPoll(); },

  onGrab(e) {
    if (this.data.isRedline) {
      wx.showToast({ title: `夜间${redline.DISPLAY_CLOSE}-${CONFIG.TIME_REDLINE.open}暂停接单`, icon: 'none' });
      return;
    }
    const demand = this.data.demand;
    if (!demand) return;
    // 2026-11-05: 双保险——已接单/已被接的需求不再走接单链路(按钮已按状态隐藏, 防旧包或异常状态)
    if (demand.taken || demand.taken_by_me) {
      wx.showToast({ title: '该需求已被接单', icon: 'none' });
      return;
    }
    // 直接进接单链路: 免责声明 modal(同意并接单) → 定位 → 建单
    // 不用 bottom-sheet 二次确认(真机渲染不可靠, 与免责声明根治同一方案)
    takeOrder(demand, {
      // 2026-11-15 选单立项: 报名成功后刷新详情(按钮切到「已报名」态)
      onApplied: () => this.reload(),
      onSuccess: (data) => {
        // 2026-11-05: 接单成功即失效首页/广场 SWR 列表缓存(否则 10 分钟内仍把已接单需求显示为可接单)
        try {
          wx.removeStorageSync('swr_home_square_v1');
          wx.removeStorageSync('swr_square_page_v1');
        } catch (e) {}
        // 导航先行、反馈后置: toast 放 success 回调, 消灭「toast+导航」竞态(灰度基础库回归过)
        wx.redirectTo({
          url: `/pages-v2/chat/chat?orderId=${data.order_id}`,
          success: () => wx.showToast({ title: '接单成功,已进入待确认(S1)', icon: 'success', duration: 1500 }),
          fail: (err) => {
            console.error('[onGrab] redirectTo chat fail:', err && err.errMsg);
            wx.showToast({ title: '聊天页打开失败,请从「消息」进入', icon: 'none', duration: 2500 });
          }
        });
      },
      onError: (r) => {
        // 需求已被抢/过期 → 刷新详情同步状态
        if (r && (r.code === 'order_demand_closed' || r.code === 'order_demand_expired')) {
          this.reload();
        }
      }
    });
  },

  // 2026-11-05: 本人已接单时的提示(详情接口不返回 order_id, 故引导到消息中心进入订单)
  onTakenHint() {
    wx.showToast({ title: '已接单，请到消息中心', icon: 'none' });
  },

  onEdit() {
    // 只有 matching(待匹配) 状态可编辑, 进入 publish 页 edit 模式
    const s = this.data.demand && this.data.demand.status;
    if (s !== 'matching') {
      wx.showModal({
        title: '当前状态不可编辑',
        content: '仅待匹配状态的需求可编辑',
        showCancel: false
      });
      return;
    }
    wx.navigateTo({
      url: `/pages-v2/publish/publish?mode=edit&demand_id=${this.data.demand._id}`,
      fail: () => wx.showToast({ title: '修改功能暂不可用', icon: 'none' })
    });
  },

  onCancel() {
    wx.showModal({
      title: '取消需求',
      content: '取消后需求将下架，确定取消吗？',
      confirmColor: '#fa5151',
      success: (res) => {
        if (res.confirm) {
          callCloud('demand-publish', { action: 'cancel', demand_id: this.data.demand._id }).then((rr) => {
            if (rr.ok) {
              wx.showToast({ title: '需求已取消', icon: 'none' });
              setTimeout(() => wx.navigateBack({ fail: () => wx.redirectTo({ url: '/pages-v2/square/square', fail: () => wx.showToast({ title: '需求已取消', icon: 'none' }) }) }), 800);
            } else {
              wx.showToast({ title: rr.msg || '取消失败', icon: 'none' });
            }
          }).catch(() => wx.showToast({ title: '网络异常', icon: 'none' }));
        }
      }
    });
  },

  onPartnerTap(e) {
    const p = (e.detail && e.detail.partner) || {};
    const openid = p.openid;
    if (!openid) {
      wx.showToast({ title: '耍伴数据异常', icon: 'none' });
      return;
    }
    wx.navigateTo({
      url: `/pages-v2/partner-detail/partner-detail?partnerOpenid=${openid}`,
      fail: () => wx.showToast({ title: '耍伴详情打开失败', icon: 'none' })
    });
  },

  // 2026-11-24: 发布者点击报名耍伴信息区 → 进耍伴详情(openid 由 demand-match.applicant_list 下发; 选择TA 按钮用 catchtap 防冒泡误跳)
  onApplicantTap(e) {
    const openid = e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.openid;
    if (!openid) {
      wx.showToast({ title: '耍伴数据异常', icon: 'none' });
      return;
    }
    wx.navigateTo({
      url: `/pages-v2/partner-detail/partner-detail?partnerOpenid=${openid}`,
      fail: () => wx.showToast({ title: '耍伴详情打开失败', icon: 'none' })
    });
  },
  // 卡片「查看更多动态」→ 该耍伴动态流(author 模式)
  onBlogMore(e) {
    const openid = (e.detail && e.detail.partner && e.detail.partner.openid) || '';
    if (!openid) return;
    wx.navigateTo({
      url: `/pages-v2/blog/blog?scope=author&authorOpenid=${openid}`,
      fail: () => wx.showToast({ title: '动态页暂不可用', icon: 'none' })
    });
  },
  onReserve() { require('../../utils/redline.js').reserveNotice(); }
});
