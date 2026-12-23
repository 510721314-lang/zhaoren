// miniprogram/utils/order-poll.js · 订单详情「定时器/通知轮询」服务模块
// 拆分阶段2c(2026-10-16): 原 order-detail.js 方法逐字迁出(用户书面批准, 方案 §8.2 前置3); 接收 page
// 设计: 只搬不改逻辑; 禁 getApp()/globalData(方案 §5.8); 页面 order-detail.js 留同名薄代理, 全部调用点零改
// 迁出源: order-detail.js clearTimers(现 L371) / startTipPoll(现 L380) / stopTipPoll(现 L434) / onTipNoticeTap(现 L439) / startCountdown(现 L446) / fetchTipList(现 L466)
// 注: __fmtNoticeTime 为纯格式化, 按用户裁定移 utils/order-view.js(导出 fmtNoticeTime), 本模块 require 复用
// @VERIFIED 2026-12-13 已真机验证：加时申请 extend_apply 主动弹窗（v1.6.64 hourly 对照，见 REGISTRY #316）

const { callCloud } = require('./cloud.js');
const { ORDER_STATUS } = require('../config/enums.js');
const { fmtNoticeTime } = require('./order-view.js');
const CONFIG = require('../config/index.js');   // 2026-12-20: 轮询档位后台化(POLL.orderDetail)
const once = require('./once-anchor.js');
const { notify } = require('./alert-feedback.js'); // 2026-11-22: 统一震动+提示音

// 迁自 order-detail.js clearTimers(定时器清理; 不依赖 wx, 仅 page 实例属性)
function clearTimers(page) {
  if (page._timer) { clearInterval(page._timer); page._timer = null; }
  if (page._tipTimer) { clearInterval(page._tipTimer); page._tipTimer = null; }
  if (page._cancelNavTimer) { clearTimeout(page._cancelNavTimer); page._cancelNavTimer = null; } // 2026-12-06: 取消后延时返回句柄
  // P3-39(2026-11-13 用户 §2 书面批准): 操作互斥租约(utils/order-modal.js 写入)。
  //   离页/隐藏必须连锁一起放: 只清定时器会让 _acting 永久为 true, 返回页面后所有操作按钮静默失效。
  if (page.__actingTimer) { clearTimeout(page.__actingTimer); page.__actingTimer = null; }
  page._acting = false;
}

// P2-02(2026-12-03): 仅清定时器, 不释放操作互斥锁 _acting。
//   供 startCountdown 等刷新路径调用——静默刷新/onShow 不应释放在途写操作锁;
//   离页/隐藏仍走 clearTimers(放锁), 维持 P3-39 行为不变。
function clearTimersOnly(page) {
  if (page._timer) { clearInterval(page._timer); page._timer = null; }
  if (page._tipTimer) { clearInterval(page._tipTimer); page._tipTimer = null; }
}

