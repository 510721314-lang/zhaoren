// admin-action · 区域联营 TP-5 虚拟台账与结算规则配置中心(演练口径, 不涉真实资金)
// 依据: docs/specs/region-joint-operation-p0-detailed-design-v1.0.md §4(规则配置中心/演练台账)/§5.2(action 契约);
//       docs/specs/region-joint-operation-final-execution-plan-v1.0.md TP-5 行;
//       docs/specs/region-joint-operation-enhancement-spec.md §5.1/§9.
// 口径:
//   - 真源=order_main(partner_income_fen/tip_total_fen/fee_fen)+withdraw_record; settlement 遗留只读不用于 P0 对账(TP-0.1).
//   - 台账只追加: 幂等键 order_id+biz_type+ref_id 唯一; 重放/并发不双记; 退款/取消/违约金走反向分录(不改原分录).
//   - 对账单状态机 draft→confirmed→(disputed→confirmed)*→paid_simulated→closed; closed 不可重算; 演练标识不可关闭.
//   - 调整单 maker≠checker 双人复核; 对账单确认前强制「台账汇总=对账单」平衡校验(STATEMENT_NOT_BALANCED).
//   - 差异入队: 对账差异写 settlement_adjustment(pending, maker='system_reconcile', source='reconcile_auto').
// 共享符号通过 ctx 注入, 禁止反向 require('./index'); 纯规则在规范源 _shared/settlement_rules.js(本地副本 settlement_rules.js).
const crypto = require('crypto');
const R = require('./settlement_rules');

const SIMULATE_WATERMARK = R.SIMULATE_WATERMARK;

function simGuard(event) {
  if (event && (event.simulate_flag === false || event.simulate_flag === 'false')) {
    return '演练标识不可关闭(P0 固定 simulate_flag=true)';
  }
  return '';
}
function toInt(v) {
  if (typeof v === 'number' && Number.isInteger(v)) return v;
  if (typeof v === 'string' && /^-?\d+$/.test(v.trim())) return parseInt(v.trim(), 10);
  return NaN;
}
function validId(s) {
  return typeof s === 'string' && /^[A-Za-z0-9_\-:.]{1,96}$/.test(s);
}
function isDupKeyErr(e) {
  const s = String((e && e.errCode) || '') + ' ' + String((e && e.message) || '') + ' ' + String((e && e.errMsg) || '');
  return /duplicate|E11000|\b11000\b|DUPLICATE_KEY/i.test(s);
}
async function getDoc(ctx, name, id) {
  try {
    const r = await ctx.col(name).doc(id).get();
    const d = r && r.data;
    return d && !d.is_deleted ? d : null;
  } catch (e) {
    return null;
  }
}
async function fetchAll(ctx, name, where, maxRows) {
  const LIM = 500;
  const max = maxRows || 3000;
  const out = [];
  for (let skip = 0; skip < max; skip += LIM) {
    const r = await ctx.col(name).where(where).orderBy('created_at', 'asc').skip(skip).limit(LIM).get();
    const rows = (r && r.data) || [];
    for (const x of rows) out.push(x);
    if (rows.length < LIM) break;
  }
  return out.slice(0, max);
}
function occTimeOfOrder(o) {
  const fund = o && o.fund ? o.fund : {};
  return Number(fund.settled_at) || Number(o && o.service_completed_at) || Number(o && o.evaluated_at)
    || Number(o && o.updated_at) || Number(o && o.created_at) || 0;
}
function occTimeOfLedger(r) {
  return Number(r && r.occurred_at != null ? r.occurred_at : (r && r.created_at)) || 0;
}
function pickRuleFields(src) {
  const s = src || {};
  return {
    rule_name: String(s.rule_name || '').slice(0, 60),
    platform_fee_rate_bp: toInt(s.platform_fee_rate_bp),
    partner_share_rate_bp: s.partner_share_rate_bp == null ? 0 : toInt(s.partner_share_rate_bp),
    provider_share_mode: s.provider_share_mode || 'remainder',
    provider_rate_bp: s.provider_rate_bp == null ? 0 : toInt(s.provider_rate_bp),
    share_base: s.share_base || 'gmv',
    settlement_cycle_type: s.settlement_cycle_type || 'month',
    cycle_day: s.cycle_day == null ? 1 : toInt(s.cycle_day),
    fee_base: s.fee_base || 'gmv',
    rounding_mode: s.rounding_mode || 'provider',
    tax_rate_bp: s.tax_rate_bp == null ? 0 : toInt(s.tax_rate_bp),
    tax_bearer: s.tax_bearer || 'platform',
    invoice_issuer: s.invoice_issuer || 'platform',
    invoice_type: s.invoice_type || 'none',
    refund_offset_policy: s.refund_offset_policy || 'proportional',
    cancel_penalty_policy: s.cancel_penalty_policy || 'none',
    penalty_allocation: s.penalty_allocation || 'platform',
    effective_from: s.effective_from == null || s.effective_from === '' ? null : Number(s.effective_from),
    effective_to: s.effective_to == null || s.effective_to === '' ? null : Number(s.effective_to),
    contract_ref: String(s.contract_ref || '').slice(0, 64)
  };
}

// ───────── 结算规则配置中心: get / set / publish / rollback ─────────
async function settlement_rule_get(ctx) {
  const { event, col, _, ok, fail, assertRegionScope, adminScope } = ctx;
  const regionId = String(event.region_id || '').trim();
  const orgIdIn = String(event.org_id || '').trim();
  if (!regionId) return fail('SETTLEMENT_RULE_BAD_FIELD', 'region_id 必填');
  const scopeErr = assertRegionScope(regionId, orgIdIn);
  if (scopeErr) return scopeErr;
  if (!adminScope) return fail('scope_fail_closed', '账号无有效权限作用域, 已拒绝(fail-closed)');
  const orgId = adminScope.is_platform ? orgIdIn : String(adminScope.org_id || '');
  const q = { region_id: regionId, is_deleted: _.neq(true) };
  if (orgId) q.org_id = orgId;
  const rows = await fetchAll(ctx, 'region_settlement_rule', q, 100);
  let list = rows;
  if (event.version != null && event.version !== '') {
    const v = toInt(event.version);
    list = rows.filter((r) => Number(r.version) === v);
  }
  list = list.slice().sort((a, b) => (Number(b.version) || 0) - (Number(a.version) || 0));
  return ok({
    region_id: regionId, org_id: orgId, list,
    simulate_flag: true, watermark: SIMULATE_WATERMARK
  });
}

