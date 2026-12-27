// utils/bootstrap.js · 前端启动时从 admin_config 拉运营参数覆盖本地 CONFIG（SSOT）
// 设计原则:
//   1. CONFIG 是兜底默认值，任何字段都有初值，云函数挂了不影响小程序运行
//   2. 映射表 CLOUD_MAP 只覆盖明确存在于 admin_config 的键，不盲合并
//   3. 冷启动异步调用，页面初次渲染用兜底，config_get 返回后 Object.assign 到原对象
//   4. 失败静默降级（无网络/云函数冷启动/鉴权），不弹错不阻塞
//   5. 支持 transform 函数处理单位转换(fen→元、分钟数→"HH:mm")
const CONFIG = require('../config/index.js');

// ── transform 工具 ──
// 仅限整元配置限额转换(分→整元, 如 youth_limit/insurance/withdraw 上限); 金额展示禁用, 须用 (fen/100).toFixed(2)
function fenToYuan(fen) { return Math.round(fen / 100); }
function minsToHHmm(mins) {
  const m = Number(mins);
  if (m === 0) return '00:00';
  if (m >= 1440) return '24:00';
  const h = Math.floor(m / 60);
  const mm = m % 60;
  return String(h).padStart(2, '0') + ':' + String(mm).padStart(2, '0');
}

