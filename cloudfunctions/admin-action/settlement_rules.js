// settlement_rules.js — 区域联营 TP-5 虚拟台账纯规则(规范源/单一实现, 零 DB 依赖)
// 依据: docs/specs/region-joint-operation-p0-detailed-design-v1.0.md §4(结算规则配置中心与演练台账);
//       docs/specs/region-joint-operation-final-execution-plan-v1.0.md TP-5 行;
//       docs/specs/region-joint-operation-enhancement-spec.md §5.1(settlement_ledger/statement/adjustment)/§9(结算与对账).
// 铁律:
//   ①P0 演练口径: 台账/对账单 simulate_flag 恒 true、水印不可关闭; P0 不产生真实 paid 状态(真实付款归 P1).
//   ②台账只追加: 退款/取消/违约金/部分退款一律反向分录(refund_reverse/penalty), 不改原分录; 幂等键
//     order_id + biz_type + ref_id 唯一(重放/并发不双记).
//   ③平台费口径与 money_rules.splitOrderAmount(Math.round) 数学恒等 —— 默认规则(1000bp/partner 0/
//     provider remainder)下 computeRuleSplit 与 splitOrderAmount 逐分一致(单测覆盖边界).
//   ④规则平衡: platform_fee_rate_bp / partner_share_rate_bp / provider_rate_bp 与 share_base / provider_share_mode
//     必须自洽且各方非负; 不合法拒绝(SETTLEMENT_RULE_UNBALANCED / SETTLEMENT_RULE_BAD_FIELD).
//   ⑤对账单状态机 draft→confirmed→(disputed→confirmed)*→paid_simulated→closed; closed 终态不可重算;
//     调整单双人复核 maker≠checker; 对账单与台账汇总不平衡拒绝确认(STATEMENT_NOT_BALANCED).
// ⚠️ 微信云开发按单函数目录打包, 不支持跨目录 require('../_shared/')。
// 本文件为「规范源」, 修改后需运行 sync-settlement_rules.ps1 同步复制到:
//   cloudfunctions/admin-action/settlement_rules.js
// 同步纪律: scripts/check-shared-sync.js SYNC_MAP['settlement_rules.js'](漏同步即门禁拦截)。
// 单测: 同目录 settlement_rules.test.js (node:test)

// ───────── 常量 ─────────
const SIMULATE_WATERMARK = 'P0 演练数据 · 非真实结算(paid_simulated)';
const SHARE_BASES = ['gmv', 'platform_fee'];
const PROVIDER_MODES = ['remainder', 'rate_bp'];
const ROUNDING_OWNERS = ['platform', 'partner', 'provider'];
const CYCLE_TYPES = ['week', 'month', 'per_order', 'custom'];
const REFUND_POLICIES = ['proportional', 'platform_first', 'partner_first', 'provider_first', 'none'];
const PENALTY_POLICIES = ['none', 'platform', 'partner', 'provider', 'proportional'];
const LEDGER_BIZ_TYPES = ['platform_fee', 'partner_share', 'subsidy', 'refund_reverse', 'penalty', 'subsidy_clawback', 'tax_withholding', 'adjustment'];
const LEDGER_DIRECTIONS = ['credit', 'debit'];
const LEDGER_STATUSES = ['pending', 'settled_mock', 'settled', 'reversed'];
const STATEMENT_TYPES = ['partner', 'platform'];
const STATEMENT_STATUSES = ['draft', 'confirmed', 'disputed', 'paid_simulated', 'paid', 'closed'];
// 对账单状态机(P0): paid(真实付款) 不在图内, canTransitionStatement 显式拒绝 STATEMENT_PAID_FORBIDDEN
const STATEMENT_TRANSITIONS = {
  draft: ['confirmed', 'disputed'],
  confirmed: ['disputed', 'paid_simulated'],
  disputed: ['confirmed'],
  paid_simulated: ['closed'],
  paid: ['closed'],
  closed: []
};

function isInt(n) {
  return typeof n === 'number' && Number.isInteger(n);
}