async function settlement_rule_set(ctx) {
  const { event, col, _, now, ok, fail, assertRegionScope, operatorAccount, operatorRole, openid, logEvent } = ctx;
  const sErr = simGuard(event);
  if (sErr) return fail('SIMULATE_FLAG_IMMUTABLE', sErr);
  const regionId = String(event.region_id || '').trim();
  const orgId = String(event.org_id || '').trim();
  if (!regionId || !orgId) return fail('SETTLEMENT_RULE_BAD_FIELD', 'region_id/org_id 必填');
  const scopeErr = assertRegionScope(regionId, orgId, 'settlement.rule.write');
  if (scopeErr) return scopeErr;
  if (!validId(regionId) || !validId(orgId)) return fail('SETTLEMENT_RULE_BAD_FIELD', 'region_id/org_id 格式不正确');
  const fields = pickRuleFields(event);
  const bal = R.validateRuleBalance(fields);
  if (!bal.ok) return fail(bal.code, bal.msg);
  const rows = await fetchAll(ctx, 'region_settlement_rule', { region_id: regionId, org_id: orgId, is_deleted: _.neq(true) }, 100);
  const ruleId = String(event.rule_id || (rows[0] && rows[0].rule_id) || ('RULE_' + regionId + '_' + orgId)).slice(0, 64);
  const version = R.nextRuleVersion(rows);
  const draft = Object.assign({
    rule_id: ruleId, region_id: regionId, org_id: orgId, version,
    status: 'draft', created_by: operatorAccount || operatorRole || openid || '',
    created_at: now, updated_at: now, is_deleted: false, simulate_flag: true
  }, fields);
  const overlap = R.validateRuleOverlap(draft, rows);
  if (!overlap.ok) return fail(overlap.code, overlap.msg);
  const docId = ruleId.toLowerCase() + '_v' + version;
  draft._id = docId;
  try {
    await col('region_settlement_rule').add({ data: draft });
  } catch (e) {
    if (isDupKeyErr(e)) return fail('SETTLEMENT_RULE_VERSION_CONFLICT', '规则版本已存在(并发版本冲突)');
    return fail('SETTLEMENT_RULE_WRITE_FAILED', '规则写入失败: ' + ((e && e.message) || e));
  }
  await logEvent('P2', 'settlement_rule_set', openid, {
    rule_id: ruleId, region_id: regionId, org_id: orgId, version,
    platform_fee_rate_bp: fields.platform_fee_rate_bp, partner_share_rate_bp: fields.partner_share_rate_bp,
    provider_rate_bp: fields.provider_rate_bp, share_base: fields.share_base, by: operatorAccount || operatorRole
  });
  return ok({ rule: draft, simulate_flag: true, watermark: SIMULATE_WATERMARK });
}

async function settlement_rule_publish(ctx) {
  const { event, col, _, now, ok, fail, assertRegionScope, operatorAccount, operatorRole, openid, logEvent } = ctx;
  const sErr = simGuard(event);
  if (sErr) return fail('SIMULATE_FLAG_IMMUTABLE', sErr);
  const regionId = String(event.region_id || '').trim();
  const orgId = String(event.org_id || '').trim();
  const version = toInt(event.version);
  if (!regionId || !orgId || !Number.isInteger(version)) return fail('SETTLEMENT_RULE_BAD_FIELD', 'region_id/org_id/version 必填');
  const scopeErr = assertRegionScope(regionId, orgId, 'settlement.rule.write');
  if (scopeErr) return scopeErr;
  const rows = await fetchAll(ctx, 'region_settlement_rule', { region_id: regionId, org_id: orgId, is_deleted: _.neq(true) }, 100);
  const target = rows.find((r) => Number(r.version) === version && (!event.rule_id || r.rule_id === event.rule_id));
  if (!target) return fail('SETTLEMENT_RULE_NOT_FOUND', '目标规则版本不存在');
  if (target.status === 'active') {
    return ok({ rule: target, status: 'active', idempotent: true, simulate_flag: true, watermark: SIMULATE_WATERMARK });
  }
  if (target.status !== 'draft') return fail('SETTLEMENT_RULE_BAD_STATUS', '仅 draft 规则可发布(归档版本只读)');
  const bal = R.validateRuleBalance(target);
  if (!bal.ok) return fail(bal.code, bal.msg);
  const overlap = R.validateRuleOverlap(target, rows);
  if (!overlap.ok) return fail(overlap.code, overlap.msg);
  const prev = rows.filter((r) => r.status === 'active' && Number(r.version) !== version);
  // CAS 发布: draft → active; 失败即版本冲突(并发)
  const pub = await col('region_settlement_rule').where({ _id: target._id, status: 'draft' }).update({
    data: { status: 'active', published_by: operatorAccount || operatorRole || openid || '', published_at: now, updated_at: now }
  });
  if (!pub || !pub.stats || pub.stats.updated !== 1) return fail('SETTLEMENT_RULE_VERSION_CONFLICT', '规则发布并发冲突, 请重试');
  // 旧 active 归档(仅状态/归档时间元数据, 不改内容=归档不改历史)
  const archived = [];
  for (const p of prev) {
    const ar = await col('region_settlement_rule').where({ _id: p._id, status: 'active' }).update({
      data: { status: 'archived', archived_at: now, updated_at: now }
    });
    if (ar && ar.stats && ar.stats.updated === 1) archived.push(Number(p.version));
  }
  await logEvent('P2', 'settlement_rule_publish', openid, {
    rule_id: target.rule_id, region_id: regionId, org_id: orgId, version, archived_versions: archived,
    by: operatorAccount || operatorRole
  });
  return ok({ rule_id: target.rule_id, version, status: 'active', archived_versions: archived, simulate_flag: true, watermark: SIMULATE_WATERMARK });
}

async function settlement_rule_rollback(ctx) {
  const { event, col, _, now, ok, fail, assertRegionScope, operatorAccount, operatorRole, openid, logEvent } = ctx;
  const sErr = simGuard(event);
  if (sErr) return fail('SIMULATE_FLAG_IMMUTABLE', sErr);
  const regionId = String(event.region_id || '').trim();
  const orgId = String(event.org_id || '').trim();
  const toVersion = toInt(event.to_version);
  if (!regionId || !orgId || !Number.isInteger(toVersion)) return fail('SETTLEMENT_RULE_BAD_FIELD', 'region_id/org_id/to_version 必填');
  const scopeErr = assertRegionScope(regionId, orgId, 'settlement.rule.write');
  if (scopeErr) return scopeErr;
  const rows = await fetchAll(ctx, 'region_settlement_rule', { region_id: regionId, org_id: orgId, is_deleted: _.neq(true) }, 100);
  const target = rows.find((r) => Number(r.version) === toVersion && (!event.rule_id || r.rule_id === event.rule_id));
  if (!target) return fail('SETTLEMENT_RULE_NOT_FOUND', '回滚目标版本不存在');
  const fields = pickRuleFields(target);
  const bal = R.validateRuleBalance(fields);
  if (!bal.ok) return fail(bal.code, bal.msg);
  const ruleId = target.rule_id;
  const version = R.nextRuleVersion(rows);
  const docId = ruleId.toLowerCase() + '_v' + version;
  const doc = Object.assign({
    _id: docId, rule_id: ruleId, region_id: regionId, org_id: orgId, version,
    status: 'active', rolled_back_from: toVersion,
    created_by: operatorAccount || operatorRole || openid || '',
    created_at: now, updated_at: now, is_deleted: false, simulate_flag: true
  }, fields);
  try {
    await col('region_settlement_rule').add({ data: doc });
  } catch (e) {
    if (isDupKeyErr(e)) return fail('SETTLEMENT_RULE_VERSION_CONFLICT', '规则版本已存在(并发版本冲突)');
    return fail('SETTLEMENT_RULE_WRITE_FAILED', '规则回滚写入失败: ' + ((e && e.message) || e));
  }
  const archived = [];
  for (const p of rows) {
    if (p.status !== 'active') continue;
    const ar = await col('region_settlement_rule').where({ _id: p._id, status: 'active' }).update({
      data: { status: 'archived', archived_at: now, updated_at: now }
    });
    if (ar && ar.stats && ar.stats.updated === 1) archived.push(Number(p.version));
  }
  await logEvent('P2', 'settlement_rule_rollback', openid, {
    rule_id: ruleId, region_id: regionId, org_id: orgId, new_version: version, rolled_back_from: toVersion,
    archived_versions: archived, by: operatorAccount || operatorRole
  });
  return ok({ rule_id: ruleId, version, status: 'active', rolled_back_from: toVersion, archived_versions: archived, simulate_flag: true, watermark: SIMULATE_WATERMARK });
}