// admin_config key → CONFIG path 映射表
// 值格式: 'path' 或 { path, transform }
// transform(val) 用于单位转换
const CLOUD_MAP = {
  // ── 已覆盖(不动) ──
  'timeouts.s0_timeout_min': 'ORDER.payTimeoutMin',
  'timeouts.s1_timeout_min': 'ORDER.confirmTimeoutMin',
  // 2026-11-10 修复: 原映射 timeouts.interrupt_timeout_h(小时) → partialJudgeDays(天), 导致 S4 文案「24天」;
  // 改映射独立键 partial_judge_days(天, 默认 7)
  'timeouts.partial_judge_days': 'ORDER.partialJudgeDays',
  'timeouts.eval_window_h': 'ORDER.evalWindowH',
  // 2026-12-06(T-27.7): 三态超时文案云化，配合 syncStatusText 重算 S2_6/S3_6/S3_5
  'timeouts.interrupt_timeout_h': 'SAFETY.s35TimeoutH',
  'timeouts.start_apply_timeout_min': 'FULFILL.applyTimeoutMin',
  'timeouts.finish_confirm_timeout_min': 'FULFILL.finishConfirmTimeoutMin',
  // P3-58(2026-12-09): 履约距离/精度阈值云化(缺键回退 config/index.js 默认 200/50; 断网走 7 天缓存)
  'fulfill.distance_max_m': 'FULFILL.distanceMaxM',
  'fulfill.accuracy_max_m': 'FULFILL.accuracyMaxM',
  // 轮询档位(2026-12-20): 后台 poll_* 8 键 → CONFIG.POLL(秒); setInterval 创建时读取, 重启生效
  'poll.chat': 'POLL.chat',
  'poll.chat_notice_fast': 'POLL.chatNoticeFast',
  'poll.chat_notice_slow': 'POLL.chatNoticeSlow',
  'poll.order_detail': 'POLL.orderDetail',
  'poll.demand_detail': 'POLL.demandDetail',
  'poll.notices': 'POLL.notices',
  'poll.kefu': 'POLL.kefu',
  'poll.nearby': 'POLL.nearby',
  // P3-73 阶段2(2026-12-22): 聊天页 watch 实时化总闸(默认 0=纯轮询现状) → CONFIG.WATCH
  'watch.enabled': 'WATCH.enabled',
  'watch.fallback_poll_sec': 'WATCH.fallbackPollSec',
  // P3-73 阶段3(2026-12-27): 点级 watch 开关键(信号式) → CONFIG.WATCH
  'watch.notices_enabled': 'WATCH.noticesEnabled',
  'watch.demand_enabled': 'WATCH.demandEnabled',
  // P3-73 阶段3 3e(2026-12-27): 客服消息 watch(信号式) 开关键
  'watch.kefu_enabled': 'WATCH.kefuEnabled',
  // 安全定位刷新秒数(阶段2①, 2026-12-20): safety_location_refresh_sec → CONFIG.SAFETY.locationRefreshSec
  'safety.location_refresh_sec': 'SAFETY.locationRefreshSec',
  'credits.credit_freeze_line': 'CREDIT.freeze',
  'rate_range.rate_min_fen': 'PARTNER_ACCEPT.rateMinFen',
  'rate_range.rate_max_fen': 'PARTNER_ACCEPT.rateMaxFen',
  'scene_default_rate_fen': 'PARTNER_ACCEPT.defaultSceneRateFen',
  'partner_accept.daily_take_limit': 'PARTNER_ACCEPT.dailyLimit',   // 每日接单上限(平台统一设定, 耍伴端只读展示)
  // ── 第一批新增 ──
  'timeouts.default_star': 'ORDER.evalDefaultStars',
  'time_redline.close_min': { path: 'TIME_REDLINE.close', transform: minsToHHmm },
  'time_redline.open_min': { path: 'TIME_REDLINE.open', transform: minsToHHmm },
  'limits.publish_distance_max_km': 'PUBLISH.distanceMaxKm',
  'limits.take_distance_max_km': 'PUBLISH.takeDistanceMaxKm',
  'limits.youth_limit_fen': { path: 'YOUTH.maxOrderAmount', transform: fenToYuan },
  'insurance.coverage_accident_fen': { path: 'INSURANCE.accidentCoverage', transform: fenToYuan },
  'insurance.coverage_property_fen': { path: 'INSURANCE.propertyCoverage', transform: fenToYuan },
  'fast_withdraw.per_order_max_fen': { path: 'WITHDRAW.fastPerOrderMax', transform: fenToYuan },
  'fast_withdraw.per_day_max_fen': { path: 'WITHDRAW.fastPerDayMax', transform: fenToYuan },
  'modify_config.minLeadHours': 'MODIFY.minLeadHours',
  'modify_config.maxTimes': 'MODIFY.maxTimes',
  'modify_config.maxSpanH': 'MODIFY.maxSpanH',
  'modify_config.confirmMinutes': 'MODIFY.confirmMinutes',
  // 2026-11-05: S2 地点/内容变更规则(文案与前端预判; 服务端仍以 admin_config 为准)
  's2_change.enabled': 'S2_CHANGE.enabled',
  's2_change.b_min_hours': 'S2_CHANGE.bMinHours',
  's2_change.a_min_hours': 'S2_CHANGE.aMinHours',
  's2_change.a_confirm_min': 'S2_CHANGE.aConfirmMin',
  's2_change.b_confirm_min': 'S2_CHANGE.bConfirmMin',
  's2_change.per_field_max': 'S2_CHANGE.perFieldMax',
  's2_change.total_max': 'S2_CHANGE.totalMax',
  // ── P0-P2 发布与展示/分页/字数后台化 ──
  'publish.content_options_max': 'PUBLISH.contentOptionsMax',
  'publish.scene_option_display_max': 'PUBLISH.sceneOptionDisplayMax',
  'publish.welfare_hourly_rate_fen': 'WELFARE.hourlyRateFen',
  'publish.good_review_min_stars': 'ORDER.goodReviewMin',
  'publish.reason_max_len': 'ORDER.reasonMaxLen',
  'publish.title_max_len': 'TITLE_MAX',
  'publish.desc_max_len': 'DESC_MAX',
  'publish.share_title_max': 'SHARE.titleMax',
  'paging.order_page_size': 'PAGING.orderPageSize',
  'paging.index_nearby': 'PAGING.indexNearby',
  'paging.index_square': 'PAGING.indexSquare',
  'paging.square_limit': 'PAGING.squareLimit',
  'paging.nearby_limit': 'PAGING.nearbyLimit',
  'paging.wallet_withdraw': 'PAGING.walletWithdraw',
  'paging.notice_limit': 'PAGING.noticeLimit',
  'workbench.income_show': 'WORKBENCH.incomeShow',
  // ── 平台总开关(维护态) ──
  'switches.switch_access': 'SWITCH.access',
  'switches.switch_blog': 'SWITCH.blog',
  'switches.switch_im': 'SWITCH.im',
  // ── 支付/资金能力(打赏等 mock 能力仅 dev 下发) ──
  'payment.tip_enabled': 'PAYMENT.tipEnabled',
  // ── 第三批 3B: 爽约申诉与处罚(服务端恒读 admin_config 实配值; 前端 NO_SHOW 仅兜底) ──
  'no_show.report_window_h': 'NO_SHOW.reportWindowH',
  'no_show.defense_window_h': 'NO_SHOW.defenseWindowH',
  'no_show.score_deduct': 'NO_SHOW.scoreDeduct',
  'no_show.suspend_threshold': 'NO_SHOW.maxTimes',
  'no_show.suspend_days': 'NO_SHOW.suspendDays',
  'no_show.count_window_days': 'NO_SHOW.countWindowDays',
  'no_show.evidence_max': 'NO_SHOW.evidenceMax',
  'no_show.reason_min_len': 'NO_SHOW.reasonMinLen',
  'no_show.max_per_order': 'NO_SHOW.maxPerOrder',
  // ── 理由文案(2026-11-11): 加时/改期 picker 显示文案后台可配; 数组整值下发(flatten 不拆数组), 页面 onLoad 按此覆盖 ──
  'reason_labels.extend': 'ORDER.extendReasonTypes',
  'reason_labels.modify': 'ORDER.modifyReasonTypes',
  // 爽约理由(2026-11-11): 中文字符串数组, no-show-report onLoad 读取
  'reason_labels.noshow': 'ORDER.noshowReasonTypes',
  // S2 变更理由(2026-11-11): 改地点/改内容(chat 页 ActionSheet 读 ORDER.change*ReasonTypes)
  'reason_labels.changeLocation': 'ORDER.changeLocationReasonTypes',
  'reason_labels.changeContent': 'ORDER.changeContentReasonTypes'
};