// ───────── 规则平衡/字段校验(§4.1) ─────────
// gmv 基数: 三方份额(p+q+v)按 provider_share_mode 自洽; platform_fee 基数: 平台佣金率+provider 构成 GMV 分配,
// partner 在平台佣金内分润(q ≤ 10000)。任一方非负, 校验失败拒绝发布。
function validateRuleBalance(rule) {
  const r = rule || {};
  const bad = (msg) => ({ ok: false, code: 'SETTLEMENT_RULE_BAD_FIELD', msg });
  const unb = (msg) => ({ ok: false, code: 'SETTLEMENT_RULE_UNBALANCED', msg });
  for (const k of ['platform_fee_rate_bp', 'partner_share_rate_bp', 'provider_rate_bp']) {
    if (!isInt(r[k]) || r[k] < 0 || r[k] > 10000) return unb(k + ' 须为 0..10000 整数(万分比)');
  }
  if (SHARE_BASES.indexOf(r.share_base) < 0) return bad('share_base 仅支持 gmv/platform_fee');
  if (PROVIDER_MODES.indexOf(r.provider_share_mode) < 0) return bad('provider_share_mode 仅支持 remainder/rate_bp');
  if (r.rounding_mode != null && ROUNDING_OWNERS.indexOf(r.rounding_mode) < 0) return bad('rounding_mode 仅支持 platform/partner/provider');
  if (r.tax_rate_bp != null && (!isInt(r.tax_rate_bp) || r.tax_rate_bp < 0 || r.tax_rate_bp > 10000)) return bad('tax_rate_bp 须为 0..10000 整数');
  for (const k of ['tax_bearer', 'invoice_issuer']) {
    if (r[k] != null && ['platform', 'partner', 'provider'].indexOf(r[k]) < 0) return bad(k + ' 仅支持 platform/partner/provider');
  }
  if (r.settlement_cycle_type != null && CYCLE_TYPES.indexOf(r.settlement_cycle_type) < 0) return bad('settlement_cycle_type 仅支持 week/month/per_order/custom');
  if (r.cycle_day != null && (!isInt(r.cycle_day) || r.cycle_day < 1 || r.cycle_day > 28)) return bad('cycle_day 须为 1..28 整数');
  if (r.refund_offset_policy != null && REFUND_POLICIES.indexOf(r.refund_offset_policy) < 0) return bad('refund_offset_policy 不支持');
  if (r.cancel_penalty_policy != null && PENALTY_POLICIES.indexOf(r.cancel_penalty_policy) < 0) return bad('cancel_penalty_policy 不支持');
  if (r.penalty_allocation != null && ['platform', 'partner', 'provider', 'proportional'].indexOf(r.penalty_allocation) < 0) return bad('penalty_allocation 不支持');
  const ef = r.effective_from == null ? null : Number(r.effective_from);
  const et = r.effective_to == null ? null : Number(r.effective_to);
  if (ef !== null && (!Number.isFinite(ef) || ef < 0)) return bad('effective_from 须为合法毫秒时间戳或 null');
  if (et !== null && (!Number.isFinite(et) || et <= 0)) return bad('effective_to 须为合法毫秒时间戳或 null');
  if (ef !== null && et !== null && ef >= et) return bad('effective_from 必须早于 effective_to');
  const p = r.platform_fee_rate_bp, q = r.partner_share_rate_bp, v = r.provider_rate_bp;
  if (r.share_base === 'gmv') {
    if (r.provider_share_mode === 'rate_bp') {
      if (p + q + v !== 10000) return unb('份额之和须为 10000bp(当前 ' + (p + q + v) + ')');
    } else if (p + q > 10000) {
      return unb('平台+合作方份额超过 10000bp(服务者余数为负)');
    }
  } else {
    if (r.provider_share_mode === 'rate_bp' && p + v !== 10000) {
      return unb('platform_fee 基数下 platform_fee_rate_bp + provider_rate_bp 须为 10000bp(当前 ' + (p + v) + ')');
    }
    if (q > 10000) return unb('partner_share_rate_bp 不得超过 10000bp');
  }
  return { ok: true };
}