// ───────── 台账只读列表(scope 过滤 + 水印) ─────────
async function ledger_list(ctx) {
  const { event, col, _, ok, fail, pager, assertRegionScope, adminScope } = ctx;
  const regionIdIn = String(event.region_id || '').trim();
  const orgIdIn = String(event.org_id || '').trim();
  const scopeErr = assertRegionScope(regionIdIn, orgIdIn, 'ledger.read');
  if (scopeErr) return scopeErr;
  if (!adminScope) return fail('scope_fail_closed', '账号无有效权限作用域, 已拒绝(fail-closed)');
  const q = { is_deleted: _.neq(true) };
  if (!adminScope.is_platform) {
    q.region_id = _.in(adminScope.region_ids.slice());
    q.org_id = adminScope.org_id;
  } else {
    if (regionIdIn) q.region_id = regionIdIn;
    if (orgIdIn) q.org_id = orgIdIn;
  }
  if (event.order_id) q.order_id = String(event.order_id);
  if (event.biz_type) {
    if (R.LEDGER_BIZ_TYPES.indexOf(event.biz_type) < 0) return fail('LEDGER_BAD_FILTER', 'biz_type 不合法');
    q.biz_type = event.biz_type;
  }
  if (event.status) q.status = String(event.status);
  const pg = pager(event);
  const query = col('settlement_ledger').where(q);
  const [totalR, rows] = await Promise.all([
    query.count().catch(() => ({ total: 0 })),
    query.orderBy('created_at', 'desc').skip(pg.skip).limit(pg.size).get().catch(() => ({ data: [] }))
  ]);
  const list = (rows.data || []).map((r) => ({
    ledger_id: r.ledger_id || r._id, order_id: r.order_id, demand_id: r.demand_id || '',
    region_id: r.region_id, city_code: r.city_code || '', org_id: r.org_id,
    rule_version: r.rule_version == null ? null : r.rule_version,
    biz_type: r.biz_type, direction: r.direction, amount_fen: r.amount_fen, currency: r.currency || 'CNY',
    status: r.status, simulate_flag: true, idempotency_key: r.idempotency_key,
    ref_type: r.ref_type || '', ref_id: r.ref_id || '',
    target_biz_type: r.target_biz_type || '', occurred_at: r.occurred_at || null, created_at: r.created_at
  }));
  return ok({
    list, total: totalR.total || 0, page: pg.page, has_more: pg.page * pg.size < (totalR.total || 0),
    simulate_flag: true, watermark: SIMULATE_WATERMARK
  });
}