// 深合并: 把 cloud 返回的嵌套结构展平后按映射表写入 CONFIG
// map 的值可以是 'path' 或 { path, transform }
function deepAssign(target, cloudFlat, map) {
  for (const cloudPath of Object.keys(map)) {
    const val = cloudFlat[cloudPath];
    if (val === undefined || val === null) continue;
    const spec = map[cloudPath];
    const path = (typeof spec === 'string') ? spec : spec.path;
    const transform = (typeof spec === 'object') ? spec.transform : null;
    const finalVal = transform ? transform(val) : val;
    // 解析目标路径 'ORDER.payTimeoutMin' → CONFIG.ORDER.payTimeoutMin
    const parts = path.split('.');
    let cur = target;
    for (let i = 0; i < parts.length - 1; i++) {
      if (!cur[parts[i]]) cur[parts[i]] = {};
      cur = cur[parts[i]];
    }
    cur[parts[parts.length - 1]] = finalVal;
  }
}

// 把 cloudConfig 嵌套结构拍平成 { 'timeouts.s0_timeout_min': 30, ... }
function flatten(obj, prefix) {
  const out = {};
  for (const k of Object.keys(obj)) {
    const path = prefix ? prefix + '.' + k : k;
    if (obj[k] && typeof obj[k] === 'object' && !Array.isArray(obj[k])) {
      Object.assign(out, flatten(obj[k], path));
    } else {
      out[path] = obj[k];
    }
  }
  return out;
}

// 2026-11-10(评审修复): 配置刷新后重算 S2_5 改期确认文案 —— enums 的 timeoutText 是加载期静态串,
// 不跟随云端 MODIFY.confirmMinutes(否则后台改窗口后横幅仍显示默认 10 分钟)
function syncStatusText() {
  try {
    const { ORDER_STATUS } = require('../config/enums');
    if (!ORDER_STATUS) return;
    if (ORDER_STATUS.S2_5) {
      ORDER_STATUS.S2_5.timeoutText = `对方需${CONFIG.MODIFY.confirmMinutes}分钟内确认，超时自动拒绝`;
    }
    // 2026-12-06(#282 真机 FAIL 修复): S0 待支付文案同样按云端配置重算
    // enums 的 S0.timeoutText 是加载期静态串，不随 config_public 刷新；此处与 S2_6/S3_6 同口径重算
    if (ORDER_STATUS.S0) {
      ORDER_STATUS.S0.timeoutText = `${CONFIG.ORDER.payTimeoutMin}分钟内未支付自动取消`;
    }
    // 2026-12-06(T-27.7): 云端配置刷新后同步重算以下三态，避免后台改时长后文案仍显示加载期默认值
    if (ORDER_STATUS.S2_6) {
      ORDER_STATUS.S2_6.timeoutText = `等待需求方确认, ${CONFIG.FULFILL.applyTimeoutMin}分钟内未响应转争议`;
    }
    if (ORDER_STATUS.S3_6) {
      ORDER_STATUS.S3_6.timeoutText = `等待需求方确认, ${CONFIG.FULFILL.finishConfirmTimeoutMin}分钟内未响应转争议`;
    }
    if (ORDER_STATUS.S3_5) {
      ORDER_STATUS.S3_5.timeoutText = `${CONFIG.SAFETY.s35TimeoutH}小时未处理自动转部分完成`;
    }
  } catch (e) {}
}