// 迁自 order-detail.js startTipPoll
// 通知轮询: 停在订单详情页时每 8s 查本人该订单未读通知(多条递增展示)
// - 全状态轮询: 耍伴停留等待对方确认时(改期/加时 S2_5), 需求方任何变动即时横幅+toast 提示
// - 拉到新通知后静默刷新订单详情, 同步最新状态/新服务时间
// 幂等去重: 键取 id|created_at —— writeNotice 对同(收件人,订单,type,未读)复用同一 _id 并刷新 created_at,
//           仅按 id 去重会把"第二次改期/第二次变更/第二次催办"误判为已展示
// @VERIFIED 2026-11-10 已真机验证：去重键 id|created_at，第二次同类通知仍会提示
// @VERIFIED 2026-11-15 已真机验证：since_ts 增量轮询 + server_now（T-10.4，用户「测试通过」，体验版 v1.6.132）
function startTipPoll(page) {
  stopTipPoll(page);
  page.__shownTipIds = page.__shownTipIds || {};
  page._tipTimer = setInterval(() => {
    const orderId = page.data.order.order_id;
    // 2026-11-15 T-10.4: 增量拉取——since_ts 取上次见过的最大 created_at（服务端时间域，天然规避本地时钟漂移）；
    // 回退 1ms 防「同毫秒新通知」被 gt 漏掉，重复项由 __shownTipIds / once 去重兜底
    const sinceTs = page.__lastNoticeTs ? Math.max(0, page.__lastNoticeTs - 1) : 0;
    const req = { action: 'notice_poll', order_id: orderId };
    if (sinceTs > 0) req.since_ts = sinceTs;
    callCloud('order-action', req).then((r) => {
      const d = r && r.ok && r.data;
      if (!d || !d.list || !d.list.length) return;
      d.list.forEach((n) => {
        const ts = Number(n && n.created_at) || 0;
        if (ts > (page.__lastNoticeTs || 0)) page.__lastNoticeTs = ts;
      });
      // 多次打赏/多通知: 依次追加到列表, 已展示过的不再重复
      const fresh = d.list.filter((n) => n && n.id && !page.__shownTipIds[n.id + '|' + (n.created_at || 0)]);
      if (!fresh.length) return;
      fresh.forEach((n) => { page.__shownTipIds[n.id + '|' + (n.created_at || 0)] = 1; });
      // 2026-10-30(§34): toast/弹窗类提示另用 Storage 去重(once:notice_tip:<order_id>) ——
      // 内存标记随页面销毁失效, 未点开的通知重进订单详情会重复弹窗; 横幅仍走页内去重
      const prompted = once.getMap('notice_tip:' + orderId);
      const freshPrompt = fresh.filter((n) => !prompted[n.id + '|' + (n.created_at || 0)]);
      // 2026-12-23(L0-2 评审修复): 原实现把整批 freshPrompt 预写 prompted 再只弹一条，modal 被占用/多条 fresh 时其余永久被吞；
      //   改为只对「本轮实际弹出」的通知记账（markPrompted），未弹出的留待后续轮次
      const markPrompted = (n) => {
        if (!n || !n.id) return;
        prompted[n.id + '|' + (n.created_at || 0)] = 1;
        once.putMap('notice_tip:' + orderId, prompted);
      };
      const iconOf = (type) => (type === 'tip' ? '💝' : '🔔');
      const textOf = (n) => (n.type === 'tip' ? (n.body || '收到打赏') : (n.body || n.title || '新通知'));
      const items = fresh.map((n) => ({
        id: n.id,
        text: `${iconOf(n.type)} ${textOf(n)}`,
        time: n.created_at ? fmtNoticeTime(n.created_at) : ''
      }));
      // 2026-11-10 评审 P2: 横幅只留最近 3 条 —— 原实现每次进页把全部未读(limit 20)重挂, 旧通知堆积造成"滞后/刷屏"观感
      page.setData({ tipNotices: [...items, ...page.data.tipNotices].slice(0, 3) });
      // 即时提示: 对方(需求方/耍伴)对该订单的变动, toast 醒目提示; 关键类型用明确文案
      // 四确认单步通知(title=订单沟通)只进横幅不弹 toast, 避免逐项刷屏
      // 加时/改期被对方响应(同意/拒绝, 含超时自动拒绝): 震动 + 弹窗醒目提醒(该通知仅发起方会收到)
      const RESPOND_ALERT = {
        extend_confirm: '✅ 对方已同意加时',
        extend_reject: '❌ 对方已拒绝加时',
        modify_confirm: '✅ 对方已同意改期',
        modify_reject: '❌ 对方已拒绝改期'
      };
      const respondHit = freshPrompt.find((n) => RESPOND_ALERT[n.type]);
      // 2026-12-13 一口价加时通知改造: 加时申请独立 type=extend_apply → 订单详情页主动弹窗; 兼容存量 type='custom'+标题含「申请加时」
      const extendHit = !respondHit
        ? freshPrompt.find((n) => n && (n.type === 'extend_apply' || (n.type === 'custom' && String(n.title || '').indexOf('申请加时') >= 0)))
        : null;
      if (respondHit) {
        markPrompted(respondHit); // 2026-12-23(L0-2): 仅对实际展示项记账
        notify('urgent'); // 2026-11-22: 重型震动 + 提示音(原仅震动)
        wx.showModal({
          title: RESPOND_ALERT[respondHit.type],
          content: respondHit.body || '',
          showCancel: false,
          confirmText: '知道了',
          fail: () => wx.showToast({ title: RESPOND_ALERT[respondHit.type], icon: 'none', duration: 2500 }) // 2026-12-23(L0-2): modal 占用时降级 toast
        });
      } else if (extendHit) {
        // 2026-12-13 一口价加时通知改造: 加时申请主动弹窗 → 确认后刷新并回到顶部在途横幅处处理
        markPrompted(extendHit); // 2026-12-23(L0-2)
        notify('urgent'); // 2026-11-22: 重型震动 + 提示音(原仅震动)
        wx.showModal({
          title: '对方申请加时',
          content: `${extendHit.body || '对方申请延长服务时长'}\n请在倒计时内处理`,
          confirmText: '去处理',
          cancelText: '稍后',
          confirmColor: '#07C160',
          fail: () => wx.showToast({ title: '对方申请加时', icon: 'none', duration: 2500 }), // 2026-12-23(L0-2): 原 fail 空回调静默吞掉
          success: (res) => {
            if (res.confirm) {
              page.fetchData({ orderId: page.__orderId }, true);
              wx.pageScrollTo({ scrollTop: 0, duration: 200 });
            }
          }
        });
      } else if (freshPrompt.length) {
        const key = freshPrompt[0];
        markPrompted(key); // 2026-12-23(L0-2): 仅实际提示的首条记账，其余未提示通知留待后续轮次
        notify('order'); // 2026-11-22: 一般订单动态(含聊天消息)震动+提示音
        const TITLE_OF = {
          accept: '有人接单了', paid: '对方已支付',
          confirm_done: '四确认完成,待支付', start: '耍伴已开始履约',
          finish: '履约已完成', milestone: '履约进度更新',
          cancel: '订单已取消', tip: '收到打赏'
        };
        const toastTitle = TITLE_OF[key.type] || (key.title && key.title !== '订单沟通' ? key.title : '');
        if (toastTitle) wx.showToast({ title: toastTitle.slice(0, 12), icon: 'none', duration: 2500 });
      }
      // 静默刷新同步最新状态/时间(不闪 loading)
      page.fetchData({ orderId: page.__orderId }, true);
    }).catch(() => {});
  }, (CONFIG.POLL.orderDetail || 10) * 1000); // 2026-12-20 轮询档位后台化(后台 poll_order_detail 可配, 重启生效); 历史链: 2026-10-26 用量治理 8s→15s; 2026-12-11 第二批: 15s→30s; 12-20 第三批: 30s→60s; 同日恢复 30s; 12-20 折中案(60万/月): 30s→10s(支付/履约焦虑期近实时感知, 体感与5s无差成本减半)
}