// ───────── 对账单生成(幂等; draft 可重算, confirmed/disputed 锁定, closed 终态拒绝) ─────────
async function statement_generate_async(ctx) {
  const { event, col, _, now, ok, fail, operatorAccount, operatorRole, openid, logEvent, getConfig, assertRegionScope } = ctx;
  const sErr = simGuard(event);
  if (sErr) return fail('SIMULATE_FLAG_IMMUTABLE', sErr);
  const type = String(event.statement_type || '');
  const regionId = String(event.region_id || '').trim();
  const orgId = String(event.org_id || '').trim();
  const periodType = String(event.period_type || 'month');
  if (R.STATEMENT_TYPES.indexOf(type) < 0) return fail('STATEMENT_BAD_TYPE', 'statement_type 仅支持 partner/platform');
  if (!regionId || !orgId) return fail('STATEMENT_BAD_PARAM', 'region_id/org_id 必填');
  if (R.CYCLE_TYPES.indexOf(periodType) < 0) return fail('STATEMENT_BAD_PERIOD', 'period_type 仅支持 week/month/per_order/custom');
  const pv = R.validatePeriod({ period_start: toInt(event.period_start), period_end: toInt(event.period_end) });
  if (!pv.ok) return fail(pv.code, pv.msg);
  const scopeErr = assertRegionScope(regionId, orgId, 'ledger.adjust');
  if (scopeErr) return scopeErr;
  const periodStart = pv.period_start, periodEnd = pv.period_end;
  const stId = 'st_' + crypto.createHash('sha1').update([type, orgId, regionId, periodStart, periodEnd].join('|')).digest('hex').slice(0, 24);
  const existing = await getDoc(ctx, 'settlement_statement', stId);
  if (existing) {
    if (existing.status === 'closed') return fail('STATEMENT_CLOSED', '对账单已关闭, 不可重算(更正走调整单/新周期)');
    if (existing.status !== 'draft') return fail('STATEMENT_LOCKED', '对账单已确认, 不可重算(差异走调整单)');
  }
  // ① 订单(口径同 finance_stats incomeBase: S8/S9/S10 已结算)
  let allOrders;
  try {
    allOrders = await fetchAll(ctx, 'order_main', {
      region_id: regionId, org_id: orgId, status: _.in(['S8', 'S9', 'S10']), is_deleted: _.neq(true)
    }, 5000);
  } catch (e) {
    return fail('STATEMENT_QUERY_FAILED', '订单查询失败: ' + ((e && e.message) || e));
  }
  const orders = allOrders.filter((o) => { const t = occTimeOfOrder(o); return t >= periodStart && t < periodEnd; });
  // ② 规则版本快照(region+org 全部版本)
  const ruleRows = await fetchAll(ctx, 'region_settlement_rule', { region_id: regionId, org_id: orgId, is_deleted: _.neq(true) }, 200).catch(() => []);
  const ruleByVersion = {};
  ruleRows.forEach((r) => { if (r && r.version != null) ruleByVersion[r.version] = r; });
  // ③ 既有台账(幂等判重 + 反向分录基数 + 期间汇总)
  let existingLedger;
  try {
    existingLedger = await fetchAll(ctx, 'settlement_ledger', { org_id: orgId, region_id: regionId, is_deleted: _.neq(true) }, 10000);
  } catch (e) {
    return fail('STATEMENT_QUERY_FAILED', '台账查询失败: ' + ((e && e.message) || e));
  }
  const allRows = existingLedger.slice();
  const postedKeys = new Set(allRows.map((r) => r.idempotency_key).filter(Boolean));
  let posted = 0, skipped = 0;
  const diffs = [];
  const mkEntry = (o) => {
    const key = R.makeIdempotencyKey(o.orderId, o.bizType, o.refId);
    if (!key) return null;
    const id = 'lg_' + crypto.createHash('sha1').update(key).digest('hex').slice(0, 24);
    return {
      _id: id, ledger_id: id, order_id: o.orderId, demand_id: o.demandId || '',
      region_id: regionId, city_code: o.cityCode || '', org_id: orgId,
      rule_version: o.ruleVersion == null ? null : o.ruleVersion,
      biz_type: o.bizType, direction: o.direction, amount_fen: o.amountFen, currency: 'CNY',
      status: 'settled_mock', simulate_flag: true,
      idempotency_key: key, ref_type: o.refType, ref_id: o.refId,
      target_biz_type: o.targetBizType || '',
      occurred_at: o.occurredAt, created_at: now, created_by: operatorAccount || operatorRole || openid || '',
      is_deleted: false
    };
  };
  const postEntry = async (doc) => {
    if (!doc) return 'skipped';
    if (postedKeys.has(doc.idempotency_key)) { skipped++; return 'skipped'; }
    try {
      await col('settlement_ledger').add({ data: doc });
      postedKeys.add(doc.idempotency_key);
      allRows.push(doc);
      posted++;
      return 'posted';
    } catch (e) {
      if (isDupKeyErr(e)) { // 唯一索引冲突=已入账(并发/重放), 幂等跳过不双记
        postedKeys.add(doc.idempotency_key);
        skipped++;
        return 'dupe';
      }
      throw e;
    }
  };
  // ④ 订单完成入账: platform_fee(真源 order.fee_fen) + partner_share(按规则快照); 规则不符入差异队列
  let cfg = null;
  let refundFen = 0;
  try {
    for (const order of orders) {
      const totalFen = Math.round(Number(order.total_fen) || 0);
      const rv = order.settlement_rule_version == null ? null : order.settlement_rule_version;
      let rule = rv != null ? ruleByVersion[rv] : null;
      if (!rule && rv == null) {
        if (!cfg) cfg = await getConfig();
        const gRate = Number.isFinite(Number(cfg && cfg.platform_fee_rate_fen)) ? Number(cfg.platform_fee_rate_fen) : 1000;
        rule = { platform_fee_rate_bp: gRate, partner_share_rate_bp: 0, provider_share_mode: 'remainder', provider_rate_bp: 0, share_base: 'gmv', rounding_mode: 'provider' };
      }
      if (!rule) {
        diffs.push({ diff_key: 'rule_missing:' + order._id, type: 'RULE_MISSING', order_id: order._id, expected_fen: 0, actual_fen: Number(order.fee_fen) || 0, diff_fen: 0, reason: '订单规则版本快照缺失(版本 ' + rv + ')' });
        continue;
      }
      const split = R.computeRuleSplit(totalFen, rule);
      if (!split.ok) {
        diffs.push({ diff_key: 'rule_invalid:' + order._id, type: 'RULE_INVALID', order_id: order._id, expected_fen: 0, actual_fen: Number(order.fee_fen) || 0, diff_fen: 0, reason: split.msg || '规则快照不平衡' });
        continue;
      }
      const bookedFee = Math.round(Number(order.fee_fen) || 0);
      if (bookedFee !== split.platform_fee_fen) {
        diffs.push({
          diff_key: 'fee_mismatch:' + order._id, type: 'LEDGER_PLATFORM_FEE_MISMATCH', order_id: order._id,
          expected_fen: split.platform_fee_fen, actual_fen: bookedFee, diff_fen: bookedFee - split.platform_fee_fen,
          reason: '订单 fee_fen 与规则快照应算平台费不一致'
        });
      }
      const t = occTimeOfOrder(order);
      if (bookedFee > 0) {
        await postEntry(mkEntry({
          orderId: order._id, demandId: order.demand_id, cityCode: order.city_code,
          bizType: 'platform_fee', direction: 'credit', amountFen: bookedFee,
          refType: 'order', refId: order._id, occurredAt: t, ruleVersion: rv
        }));
      }
      if (split.partner_share_fen > 0) {
        await postEntry(mkEntry({
          orderId: order._id, demandId: order.demand_id, cityCode: order.city_code,
          bizType: 'partner_share', direction: 'credit', amountFen: split.partner_share_fen,
          refType: 'order', refId: order._id, occurredAt: t, ruleVersion: rv
        }));
      }
    }
    // ⑤ 退款反向分录(只追加; 幂等键 ref_id=tx._id:target; 累计不超过原分录)
    const refundTxns = event.include_refunds === false ? [] : await fetchAll(ctx, 'pay_transaction', {
      type: 'refund', status: 'success', is_deleted: _.neq(true),
      created_at: _.gte(periodStart).and(_.lt(periodEnd))
    }, 2000).catch(() => []);
    const allOrdersMap = {};
    allOrders.forEach((o) => { allOrdersMap[o._id] = o; });
    const missingOrderIds = [];
    for (const tx of refundTxns) {
      if (!tx || !tx.order_id) continue;
      if (!allOrdersMap[tx.order_id] && missingOrderIds.indexOf(tx.order_id) < 0) missingOrderIds.push(tx.order_id);
    }
    if (missingOrderIds.length) {
      const extra = await fetchAll(ctx, 'order_main', { _id: _.in(missingOrderIds.slice(0, 50)), is_deleted: _.neq(true) }, 100).catch(() => []);
      extra.forEach((o) => { allOrdersMap[o._id] = o; });
    }
    for (const tx of refundTxns) {
      const order = allOrdersMap[tx.order_id];
      if (!order || order.region_id !== regionId || (order.org_id || '') !== orgId) continue;
      const refundFenTx = Math.round(Number(tx.refund_fen != null ? tx.refund_fen : tx.amount_fen) || 0);
      refundFen += refundFenTx;
      const origRows = allRows.filter((r) => r && r.order_id === tx.order_id && !r.is_deleted);
      let origP = 0, origQ = 0, usedP = 0, usedQ = 0;
      for (const r of origRows) {
        const amt = Math.round(Number(r.amount_fen) || 0);
        if (r.biz_type === 'platform_fee' && r.direction === 'credit') origP += amt;
        else if (r.biz_type === 'partner_share' && r.direction === 'credit') origQ += amt;
        else if (r.biz_type === 'refund_reverse' && r.direction === 'debit') {
          if (r.target_biz_type === 'partner_share') usedQ += amt; else usedP += amt;
        }
      }
      if (origP === 0 && origQ === 0) continue; // 未入账订单(如结算前退款)无反向分录
      const rv = order.settlement_rule_version == null ? null : order.settlement_rule_version;
      const rule = rv != null ? ruleByVersion[rv] : null;
      const rev = R.refundReversal({
        originalPlatformFeeFen: origP, originalPartnerShareFen: origQ,
        paidFen: Math.round(Number(order.fund && order.fund.paid_fen) || Number(order.total_fen) || 0),
        refundFen: refundFenTx,
        alreadyReversedPlatformFen: usedP, alreadyReversedPartnerFen: usedQ,
        policy: (rule && rule.refund_offset_policy) || 'proportional'
      });
      const occurredAt = Number(tx.paid_at) || Number(tx.created_at) || now;
      if (rev.platform_fee_fen > 0) {
        await postEntry(mkEntry({
          orderId: tx.order_id, demandId: order.demand_id, cityCode: order.city_code,
          bizType: 'refund_reverse', direction: 'debit', amountFen: rev.platform_fee_fen,
          refType: 'pay_transaction', refId: tx._id + ':platform_fee', targetBizType: 'platform_fee',
          occurredAt, ruleVersion: rv
        }));
      }
      if (rev.partner_share_fen > 0) {
        await postEntry(mkEntry({
          orderId: tx.order_id, demandId: order.demand_id, cityCode: order.city_code,
          bizType: 'refund_reverse', direction: 'debit', amountFen: rev.partner_share_fen,
          refType: 'pay_transaction', refId: tx._id + ':partner_share', targetBizType: 'partner_share',
          occurredAt, ruleVersion: rv
        }));
      }
    }
  } catch (e) {
    return fail('LEDGER_WRITE_FAILED', '台账分录写入失败: ' + ((e && e.message) || e));
  }
  // ⑥ 期间台账汇总 → 对账单金额
  const periodRows = allRows.filter((r) => r && !r.is_deleted
    && r.org_id === orgId && r.region_id === regionId
    && occTimeOfLedger(r) >= periodStart && occTimeOfLedger(r) < periodEnd);
  const summary = R.summarizeLedger(periodRows);
  // ⑦ 既有调整单(已批准计入 adjustment_fen; 差异队列幂等入队)
  const adjRows = await fetchAll(ctx, 'settlement_adjustment', { statement_id: stId, is_deleted: _.neq(true) }, 500).catch(() => []);
  const adjIds = new Set(adjRows.map((a) => a.adj_id || a._id));
  let adjustmentFen = 0;
  for (const a of adjRows) if (a && a.status === 'approved') adjustmentFen += Math.round(Number(a.amount_fen) || 0);
  // ⑧ 对账清单(唯一对账清单 P0 可核对项) + 期间提现(提示项) → 差异队列(幂等入队)
  let withdrawFen = 0;
  try {
    const wds = await fetchAll(ctx, 'withdraw_record', {
      status: 'success', is_deleted: _.neq(true),
      created_at: _.gte(periodStart).and(_.lt(periodEnd))
    }, 2000);
    for (const w of wds) withdrawFen += Math.round(Number(w.amount_fen) || 0);
  } catch (e) {
    withdrawFen = 0;
  }
  const gmvFen = orders.reduce((s, o) => s + Math.round(Number(o.total_fen) || 0), 0);
  const totals = { platform_fee_fen: summary.platform_fee_fen, partner_share_fen: summary.partner_share_fen };
  const payableFen = R.computePayable(type, totals, adjustmentFen);
  const baseReconcile = R.buildReconcile({
    orders, diffs, ledgerSummary: summary,
    statement: { platform_fee_fen: totals.platform_fee_fen, partner_share_fen: totals.partner_share_fen },
    withdrawFen
  });
  let queued = 0;
  const adjustedDiffs = (baseReconcile.diffs || []).map((d) => {
    const adjId = 'adj_' + crypto.createHash('sha1').update(stId + '|' + d.diff_key).digest('hex').slice(0, 24);
    return Object.assign({ adj_id: adjId, queued: adjIds.has(adjId) }, d);
  });
  for (const d of adjustedDiffs) {
    if (d.queued) continue;
    try {
      await col('settlement_adjustment').add({
        data: {
          _id: d.adj_id, adj_id: d.adj_id, statement_id: stId, org_id: orgId, region_id: regionId,
          amount_fen: Math.round(Number(d.diff_fen) || 0),
          reason: '[' + d.type + '] ' + (d.reason || '') + (d.order_id ? ' (order ' + d.order_id + ')' : ''),
          evidence_file_ids: [], maker: 'system_reconcile', checker: '',
          status: 'pending', source: 'reconcile_auto', diff_key: d.diff_key, order_id: d.order_id || '',
          created_at: now, updated_at: now, is_deleted: false, simulate_flag: true
        }
      });
      adjIds.add(d.adj_id);
      queued++;
    } catch (e) {
      if (!isDupKeyErr(e)) throw e;
    }
  }
  const reconcile = Object.assign({}, baseReconcile, { diffs: adjustedDiffs, refund_fen: refundFen });
  const ruleVersions = [];
  periodRows.forEach((r) => { if (r.rule_version != null && ruleVersions.indexOf(r.rule_version) < 0) ruleVersions.push(r.rule_version); });
  const stDoc = {
    _id: stId, statement_id: stId, statement_type: type, org_id: orgId, region_id: regionId,
    period_type: periodType, period_start: periodStart, period_end: periodEnd,
    rule_versions: ruleVersions,
    gmv_fen: gmvFen, refund_fen: refundFen,
    platform_fee_fen: totals.platform_fee_fen, partner_share_fen: totals.partner_share_fen,
    adjustment_fen: adjustmentFen, payable_fen: payableFen,
    status: 'draft', simulate_flag: true, watermark: SIMULATE_WATERMARK,
    gen_status: 'success', generated_at: now, generated_by: operatorAccount || operatorRole || openid || '',
    confirmed_by: '', confirmed_at: null, paid_ref: '', simulated_paid_at: null, closed_by: '', closed_at: null,
    reconcile, created_at: now, updated_at: now, is_deleted: false
  };
  if (existing) {
    const up = await col('settlement_statement').where({ _id: stId, status: 'draft' }).update({
      data: {
        rule_versions: ruleVersions, gmv_fen: gmvFen, refund_fen: refundFen,
        platform_fee_fen: totals.platform_fee_fen, partner_share_fen: totals.partner_share_fen,
        adjustment_fen: adjustmentFen, payable_fen: payableFen,
        gen_status: 'success', generated_at: now, generated_by: stDoc.generated_by,
        reconcile, simulate_flag: true, watermark: SIMULATE_WATERMARK, updated_at: now
      }
    });
    if (!up || !up.stats || up.stats.updated !== 1) return fail('STATEMENT_LOCKED', '对账单状态已变更, 不可重算');
  } else {
    try {
      await col('settlement_statement').add({ data: stDoc });
    } catch (e) {
      if (isDupKeyErr(e)) return fail('STATEMENT_LOCKED', '对账单并发生成冲突, 请重试');
      return fail('STATEMENT_WRITE_FAILED', '对账单写入失败: ' + ((e && e.message) || e));
    }
  }
  await logEvent('P2', 'statement_generate', openid, {
    statement_id: stId, statement_type: type, region_id: regionId, org_id: orgId,
    period_start: periodStart, period_end: periodEnd, posted, skipped, queued_diffs: queued,
    payable_fen: payableFen, by: operatorAccount || operatorRole
  });
  return ok({
    statement: Object.assign({}, stDoc, { reconcile }),
    posted, skipped, queued_diffs: queued,
    simulate_flag: true, watermark: SIMULATE_WATERMARK
  });
}