function bootstrap() {
  if (!wx.cloud) return Promise.resolve(false);
  // 2026-11-05 N-7: 冷启动先用上次成功的云端配置（7 天内），再异步刷新；断网/冷启动不再直接落到硬编码
  hydrateFromCache();
  syncStatusText();
  // 审计留痕: 登录链路关键调用携带设备摘要
  let device = '';
  try { const s = wx.getDeviceInfo ? wx.getDeviceInfo() : wx.getSystemInfoSync(); device = `${s.brand || ''} ${s.model || ''}|${s.system || ''}|${s.platform || ''}`.trim().slice(0, 200); } catch (e) {}
  return wx.cloud.callFunction({
    name: 'admin-action',
    data: Object.assign({ action: 'config_public' }, { device })  // 免鉴权公开配置入口(普通用户可调); config_get 需管理员白名单,普通用户必失败
  }).then((r) => {
    const cloudConfig = r.result && r.result.data;
    if (!cloudConfig) return false;
    const flat = flatten(cloudConfig);
    deepAssign(CONFIG, flat, CLOUD_MAP);
    if (cloudConfig.version) CONFIG.VERSION = cloudConfig.version;
    saveCache(flat);
    syncStatusText();
    return true;
  }).catch(() => {
    // 静默降级: 云函数冷启动/无网络/鉴权失败都不阻塞启动
    return false;
  });
}

// 只缓存 CLOUD_MAP 明确映射的键（避免把无关/敏感字段写入本地）
const CONFIG_CACHE_KEY = 'cloud_config_cache_v1';
const CONFIG_CACHE_TTL_MS = 7 * 24 * 3600 * 1000;
function saveCache(flat) {
  try {
    const subset = {};
    Object.keys(CLOUD_MAP).forEach((k) => { if (flat[k] !== undefined) subset[k] = flat[k]; });
    wx.setStorageSync(CONFIG_CACHE_KEY, { v: 1, ts: Date.now(), flat: subset });
  } catch (e) {}
}
function hydrateFromCache() {
  try {
    const c = wx.getStorageSync(CONFIG_CACHE_KEY);
    if (!c || c.v !== 1 || !c.flat || !c.ts || Date.now() - c.ts > CONFIG_CACHE_TTL_MS) return false;
    deepAssign(CONFIG, c.flat, CLOUD_MAP);
    return true;
  } catch (e) {
    return false;
  }
}

module.exports = { bootstrap, CLOUD_MAP };

// ── 平台总开关守卫 ──
// key: access(下单/接单) | blog(动态) | im(私信); 维护中(false)弹维护提示并返回 false
const SWITCH_NAME = { access: '下单/接单', blog: '动态', im: '私信' };
function switchOn(key) {
  return !!(CONFIG.SWITCH && CONFIG.SWITCH[key] !== false);
}
function guardSwitch(key) {
  if (switchOn(key)) return true;
  wx.showModal({
    title: '功能维护中',
    content: `${SWITCH_NAME[key] || '该'}功能正在维护，请稍后再试。`,
    showCancel: false,
    confirmText: '知道了'
  });
  return false;
}

