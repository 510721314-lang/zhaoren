// 对应 PRD 章节：3.5.1 资金担保与分账架构 / 8.4 退款规则 / 3.4 AA费用 / 附录G 状态机
// payment-mock 模拟支付与退款(MVP 无真实微信支付,一律 is_mock=true)
// 9 个 action: cashier_info(收银台摘要) / mock_pay(模拟支付) / mock_refund(模拟全额退款)
//             / mock_tip(模拟打赏, 已履约完成订单 S5/S8/S9/S10, 发单人可多次打赏) / aa_record(W2 AA记账)
//             / balance_info(钱包汇总) / income_list(收益明细)
//             / withdraw(普通提现 T+1) / fast_withdraw(极速提现 T+0) / withdraw_list(提现记录)
const cloud = require('wx-server-sdk');
const crypto = require('crypto');
cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });
const db = cloud.database();
const _ = db.command;
const $ = db.command.aggregate;  // 聚合操作符(balance_info 历史上漏定义导致 ReferenceError,已修复)
const col = (n) => db.collection(n);
const log = require('./logger');
const { writeAudit } = require('./audit');
// D4-5 防漂移抽取: 资金规则规范源 _shared/money_rules.js(修改后跑 sync-money-rules.ps1 同步)
const { isValidTipAmount, validateWithdrawBasic, validateWithdrawBalance, computeBalance, aggRowSum, splitOrderAmount } = require('./money_rules');

// 场景中文名兜底映射(规范源 _shared/scene_meta.js, 修改后跑 sync-scene-meta.ps1)
const { SCENE_NAMES } = require('./scene_meta');

// 物理拆分(2026-10-14): 各 action 组 handler 与 index 同级; 共享符号经 ctx 注入, handler 禁 require('./index')
const HANDLERS = Object.assign({},
  require('./action_pay'),
  require('./action_tip'),
  require('./action_account'),
  require('./action_withdraw'),
);

// 全局配置缓存(5 分钟 TTL, 与 im-conv/partner-action 同惯例; 后台改值 ≤5min 生效)
let _cfgCache = null;
let _cfgCacheUntil = 0;
async function getConfig() {
  const now = Date.now();
  if (_cfgCache !== null && now < _cfgCacheUntil) return _cfgCache;
  try {
    const r = await col('admin_config').doc('global').get();
    if (r.data) { _cfgCache = r.data; _cfgCacheUntil = now + 5 * 60 * 1000; return r.data; }
  } catch (e) {}
  return { s0_timeout_min: 30 };
}

function genPayNo(prefix) {
  // 2026-11-09 P3-26: 运行时 TZ=UTC，单号日期前缀按北京时间(+8)
  const d = new Date(Date.now() + 8 * 3600 * 1000);
  const pad = (n) => n < 10 ? '0' + n : '' + n;
  const ymd = `${d.getUTCFullYear()}${pad(d.getUTCMonth() + 1)}${pad(d.getUTCDate())}`;
  // 8 字节密码学随机(16 hex), 防高并发碰撞(Math.random 6 位约 100 万分之一)
  const r = crypto.randomBytes(8).toString('hex');
  return `${prefix}${ymd}${r}`;
}

async function getOrder(orderId) {
  try {
    const r = await col('order_main').doc(orderId).get();
    return r.data || null;
  } catch (e) {
    return null;
  }
}

// 云数据库文档 ID 校验:自动生成的 _id 为 32 位十六进制(拦截订单号/流水号/占位符)
function isValidDocId(id) {
  return typeof id === 'string' && /^[a-f0-9]{32}$/i.test(id);
}

// 写状态流水
async function logStatus(orderId, from, to, action, operator) {
  await col('order_status_log').add({ data: {
    order_id: orderId, from_status: from, to_status: to,
    action, operator,
    created_at: Date.now(), updated_at: Date.now(), is_deleted: false
  }});
}

// 写入自愈:集合不存在(-502005)时建集合并重试一次(withdraw_record 首次落库兜底)
async function addWithColl(name, doc) {
  try {
    return await col(name).add({ data: doc });
  } catch (e) {
    const sig = `${e && e.errCode || ''} ${e && e.message || ''}`;
    if (!/502005|not exist|不存在/i.test(sig)) throw e;
    await db.createCollection(name);
    return await col(name).add({ data: doc });
  }
}