// ───────── 生效窗/重叠/版本单调(§4.1) ─────────
function effectiveRange(rule) {
  const r = rule || {};
  return {
    from: r.effective_from == null ? -Infinity : Number(r.effective_from),
    to: r.effective_to == null ? Infinity : Number(r.effective_to)
  };
}
function windowsOverlap(a, b) {
  const wa = effectiveRange(a), wb = effectiveRange(b);
  return wa.from < wb.to && wb.from < wa.to;
}
// 同区域/合作方同一时点仅一条 active: 与既有 active 规则生效窗重叠即拒(发布前调用)
function validateRuleOverlap(rule, others) {
  const list = Array.isArray(others) ? others : [];
  for (const o of list) {
    if (!o || o === rule || o.is_deleted) continue;
    if (o.status !== 'active') continue;
    if (o.region_id !== rule.region_id) continue;
    if (String(o.org_id || '') !== String(rule.org_id || '')) continue;
    // 同 rule_id 新版本发布=取代旧版本(发布时归档旧 active, 同一时点仅一条 active); 跨 rule_id 生效窗重叠才拒
    if (o.rule_id === rule.rule_id) continue;
    if (windowsOverlap(rule, o)) {
      return { ok: false, code: 'SETTLEMENT_RULE_OVERLAP', msg: '生效时间窗与已生效规则 v' + o.version + ' 重叠', conflict_version: o.version };
    }
  }
  return { ok: true };
}
// 版本单调递增: 新版本 = 既有最大版本 + 1(≥1); 归档不改历史版本(回滚也生成新版本)
function nextRuleVersion(rows) {
  let max = 0;
  (Array.isArray(rows) ? rows : []).forEach((r) => {
    const v = Number(r && r.version);
    if (Number.isFinite(v) && v > max) max = v;
  });
  return max + 1;
}

// ───────── 幂等键(order_id + biz_type + ref_id, 唯一索引) ─────────
function makeIdempotencyKey(orderId, bizType, refId) {
  const a = String(orderId == null ? '' : orderId).trim();
  const b = String(bizType == null ? '' : bizType).trim();
  const c = String(refId == null ? '' : refId).trim();
  if (!a || !b || !c) return '';
  if (a.indexOf('|') >= 0 || b.indexOf('|') >= 0 || c.indexOf('|') >= 0) return '';
  return a + '|' + b + '|' + c;
}

// ───────── 规则分摊(舍入余数归属 rounding_mode, 单测覆盖边界) ─────────
// 返回 {platform_fee_fen, gross_platform_fee_fen, partner_share_fen, provider_income_fen, rounding_adjust_fen};
// 恒等式: platform_fee_fen + partner_share_fen + provider_income_fen === total_fen(永不丢分/多分)。
function computeRuleSplit(totalFen, rule) {
  const v = validateRuleBalance(rule || {});
  if (!v.ok) return v;
  const r = rule;
  const total = Math.round(Number(totalFen));
  if (!Number.isFinite(total) || total < 0) return { ok: false, code: 'SETTLEMENT_RULE_BAD_FIELD', msg: 'total_fen 须为非负金额(分)' };
  const owner = r.rounding_mode || 'provider';
  let grossPlatform, partner, provider, platformNet;
  if (r.share_base === 'gmv') {
    grossPlatform = Math.round(total * r.platform_fee_rate_bp / 10000);
    partner = Math.round(total * r.partner_share_rate_bp / 10000);
    if (r.provider_share_mode === 'rate_bp') provider = Math.round(total * r.provider_rate_bp / 10000);
    else provider = total - grossPlatform - partner; // remainder: 服务者得余数
    platformNet = grossPlatform;
  } else {
    // platform_fee 基数: 平台佣金 grossPlatform 按 gmv 计算; partner 从平台佣金内分润; provider 得 gmv 余数
    grossPlatform = Math.round(total * r.platform_fee_rate_bp / 10000);
    partner = Math.round(grossPlatform * r.partner_share_rate_bp / 10000);
    if (r.provider_share_mode === 'rate_bp') provider = Math.round(total * r.provider_rate_bp / 10000);
    else provider = total - grossPlatform;
    platformNet = grossPlatform - partner;
  }
  const diff = total - (platformNet + partner + provider);
  if (diff !== 0) {
    if (owner === 'platform') platformNet += diff;
    else if (owner === 'partner') partner += diff;
    else provider += diff;
  }
  if (platformNet < 0 || partner < 0 || provider < 0) {
    return { ok: false, code: 'SETTLEMENT_RULE_UNBALANCED', msg: '舍入调整后份额为负, 规则不自洽' };
  }
  return {
    ok: true, total_fen: total,
    platform_fee_fen: platformNet, gross_platform_fee_fen: grossPlatform,
    partner_share_fen: partner, provider_income_fen: provider,
    rounding_adjust_fen: diff
  };
}