// ── 实名认证门禁守卫 ──
// 登录后用户未实名 → 允许浏览但禁止发布/接单/下单/提现等关键操作
// 【唯一可信来源】user-login 返回并由 app.setUserInfo 持久化的 userInfo.is_realname_done
// 不再依赖 admin_config_env / pending_realname 这类二次缓存(前者需 admin 鉴权,普通用户永远写不进去)
function realnameDoneState() {
  try {
    const app = getApp();
    const u = (app && app.globalData && app.globalData.userInfo) || wx.getStorageSync('userInfo');
    if (u && typeof u === 'object') return !!u.is_realname_done;
  } catch (e) {}
  return null; // 未知(未登录/无缓存)
}

function requireRealname(actionLabel) {
  const done = realnameDoneState();
  if (done === true) {
    // 服务端已确认实名 → 顺手清掉可能残留的旧标记(自愈)
    try { wx.removeStorageSync('pending_realname'); } catch (e) {}
    return true;
  }
  if (done === null && !wx.getStorageSync('pending_realname')) return true; // 已实名或无标记
  showRealnameGuide(`为保障双方权益，${actionLabel || '该操作'}前请先完成实名认证。`);
  return false;
}

// ── 实名门禁统一引导(带按钮) ──
// 服务端门禁错误码: publish_not_realname(demand-publish) / order_realname_required(order-create) / apply_not_realname(partner)
// 场景: 本地 userInfo 缓存陈旧(如服务端重置实名)时客户端门禁漏放, 由服务端兜底拒绝 → 必须给「去实名」按钮而非纯 toast
function isRealnameGateCode(code) {
  return code === 'publish_not_realname' || code === 'order_realname_required' || code === 'apply_not_realname';
}

// 从服务端刷新登录态并持久化(本地缓存陈旧时自愈); best-effort, 失败静默
function syncLoginUser() {
  try {
    let device = '';
    try { const s = wx.getDeviceInfo ? wx.getDeviceInfo() : wx.getSystemInfoSync(); device = `${s.brand || ''} ${s.model || ''}|${s.system || ''}|${s.platform || ''}`.trim().slice(0, 200); } catch (e) {}
    return wx.cloud.callFunction({ name: 'user-login', data: Object.assign({ action: 'peek_login' }, { device }) })
      .then((res) => {
        const r = (res && res.result) || {};
        if (r.ok && r.data && r.data.found && r.data.user) {
          const app = getApp();
          if (app && app.setLoginUser) app.setLoginUser(r.data.user);
        }
        return true;
      })
      .catch(() => false);
  } catch (e) {
    return Promise.resolve(false);
  }
}

// 实名引导弹窗: 确认后先刷新登录态(避免实名页显示陈旧状态)再跳实名页
function showRealnameGuide(content) {
  wx.showModal({
    title: '需先完成实名认证',
    content: content || '为保障双方权益，请先完成实名认证。',
    confirmText: '去实名',
    cancelText: '暂不',
    success: (res) => {
      if (!res.confirm) return;
      syncLoginUser();
      wx.navigateTo({
        url: '/pages-v2/pkg-low/realname/realname',
        fail: () => wx.switchTab({ url: '/pages-v2/profile/profile', fail: () => {} })
      });
    },
    fail: () => {}
  });
}

// 检查是否需要实名(静默, 不弹窗, 供 UI 条件渲染用)
function needsRealname() {
  const done = realnameDoneState();
  if (done !== null) return !done;
  return !!wx.getStorageSync('pending_realname');
}

// 清除实名待办标记(实名成功后调)
function clearRealnamePending() {
  wx.removeStorageSync('pending_realname');
}

// ── 访客入驻引导(2026-10-21 Q2 方案: 四态 + 统一守卫) ──
// 四态: 访客(未登录) → 已注册未实名 → 已实名(可发布) → 已入驻(可接单)。
// 浏览永不阻断; 仅「发布需求 / 接单 / 申请入驻」三个动作在入口统一拦截并给出下一步引导。
// intent 存本地: 登录/实名完成后据此回到原动作(TTL 24h), 避免「点发布→登录→回到首页」断链。
const ONBOARD_INTENT_KEY = 'onboard_intent';
const ONBOARD_INTENT_TTL = 24 * 3600 * 1000;