// ───────── 对账单轮询 / 详情 / 列表 ─────────
async function statement_poll(ctx) {
  const { event, ok, fail, assertRegionScope } = ctx;
  const stId = String(event.statement_id || '').trim();
  if (!validId(stId)) return fail('STATEMENT_NOT_FOUND', '对账单不存在');
  const doc = await getDoc(ctx, 'settlement_statement', stId);
  if (!doc) return fail('STATEMENT_NOT_FOUND', '对账单不存在');
  const scopeErr = assertRegionScope(doc.region_id, doc.org_id, 'ledger.read');
  if (scopeErr) return scopeErr;
  return ok({
    statement_id: stId, status: doc.status, gen_status: doc.gen_status || 'success',
    generated_at: doc.generated_at || null, payable_fen: doc.payable_fen || 0,
    simulate_flag: true, watermark: SIMULATE_WATERMARK
  });
}

async function statement_get(ctx) {
  const { event, _, ok, fail, assertRegionScope, adminScope } = ctx;
  const stId = String(event.statement_id || '').trim();
  if (!validId(stId)) return fail('STATEMENT_NOT_FOUND', '对账单不存在');
  const doc = await getDoc(ctx, 'settlement_statement', stId);
  if (!doc) return fail('STATEMENT_NOT_FOUND', '对账单不存在');
  const scopeErr = assertRegionScope(doc.region_id, doc.org_id, 'ledger.read');
  if (scopeErr) return scopeErr;
  if (!adminScope) return fail('scope_fail_closed', '账号无有效权限作用域, 已拒绝(fail-closed)');
  const adjs = await fetchAll(ctx, 'settlement_adjustment', { statement_id: stId, is_deleted: _.neq(true) }, 200).catch(() => []);
  return ok({
    statement: Object.assign({}, doc, { simulate_flag: true, watermark: SIMULATE_WATERMARK }),
    adjustments: adjs.map((a) => ({
      adj_id: a.adj_id || a._id, amount_fen: a.amount_fen, reason: a.reason || '',
      maker: a.maker || '', checker: a.checker || '', status: a.status, source: a.source || 'manual',
      created_at: a.created_at, checked_at: a.checked_at || null
    })),
    simulate_flag: true, watermark: SIMULATE_WATERMARK
  });
}