// ───────── 退款/取消/违约金冲抵: 反向分录计算(不改原分录, 累计不超原额) ─────────
// policy: proportional 按退款比例冲回; platform_first 平台费优先; partner_first 合作方优先;
//         none/provider_first 由服务者承担(平台/合作方台账不冲回)
function refundReversal(p) {
  const o = p || {};
  const origP = Math.max(0, Math.round(Number(o.originalPlatformFeeFen) || 0));
  const origQ = Math.max(0, Math.round(Number(o.originalPartnerShareFen) || 0));
  const paid = Math.max(0, Math.round(Number(o.paidFen) || 0));
  const refund = Math.max(0, Math.round(Number(o.refundFen) || 0));
  const usedP = Math.max(0, Math.round(Number(o.alreadyReversedPlatformFen) || 0));
  const usedQ = Math.max(0, Math.round(Number(o.alreadyReversedPartnerFen) || 0));
  const remP = Math.max(0, origP - usedP);
  const remQ = Math.max(0, origQ - usedQ);
  const policy = o.policy || 'proportional';
  if (refund <= 0 || paid <= 0 || (remP === 0 && remQ === 0)) return { platform_fee_fen: 0, partner_share_fen: 0 };
  if (policy === 'none' || policy === 'provider_first') return { platform_fee_fen: 0, partner_share_fen: 0 };
  const ratio = Math.min(1, refund / paid);
  const target = Math.min(remP + remQ, Math.round((origP + origQ) * ratio));
  let rp = 0, rq = 0;
  if (policy === 'platform_first') {
    rp = Math.min(remP, target);
    rq = Math.min(remQ, target - rp);
  } else if (policy === 'partner_first') {
    rq = Math.min(remQ, target);
    rp = Math.min(remP, target - rq);
  } else {
    rp = Math.min(remP, Math.round(origP * ratio));
    rq = Math.min(remQ, Math.max(0, target - rp));
    let rest = target - (rp + rq);
    if (rest > 0) { // 兜底: 一侧封顶后余量按可用额度补齐(累计仍 ≤ 原额)
      const addP = Math.min(remP - rp, rest);
      rp += addP; rest -= addP;
      rq += Math.min(remQ - rq, rest);
    }
  }
  return { platform_fee_fen: rp, partner_share_fen: rq };
}