function isLoggedIn() {
  try {
    const app = getApp();
    const u = (app && app.globalData && app.globalData.userInfo) || wx.getStorageSync('userInfo');
    return !!(u && u.openid);
  } catch (e) { return false; }
}

function setOnboardIntent(intent) {
  try { wx.setStorageSync(ONBOARD_INTENT_KEY, Object.assign({ ts: Date.now() }, intent || {})); } catch (e) {}
}
function getOnboardIntent() {
  try {
    const it = wx.getStorageSync(ONBOARD_INTENT_KEY);
    if (!it || !it.kind) return null;
    if (Date.now() - (Number(it.ts) || 0) > ONBOARD_INTENT_TTL) { clearOnboardIntent(); return null; }
    return it;
  } catch (e) { return null; }
}
function clearOnboardIntent() {
  try { wx.removeStorageSync(ONBOARD_INTENT_KEY); } catch (e) {}
}

// 去登录页(带上原动作 intent)
function goLogin(intent) {
  if (intent) setOnboardIntent(intent);
  wx.navigateTo({
    url: '/pages-v2/login/login',
    fail: () => wx.reLaunch({ url: '/pages-v2/login/login', fail: () => {} })
  });
}

// 统一动作守卫: true=放行; false=已弹引导(调用方直接 return)
// kind: 'publish' | 'take' | 'partner'; opts: { demand_id, scene, snapshot }
function gateOnboard(kind, label, opts) {
  opts = opts || {};
  const text = label || '该操作';
  if (!isLoggedIn()) {
    wx.showModal({
      title: '请先登录',
      content: `当前为访客。登录并完成实名认证后即可${text}。`,
      confirmText: '去登录',
      cancelText: '暂不',
      success: (res) => {
        if (!res.confirm) return;
        goLogin({
          kind, label: text,
          demand_id: opts.demand_id || '',
          scene: opts.scene || '',
          stage: 'login'
        });
      },
      fail: () => {}
    });
    return false;
  }
  if (realnameDoneState() !== true) {
    showRealnameGuide(`为保障双方权益，${text}前请先完成实名认证。`);
    return false;
  }
  return true;
}

// 登录/实名页位于深栈时用: 先 switchTab 回首页清栈, 再跳原动作, 避免登录页残留在返回路径
function resumeOnboardIntentAfterReset() {
  const it = getOnboardIntent();
  if (!it) return false;
  // P2-7(批1): 发布链 intent 保留到发布页 onLoad 消费(_restorePublishSnapshot 需 kind=publish 才回填), 其余链照旧清标记
  if (it.kind !== 'publish') clearOnboardIntent();
  wx.switchTab({
    url: '/pages-v2/index/index',
    success: () => {
      setTimeout(() => {
        if (it.kind === 'publish') {
          wx.navigateTo({ url: '/pages-v2/publish/publish' + (it.scene ? '?sceneCode=' + it.scene : ''), fail: () => wx.showToast({ title: '请从首页重新进入发布', icon: 'none' }) });
        } else if (it.kind === 'take') {
          // 批3c(2026-10-23): 登录/实名回来 → 直接续跑入驻链(按云端缺项定位), 定位失败再回原单
          const chain = require('./onboard-chain.js');
          chain.enterByReadiness().then((entered) => {
            if (!entered && it.demand_id) wx.navigateTo({ url: '/pages-v2/demand-detail/demand-detail?id=' + it.demand_id, fail: () => wx.showToast({ title: '请到订单列表重新进入', icon: 'none' }) });
          });
        } else {
          wx.switchTab({ url: '/pages-v2/profile/profile', fail: () => {} });
        }
      }, 120);
    },
    // F4(2026-11-04): 原 fail 静默 → 用户会卡在登录/实名页且无任何反馈(§5 禁吞异常)
    fail: () => wx.showToast({ title: '请从首页重新进入', icon: 'none' })
  });
  return true;
}

module.exports = { bootstrap, CLOUD_MAP, requireRealname, needsRealname, clearRealnamePending, switchOn, guardSwitch, showRealnameGuide, isRealnameGateCode, syncLoginUser, isLoggedIn, gateOnboard, setOnboardIntent, getOnboardIntent, clearOnboardIntent, goLogin, resumeOnboardIntentAfterReset };