async function statement_list(ctx) {
  const { event, col, _, ok, fail, pager, assertRegionScope, adminScope } = ctx;
  const regionIdIn = String(event.region_id || '').trim();
  const orgIdIn = String(event.org_id || '').trim();
  const scopeErr = assertRegionScope(regionIdIn, orgIdIn, 'ledger.read');
  if (scopeErr) return scopeErr;
  if (!adminScope) return fail('scope_fail_closed', '账号无有效权限作用域, 已拒绝(fail-closed)');
  const q = { is_deleted: _.neq(true) };
  if (!adminScope.is_platform) {
    q.region_id = _.in(adminScope.region_ids.slice());
    q.org_id = adminScope.org_id;
  } else {
    if (regionIdIn) q.region_id = regionIdIn;
    if (orgIdIn) q.org_id = orgIdIn;
  }
  if (event.status) q.status = String(event.status);
  if (event.statement_type) q.statement_type = String(event.statement_type);
  const pg = pager(event);
  const query = col('settlement_statement').where(q);
  const [totalR, rows] = await Promise.all([
    query.count().catch(() => ({ total: 0 })),
    query.orderBy('created_at', 'desc').skip(pg.skip).limit(pg.size).get().catch(() => ({ data: [] }))
  ]);
  const list = (rows.data || []).map((d) => ({
    statement_id: d.statement_id || d._id, statement_type: d.statement_type, org_id: d.org_id, region_id: d.region_id,
    period_type: d.period_type, period_start: d.period_start, period_end: d.period_end,
    gmv_fen: d.gmv_fen || 0, refund_fen: d.refund_fen || 0,
    platform_fee_fen: d.platform_fee_fen || 0, partner_share_fen: d.partner_share_fen || 0,
    adjustment_fen: d.adjustment_fen || 0, payable_fen: d.payable_fen || 0,
    status: d.status, simulate_flag: true, generated_at: d.generated_at || null, paid_ref: d.paid_ref || ''
  }));
  return ok({
    list, total: totalR.total || 0, page: pg.page, has_more: pg.page * pg.size < (totalR.total || 0),
    simulate_flag: true, watermark: SIMULATE_WATERMARK
  });
}

// ───────── 对账单状态流转(confirm/dispute/simulate_pay/close) ─────────
async function _recomputeLedgerForStatement(ctx, doc) {
  const rows = await fetchAll(ctx, 'settlement_ledger', { org_id: doc.org_id, region_id: doc.region_id, is_deleted: ctx._.neq(true) }, 10000);
  const periodRows = rows.filter((r) => r && !r.is_deleted
    && occTimeOfLedger(r) >= Number(doc.period_start) && occTimeOfLedger(r) < Number(doc.period_end));
  return R.summarizeLedger(periodRows);
}
async function statement_confirm(ctx) {
  const { event, col, now, ok, fail, assertRegionScope, operatorAccount, operatorRole, openid, logEvent } = ctx;
  const sErr = simGuard(event);
  if (sErr) return fail('SIMULATE_FLAG_IMMUTABLE', sErr);
  const stId = String(event.statement_id || '').trim();
  if (!validId(stId)) return fail('STATEMENT_NOT_FOUND', '对账单不存在');
  const doc = await getDoc(ctx, 'settlement_statement', stId);
  if (!doc) return fail('STATEMENT_NOT_FOUND', '对账单不存在');
  const scopeErr = assertRegionScope(doc.region_id, doc.org_id, 'ledger.adjust');
  if (scopeErr) return scopeErr;
  const tr = R.canTransitionStatement(doc.status, 'confirmed');
  if (!tr.ok) return fail(tr.code, tr.msg);
  if (doc.status !== 'draft' && doc.status !== 'disputed') return fail('STATEMENT_BAD_TRANSITION', '仅 draft/disputed 对账单可确认');
  const summary = await _recomputeLedgerForStatement(ctx, doc);
  const bal = R.checkStatementBalance(doc, summary);
  if (!bal.ok) return fail('STATEMENT_NOT_BALANCED', bal.msg + ': ' + JSON.stringify(bal.diffs));
  const updatedBy = operatorAccount || operatorRole || openid || '';
  const up = await col('settlement_statement').where({ _id: stId, status: doc.status }).update({
    data: { status: 'confirmed', confirmed_by: updatedBy, confirmed_at: now, updated_at: now, gen_status: 'success' }
  });
  if (!up || !up.stats || up.stats.updated !== 1) return fail('STATEMENT_BAD_TRANSITION', '对账单状态并发冲突, 请重试');
  await logEvent('P2', 'statement_confirm', openid, {
    statement_id: stId, from: doc.status, to: 'confirmed', payable_fen: doc.payable_fen || 0, by: updatedBy
  });
  return ok({
    statement_id: stId, status: 'confirmed', confirmed_by: updatedBy, confirmed_at: now,
    balanced: true, payable_fen: doc.payable_fen || 0, simulate_flag: true, watermark: SIMULATE_WATERMARK
  });
}