// 迁自 order-detail.js stopTipPoll
function stopTipPoll(page) {
  if (page._tipTimer) { clearInterval(page._tipTimer); page._tipTimer = null; }
}

// 迁自 order-detail.js onTipNoticeTap; 点击单条横幅 → 标记该通知已读 + 移除(后续轮询不再带回)
function onTipNoticeTap(page, e) {
  const id = e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.id;
  if (!id) return;
  page.setData({ tipNotices: page.data.tipNotices.filter((n) => n.id !== id) });
  callCloud('order-action', { action: 'notice_read', notice_id: id }).catch(() => {});
}

// 迁自 order-detail.js startCountdown
// 2026-11-14 评审第二档①: 文案只随订单状态变化(timeoutText SSOT), 状态仅在 fetchData→refreshOrder 时更新,
// 原 1Hz 定时器每秒重写同值属无效 setData(60 次/分) → 改为调用时一次性写入; 状态刷新链路(轮询/onShow/写操作后)均会重调本函数, 覆盖所有文案切换时点。
// clearTimers 保留: 清 _tipTimer 行为不变, _timer 恒为 null 的清理无害。
function startCountdown(page) {
  clearTimersOnly(page);
  const o = page.data.order;
  if (!o) return;
  // PRD 3.5.2：倒计时文案以 ORDER_STATUS.timeoutText 为唯一 SSOT
  const st = ORDER_STATUS[o.status];
  page.setData({ countdownText: st ? st.timeoutText : '' });
}

// 迁自 order-detail.js fetchTipList; 💝 打赏逐笔明细(订单双方可见, 时间升序; 打赏成功后由 onTip 刷新触发重拉)
function fetchTipList(page) {
  const o = page.data.order || {};
  if (!o.order_id) return;
  callCloud('payment-mock', { action: 'tip_list', order_id: o.order_id }).then((r) => {
    if (!r.ok || !r.data || !r.data.list) return;
    page.setData({
      tipList: r.data.list.map((t) => ({
        pay_no: t.pay_no,
        amountYuan: ((t.amount_fen || 0) / 100).toFixed(2),
        note: t.note || '',
        timeText: t.created_at ? fmtNoticeTime(t.created_at) : ''
      }))
    });
  }).catch(() => {});
}

module.exports = { clearTimers, clearTimersOnly, startTipPoll, stopTipPoll, onTipNoticeTap, startCountdown, fetchTipList };