// ───────── 台账汇总(对账单口径): 仅计入 settled_mock/settled; 反向/调整分录按其 target_biz_type 归属 ─────────
function summarizeLedger(rows) {
  const out = { platform_fee_fen: 0, partner_share_fen: 0, refund_reverse_fen: 0, penalty_fen: 0, adjustment_fen: 0, entry_count: 0, rule_versions: [] };
  const vers = new Set();
  for (const r of (Array.isArray(rows) ? rows : [])) {
    if (!r || r.is_deleted) continue;
    if (r.status !== 'settled_mock' && r.status !== 'settled') continue;
    const amt = Math.abs(Number(r.amount_fen) || 0);
    if (!amt) continue;
    out.entry_count++;
    const sign = r.direction === 'debit' ? -1 : 1;
    if (r.biz_type === 'platform_fee' || r.biz_type === 'partner_share') {
      const f = r.biz_type === 'platform_fee' ? 'platform_fee_fen' : 'partner_share_fen';
      out[f] += sign * amt;
    } else if (r.biz_type === 'refund_reverse' || r.biz_type === 'penalty' || r.biz_type === 'adjustment') {
      const f = r.target_biz_type === 'partner_share' ? 'partner_share_fen' : 'platform_fee_fen';
      out[f] += sign * amt;
      if (r.biz_type === 'refund_reverse') out.refund_reverse_fen += amt;
      else if (r.biz_type === 'penalty') out.penalty_fen += amt;
      else out.adjustment_fen += amt;
    }
    if (r.rule_version != null && String(r.rule_version) !== '') vers.add(String(r.rule_version));
  }
  out.rule_versions = Array.from(vers).sort();
  return out;
}

// 应付额: partner 对账单 = partner_share + adjustment; platform 对账单 = platform_fee + adjustment
function computePayable(statementType, totals, adjustmentFen) {
  const t = totals || {};
  const base = statementType === 'platform' ? (Number(t.platform_fee_fen) || 0) : (Number(t.partner_share_fen) || 0);
  return base + (Number(adjustmentFen) || 0);
}

// 台账汇总 vs 对账单存储值平衡校验(确认前强制; 不平衡拒绝确认 STATEMENT_NOT_BALANCED)
function checkStatementBalance(stored, recomputed) {
  const s = stored || {}, r = recomputed || {};
  const diffs = [];
  for (const k of ['platform_fee_fen', 'partner_share_fen']) {
    const a = Number(s[k]) || 0, b = Number(r[k]) || 0;
    if (a !== b) diffs.push({ field: k, statement_fen: a, ledger_fen: b, diff_fen: a - b });
  }
  if (diffs.length) return { ok: false, code: 'STATEMENT_NOT_BALANCED', msg: '对账单与台账汇总不平衡', diffs };
  return { ok: true, diffs: [] };
}

// 对账单状态机迁移校验(closed 终态不可重算/变更; P0 不开放真实 paid)
function canTransitionStatement(from, to) {
  if (from === 'closed') return { ok: false, code: 'STATEMENT_CLOSED', msg: '对账单已关闭, 不可重算或变更(更正走新版本/调整单)' };
  if (to === 'paid') return { ok: false, code: 'STATEMENT_PAID_FORBIDDEN', msg: 'P0 演练不开放真实付款(paid 归 P1)' };
  const allowed = STATEMENT_TRANSITIONS[from] || [];
  if (allowed.indexOf(to) < 0) return { ok: false, code: 'STATEMENT_BAD_TRANSITION', msg: '不允许的状态迁移: ' + from + ' → ' + to };
  return { ok: true };
}

// 对账周期校验(毫秒时间戳, [start, end))
function validatePeriod(p) {
  const o = p || {};
  const s = Number(o.period_start), e = Number(o.period_end);
  const bad = (msg) => ({ ok: false, code: 'STATEMENT_BAD_PERIOD', msg });
  if (!Number.isInteger(s) || !Number.isInteger(e) || s <= 0 || e <= 0) return bad('period_start/period_end 须为毫秒整数');
  if (s >= e) return bad('period_start 必须早于 period_end');
  if (s < 1577808000000) return bad('period_start 不合理(早于 2020-01-01)');
  if (e - s > 400 * 86400000) return bad('对账周期最长 400 天');
  return { ok: true, period_start: s, period_end: e };
}

// 调整单双人复核校验(maker≠checker, 均须账号)
function validateAdjustmentReview(p) {
  const o = p || {};
  if (!o.maker || !o.checker) return { ok: false, code: 'ADJUSTMENT_NEED_ACCOUNT', msg: '调整单双人复核需账号登录(maker/checker 均须账号)' };
  if (String(o.maker) === String(o.checker)) return { ok: false, code: 'ADJUSTMENT_SELF_REVIEW', msg: '复核人不得与发起人相同(maker≠checker)' };
  return { ok: true };
}