async function statement_dispute(ctx) {
  const { event, col, now, ok, fail, assertRegionScope, operatorAccount, operatorRole, openid, logEvent } = ctx;
  const sErr = simGuard(event);
  if (sErr) return fail('SIMULATE_FLAG_IMMUTABLE', sErr);
  const stId = String(event.statement_id || '').trim();
  if (!validId(stId)) return fail('STATEMENT_NOT_FOUND', '对账单不存在');
  const doc = await getDoc(ctx, 'settlement_statement', stId);
  if (!doc) return fail('STATEMENT_NOT_FOUND', '对账单不存在');
  const scopeErr = assertRegionScope(doc.region_id, doc.org_id, 'ledger.adjust');
  if (scopeErr) return scopeErr;
  const tr = R.canTransitionStatement(doc.status, 'disputed');
  if (!tr.ok) return fail(tr.code, tr.msg);
  const updatedBy = operatorAccount || operatorRole || openid || '';
  const up = await col('settlement_statement').where({ _id: stId, status: doc.status }).update({
    data: { status: 'disputed', disputed_by: updatedBy, disputed_at: now, dispute_reason: String(event.reason || '').slice(0, 200), updated_at: now }
  });
  if (!up || !up.stats || up.stats.updated !== 1) return fail('STATEMENT_BAD_TRANSITION', '对账单状态并发冲突, 请重试');
  await logEvent('P2', 'statement_dispute', openid, {
    statement_id: stId, from: doc.status, reason: String(event.reason || '').slice(0, 200), by: updatedBy
  });
  return ok({ statement_id: stId, status: 'disputed', simulate_flag: true, watermark: SIMULATE_WATERMARK });
}

async function statement_simulate_pay(ctx) {
  const { event, col, now, ok, fail, assertRegionScope, operatorAccount, operatorRole, openid, logEvent, genPayNo } = ctx;
  const sErr = simGuard(event);
  if (sErr) return fail('SIMULATE_FLAG_IMMUTABLE', sErr);
  const stId = String(event.statement_id || '').trim();
  if (!validId(stId)) return fail('STATEMENT_NOT_FOUND', '对账单不存在');
  const doc = await getDoc(ctx, 'settlement_statement', stId);
  if (!doc) return fail('STATEMENT_NOT_FOUND', '对账单不存在');
  const scopeErr = assertRegionScope(doc.region_id, doc.org_id, 'ledger.adjust');
  if (scopeErr) return scopeErr;
  const tr = R.canTransitionStatement(doc.status, 'paid_simulated');
  if (!tr.ok) return fail(tr.code, tr.msg);
  if (doc.status !== 'confirmed') return fail('STATEMENT_BAD_TRANSITION', '仅 confirmed 对账单可标记演练支付(disputed 须先复核确认)');
  const updatedBy = operatorAccount || operatorRole || openid || '';
  const paidRef = genPayNo('SIM');
  const up = await col('settlement_statement').where({ _id: stId, status: 'confirmed' }).update({
    data: {
      status: 'paid_simulated', paid_ref: paidRef, simulated_paid_at: now,
      simulate_flag: true, watermark: SIMULATE_WATERMARK, paid_by: updatedBy, updated_at: now
    }
  });
  if (!up || !up.stats || up.stats.updated !== 1) return fail('STATEMENT_BAD_TRANSITION', '对账单状态并发冲突, 请重试');
  await logEvent('P2', 'statement_simulate_pay', openid, {
    statement_id: stId, paid_ref: paidRef, payable_fen: doc.payable_fen || 0, simulate_flag: true, by: updatedBy
  });
  return ok({
    statement_id: stId, status: 'paid_simulated', paid_ref: paidRef, payable_fen: doc.payable_fen || 0,
    simulate_flag: true, watermark: SIMULATE_WATERMARK
  });
}

async function statement_close(ctx) {
  const { event, col, now, ok, fail, assertRegionScope, operatorAccount, operatorRole, openid, logEvent } = ctx;
  const stId = String(event.statement_id || '').trim();
  if (!validId(stId)) return fail('STATEMENT_NOT_FOUND', '对账单不存在');
  const doc = await getDoc(ctx, 'settlement_statement', stId);
  if (!doc) return fail('STATEMENT_NOT_FOUND', '对账单不存在');
  const scopeErr = assertRegionScope(doc.region_id, doc.org_id, 'ledger.adjust');
  if (scopeErr) return scopeErr;
  const tr = R.canTransitionStatement(doc.status, 'closed');
  if (!tr.ok) return fail(tr.code, tr.msg);
  const updatedBy = operatorAccount || operatorRole || openid || '';
  const up = await col('settlement_statement').where({ _id: stId, status: doc.status }).update({
    data: { status: 'closed', closed_by: updatedBy, closed_at: now, updated_at: now }
  });
  if (!up || !up.stats || up.stats.updated !== 1) return fail('STATEMENT_BAD_TRANSITION', '对账单状态并发冲突, 请重试');
  await logEvent('P2', 'statement_close', openid, { statement_id: stId, from: doc.status, by: updatedBy });
  return ok({ statement_id: stId, status: 'closed', simulate_flag: true, watermark: SIMULATE_WATERMARK });
}