// 提现串行锁(防 TOCTOU 双花): 每 openid 一把, _id=openid; TTL 30s 防异常死锁
const WD_LOCK_TTL_MS = 30000;
async function acquireWithdrawLock(openid) {
  const now = Date.now();
  const lockCol = col('withdraw_lock');
  // 快路径: 锁文档存在且当前未锁定(含 locked 字段缺省) → 抢锁
  try {
    const u = await lockCol.where({ _id: openid, locked: _.neq(true) }).update({
      data: { locked: true, locked_at: now, updated_at: now }
    });
    if (u.stats && u.stats.updated === 1) return true;
  } catch (e) { log.w(`withdraw lock acquire fail: ${(e && e.message) || e}`); }
  // 30s 内的活跃锁 → 拒绝并发
  try {
    const active = await lockCol.where({ _id: openid, locked: true, locked_at: _.gt(now - WD_LOCK_TTL_MS) }).count();
    if (active.total > 0) return false;
  } catch (e) { log.w(`withdraw lock count fail: ${(e && e.message) || e}`); }
  // 锁文档不存在(集合首次使用自愈) → 新增
  try {
    await addWithColl('withdraw_lock', { _id: openid, locked: true, locked_at: now, updated_at: now, is_deleted: false });
    return true;
  } catch (e) {
    // 并发新增落败或存在陈旧锁 → 仅当锁超过 TTL 时抢占
    try {
      const u2 = await lockCol.where({ _id: openid, locked: true, locked_at: _.lte(now - WD_LOCK_TTL_MS) }).update({
        data: { locked: true, locked_at: now, updated_at: now }
      });
      return !!(u2.stats && u2.stats.updated === 1);
    } catch (e2) { return false; }
  }
}
async function releaseWithdrawLock(openid) {
  try {
    await col('withdraw_lock').doc(openid).update({ data: { locked: false, updated_at: Date.now() } });
  } catch (e) { log.w(`withdraw lock release fail: ${(e && e.message) || e}`); }
}

// 普通提现 T+1 惰性到账回写(mock): 到期(expect_arrive_at≤now)仍在途(processing)的记录置 success+arrived_at
// 纯 mock 闭环,无定时器基建; 在 balance_info/withdraw_list 入口触发,到账即从"处理中"归零并入已提现
async function settleDueWithdrawals(openid) {
  try {
    const due = await col('withdraw_record').where({
      openid, status: 'processing', expect_arrive_at: _.lte(Date.now()), is_deleted: false
    }).update({ data: { status: 'success', arrived_at: Date.now(), updated_at: Date.now() } });
    return !!(due.stats && due.stats.updated > 0);
  } catch (e) { return false; }
}

exports.main = async (event, context) => {
  const wxCtx = cloud.getWXContext();
  const { resolveOpenid, warmEnv, getCachedEnv } = require('./openid');
  await warmEnv(cloud);
  const openid = await resolveOpenid(cloud, event);
  if (!openid) return { ok: false, code: 'pay_no_openid', msg: '未获取到登录身份' };

  const clientIp = (wxCtx && wxCtx.CLIENTIP) || '';
  const device = String(event.device || '').slice(0, 200);

  const { action } = event;
  const env = getCachedEnv();
  log.d(`payment-mock action=${action} openid=${openid} env=${env}`);

  // ── prod 环境 mock 资金动作门控 ──
  // mock 资金入口(含打赏 mock_tip)默认仅 dev 放行;
  // 后台 mock_payment_enabled=true 时 prod 亦放行(测试期持续可用, 正式上线前必须置回 false, fail-closed 默认关)。
  // 身份校验不受影响(mock_openid prod 仍失效)。
  const MOCK_ONLY_ACTIONS = ['mock_pay', 'mock_refund', 'mock_tip', 'mock_ins', 'withdraw', 'fast_withdraw'];
  const envIsProd = env === 'prod';
  if (MOCK_ONLY_ACTIONS.indexOf(action) >= 0) {
    const cfg = await getConfig();
    const mockAllowed = !envIsProd || cfg.mock_payment_enabled === true;
    if (!mockAllowed) {
      log.d(`payment-mock BLOCKED action=${action} env=prod openid=${openid}`);
      await writeAudit(db, log, { openid, role: 'user', category: 'security', action: 'mock_pay_blocked', target_type: 'order', target_id: event.order_id || '', detail: { order_id: event.order_id || '', action }, result: 'fail', code: 'pay_mock_disabled', client_ip: clientIp, device });
      return { ok: false, code: 'pay_mock_disabled', msg: '支付/提现功能已关闭,请联系管理员' };
    }
  }

  // 订单 _id 格式预检(避免 doc(非法ID) 抛错被吞成"订单不存在")
  if (['cashier_info', 'mock_pay', 'mock_refund', 'mock_tip', 'mock_ins', 'aa_record'].indexOf(action) >= 0 && !isValidDocId(event.order_id)) {
    return { ok: false, code: 'pay_bad_order_id', msg: '订单 ID 格式不正确:请传入订单 _id(32位十六进制),不是订单号或支付流水号' };
  }

  // 物理拆分分发: 命中 HANDLERS 的 action 走同级 handler(等价于原内联 case, 行为逐字不变)
  if (HANDLERS[action]) {
    const ctx = {
      event, openid, clientIp, device, action,
      cloud, crypto, db, col, _, $, log, writeAudit,
      isValidTipAmount, validateWithdrawBasic, validateWithdrawBalance, computeBalance, aggRowSum, SCENE_NAMES, splitOrderAmount,
      getConfig, genPayNo, getOrder, isValidDocId, logStatus,
      addWithColl, acquireWithdrawLock, releaseWithdrawLock, settleDueWithdrawals
    };
    return await HANDLERS[action](ctx);
  }
  switch (action) {

    default:
      return { ok: false, code: 'pay_unknown_action', msg: '未知动作' };
  }
};