// ───────── 唯一对账清单(P0 可核对项) + 差异队列 ─────────
// checks: ①订单金额=用户实付(mock) ②服务者应得(partner_income+tip) vs 期间已提现(提示项) ③台账汇总=对账单;
// diffs: 金额差异入队(由调用方写 settlement_adjustment pending, maker='system_reconcile', 双人复核)。
function buildReconcile(p) {
  const o = p || {};
  const orders = Array.isArray(o.orders) ? o.orders : [];
  let gmv = 0, paid = 0, refunded = 0, providerExpected = 0;
  const orderDiffs = [];
  for (const od of orders) {
    if (!od) continue;
    const total = Number(od.total_fen) || 0;
    const fund = od.fund || {};
    const pf = Number(fund.paid_fen) || 0;
    const rf = Number(fund.refunded_fen) || 0;
    gmv += total; paid += pf; refunded += rf;
    providerExpected += (Number(od.partner_income_fen) || 0) + (Number(od.tip_total_fen) || 0);
    if (pf !== total) {
      orderDiffs.push({
        diff_key: 'order_paid:' + od._id, type: 'ORDER_PAID_MISMATCH', order_id: od._id,
        expected_fen: total, actual_fen: pf, diff_fen: pf - total,
        reason: '订单总额与用户实付不一致(含历史加时补付口径差异)'
      });
    }
  }
  const ledger = o.ledgerSummary || {};
  const st = o.statement || {};
  const lvs = {
    statement_platform_fee_fen: Number(st.platform_fee_fen) || 0,
    statement_partner_share_fen: Number(st.partner_share_fen) || 0,
    ledger_platform_fee_fen: Number(ledger.platform_fee_fen) || 0,
    ledger_partner_share_fen: Number(ledger.partner_share_fen) || 0
  };
  const lvsOk = lvs.statement_platform_fee_fen === lvs.ledger_platform_fee_fen
    && lvs.statement_partner_share_fen === lvs.ledger_partner_share_fen;
  const withdraw = Number(o.withdrawFen) || 0;
  const diffs = orderDiffs.concat(Array.isArray(o.diffs) ? o.diffs : []);
  return {
    checks: [
      { key: 'order_amount', label: '订单金额 = 用户实付(mock)', ok: gmv === paid, expected_fen: gmv, actual_fen: paid, diff_fen: paid - gmv, order_count: orders.length },
      { key: 'provider_earnings', label: '服务者应得(partner_income+tip) vs 期间已提现', ok: true, informational: true, expected_fen: providerExpected, actual_fen: withdraw, diff_fen: withdraw - providerExpected, note: 'P0 提现无订单/区域关联字段, 按期间全平台 success 提现汇总, 差额为提示项非资金调整' },
      { key: 'ledger_vs_statement', label: '台账汇总 = 对账单', ok: lvsOk, diffs: [lvs] }
    ],
    order_count: orders.length,
    gmv_fen: gmv, paid_fen: paid, refunded_fen: refunded,
    provider_expected_fen: providerExpected, withdraw_fen: withdraw,
    diffs
  };
}

module.exports = {
  SIMULATE_WATERMARK,
  SHARE_BASES, PROVIDER_MODES, ROUNDING_OWNERS, CYCLE_TYPES, REFUND_POLICIES, PENALTY_POLICIES,
  LEDGER_BIZ_TYPES, LEDGER_DIRECTIONS, LEDGER_STATUSES,
  STATEMENT_TYPES, STATEMENT_STATUSES, STATEMENT_TRANSITIONS,
  validateRuleBalance, effectiveRange, windowsOverlap, validateRuleOverlap, nextRuleVersion,
  makeIdempotencyKey, computeRuleSplit, refundReversal,
  summarizeLedger, computePayable, checkStatementBalance, canTransitionStatement,
  validatePeriod, validateAdjustmentReview, buildReconcile
};