// ───────── 调整单(差异/人工调整, 双人复核 maker≠checker) ─────────
async function adjustment_request(ctx) {
  const { event, col, _, now, ok, fail, assertRegionScope, operatorAccount, openid, logEvent } = ctx;
  const sErr = simGuard(event);
  if (sErr) return fail('SIMULATE_FLAG_IMMUTABLE', sErr);
  const stId = String(event.statement_id || '').trim();
  if (!validId(stId)) return fail('STATEMENT_NOT_FOUND', '对账单不存在');
  const doc = await getDoc(ctx, 'settlement_statement', stId);
  if (!doc) return fail('STATEMENT_NOT_FOUND', '对账单不存在');
  const scopeErr = assertRegionScope(doc.region_id, doc.org_id, 'ledger.adjust');
  if (scopeErr) return scopeErr;
  const maker = String(operatorAccount || '').trim();
  if (!maker) return fail('ADJUSTMENT_NEED_ACCOUNT', '调整单需账号登录发起(双人复核 maker≠checker)');
  if (doc.status === 'closed') return fail('STATEMENT_CLOSED', '对账单已关闭, 不可新增调整单');
  if (doc.status === 'paid_simulated' || doc.status === 'paid') return fail('STATEMENT_LOCKED', '对账单已演练支付, 不可新增调整单(差异走下一周期)');
  const amountFen = toInt(event.amount_fen);
  if (!Number.isInteger(amountFen) || amountFen === 0 || Math.abs(amountFen) > 100000000) return fail('ADJUSTMENT_BAD_AMOUNT', 'amount_fen 须为非零整数(分)');
  const reason = String(event.reason || '').trim();
  if (!reason || reason.length > 200) return fail('ADJUSTMENT_BAD_REASON', 'reason 必填(≤200 字)');
  const files = Array.isArray(event.evidence_file_ids) ? event.evidence_file_ids.filter((f) => typeof f === 'string').slice(0, 10) : [];
  const adjId = 'adj_' + crypto.randomBytes(8).toString('hex');
  const adj = {
    _id: adjId, adj_id: adjId, statement_id: stId, org_id: doc.org_id, region_id: doc.region_id,
    amount_fen: amountFen, reason, evidence_file_ids: files,
    maker, checker: '', status: 'pending', source: 'manual',
    created_at: now, updated_at: now, is_deleted: false, simulate_flag: true
  };
  try {
    await col('settlement_adjustment').add({ data: adj });
  } catch (e) {
    return fail('ADJUSTMENT_WRITE_FAILED', '调整单写入失败: ' + ((e && e.message) || e));
  }
  if (doc.status === 'draft' || doc.status === 'confirmed') {
    await col('settlement_statement').where({ _id: stId, status: _.in(['draft', 'confirmed']) }).update({
      data: { status: 'disputed', dispute_reason: 'adjustment_pending:' + adjId, updated_at: now }
    });
  }
  await logEvent('P2', 'adjustment_request', openid, {
    adj_id: adjId, statement_id: stId, amount_fen: amountFen, reason, maker
  });
  return ok({
    adj_id: adjId, status: 'pending', statement_id: stId, statement_status: 'disputed', amount_fen: amountFen,
    maker, simulate_flag: true, watermark: SIMULATE_WATERMARK
  });
}

async function adjustment_approve(ctx) {
  const { event, col, _, now, ok, fail, assertRegionScope, operatorAccount, openid, logEvent } = ctx;
  const adjId = String(event.adj_id || '').trim();
  if (!validId(adjId)) return fail('ADJUSTMENT_NOT_FOUND', '调整单不存在');
  const decision = String(event.decision || '').trim();
  if (decision !== 'approve' && decision !== 'reject') return fail('ADJUSTMENT_BAD_DECISION', 'decision 仅支持 approve/reject');
  const adj = await getDoc(ctx, 'settlement_adjustment', adjId);
  if (!adj) return fail('ADJUSTMENT_NOT_FOUND', '调整单不存在');
  const scopeErr = assertRegionScope(adj.region_id, adj.org_id, 'ledger.adjust');
  if (scopeErr) return scopeErr;
  const checker = String(operatorAccount || '').trim();
  const rv = R.validateAdjustmentReview({ maker: adj.maker, checker });
  if (!rv.ok) return fail(rv.code, rv.msg);
  if (adj.status !== 'pending') return fail('ADJUSTMENT_BAD_STATUS', '仅 pending 调整单可复核');
  const doc = await getDoc(ctx, 'settlement_statement', adj.statement_id);
  if (!doc) return fail('STATEMENT_NOT_FOUND', '对账单不存在');
  if (doc.status === 'closed') return fail('STATEMENT_CLOSED', '对账单已关闭, 不可变更');
  const nextStatus = decision === 'approve' ? 'approved' : 'rejected';
  const up = await col('settlement_adjustment').where({ _id: adjId, status: 'pending' }).update({
    data: { status: nextStatus, checker, checker_note: String(event.note || '').slice(0, 200), checked_at: now, updated_at: now }
  });
  if (!up || !up.stats || up.stats.updated !== 1) return fail('ADJUSTMENT_BAD_STATUS', '调整单状态并发冲突, 请重试');
  let adjustmentFen = Number(doc.adjustment_fen) || 0;
  let payableFen = Number(doc.payable_fen) || 0;
  if (decision === 'approve') {
    const allAdjs = await fetchAll(ctx, 'settlement_adjustment', { statement_id: adj.statement_id, is_deleted: _.neq(true) }, 500);
    adjustmentFen = 0;
    for (const a of allAdjs) {
      if (a && a.status === 'approved') adjustmentFen += Math.round(Number(a.amount_fen) || 0);
    }
    // 账面已入账时(含本单被 mock 写回/真库已落)确保本单计入, 防读己之写时序差
    if (nextStatus === 'approved') {
      const seen = allAdjs.some((a) => a && a._id === adjId && a.status === 'approved');
      if (!seen) {
        const base = Number(doc.adjustment_fen) || 0;
        adjustmentFen = base + Math.round(Number(adj.amount_fen) || 0);
      }
    }
    payableFen = R.computePayable(doc.statement_type, doc, adjustmentFen);
    await col('settlement_statement').where({ _id: doc._id }).update({
      data: { adjustment_fen: adjustmentFen, payable_fen: payableFen, status: 'disputed', dispute_reason: 'adjustment_approved:' + adjId, updated_at: now }
    });
  }
  await logEvent('P2', 'adjustment_approve', openid, {
    adj_id: adjId, statement_id: adj.statement_id, decision: nextStatus, amount_fen: adj.amount_fen,
    maker: adj.maker, checker, adjustment_fen: adjustmentFen, payable_fen: payableFen
  });
  return ok({
    adj_id: adjId, status: nextStatus, statement_id: adj.statement_id,
    adjustment_fen: adjustmentFen, payable_fen: payableFen, checker,
    simulate_flag: true, watermark: SIMULATE_WATERMARK
  });
}

module.exports = {
  settlement_rule_get, settlement_rule_set, settlement_rule_publish, settlement_rule_rollback,
  ledger_list,
  statement_generate_async, statement_poll, statement_get, statement_list,
  statement_confirm, statement_dispute, statement_simulate_pay, statement_close,
  adjustment_request, adjustment_approve
};
