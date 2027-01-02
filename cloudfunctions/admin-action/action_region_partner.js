// admin-action · 区域联营 TP-6 合作方管理独立后台模块(R-07 状态机/资质/配置与合同版本化/保证金双人复核/终止 SOP)
// 依据: docs/specs/region-joint-operation-p0-detailed-design-v1.0.md §2.1(partner_org/partner_qualification)/§5.2(合作方域 action);
//       docs/specs/region-joint-operation-enhancement-spec.md §5.1/§10(合作方管理独立后台模块)/§12.2;
//       docs/specs/region-joint-operation-final-execution-plan-v1.0.md TP-6 行;
//       docs/specs/region-joint-operation-g0-default-params-draft-v1.0.md §四(D-7 占位默认).
// 口径:
//   - 状态机 applied→reviewing→approved→active→pending_renewal/suspended/terminated(rejected 申请驳回终态);
//     所有迁移 CAS(where 旧状态/旧版本, updated===1)+原因+审计(audit_log 变更前后); terminated 只能经终止 SOP 达成.
//   - 敏感字段(信用代码/法人/联系方式/结算账户/资质证书号) AES-256-GCM 落库(_enc)+掩码(_mask), 输出层永不回明文/密文.
//   - 参数配置(manage_config)/合同责任模板(contract) 版本单调 + 快照历史 + 回滚(追加新版本, 不改历史); 变更须原因+审计.
//   - 保证金退还/扣罚双人复核(maker≠checker); 终止 SOP 五步有序: 在途→冻结→保证金→发票结清→数据交还(冻结默认 30 天, 演练 drill=true 留痕).
//   - 未签 DPA 不可见用户数据(canViewUserData → 响应 user_data_visible, 供 TP-7 导出/看板门控复用).
// 共享符号通过 ctx 注入, 禁止反向 require('./index'); 纯规则在规范源 _shared/partner_org_rules.js(本地副本 partner_org_rules.js).
const crypto = require('crypto');
const R = require('./partner_org_rules');

const ACTIVE_ORDER_STATUSES = ['S0', 'S1', 'S2', 'S2.6', 'S3', 'S3.5', 'S3.6'];
const CONTRACT_KEYS = ['contract_no', 'contract_party', 'after_sales_party', 'compensation_party',
  'invoice_profile', 'dpa_signed', 'dpa_signed_at', 'contract_template_version', 'e_sign_ref'];

function str(v) { return typeof v === 'string' ? v.trim() : ''; }
function toInt(v) {
  if (typeof v === 'number' && Number.isInteger(v)) return v;
  if (typeof v === 'string' && /^-?\d+$/.test(v.trim())) return parseInt(v.trim(), 10);
  return NaN;
}
function validId(s) { return typeof s === 'string' && /^[A-Za-z0-9_\-:.]{1,96}$/.test(s); }
function isDupKeyErr(e) {
  const s = String((e && e.errCode) || '') + ' ' + String((e && e.message) || '') + ' ' + String((e && e.errMsg) || '');
  return /duplicate|E11000|\b11000\b|DUPLICATE_KEY/i.test(s);
}
async function getDoc(ctx, name, id) {
  let r = null;
  try {
    r = await ctx.col(name).doc(id).get();
  } catch (e) {
    ctx.log.d('partner getDoc miss:', e && e.message);
    return null;
  }
  const d = r && r.data;
  return d && !d.is_deleted ? d : null;
}
async function fetchAll(ctx, name, where, maxRows) {
  const LIM = 500;
  const max = maxRows || 3000;
  const out = [];
  for (let skip = 0; skip < max; skip += LIM) {
    let r = null;
    try {
      r = await ctx.col(name).where(where).orderBy('created_at', 'asc').skip(skip).limit(LIM).get();
    } catch (e) {
      ctx.log.d('partner fetchAll fail:', name, e && e.message);
      break;
    }
    const rows = (r && r.data) || [];
    for (const x of rows) out.push(x);
    if (rows.length < LIM) break;
  }
  return out.slice(0, max);
}
async function findOrg(ctx, orgId) {
  const rows = await fetchAll(ctx, 'partner_org', { org_id: orgId, is_deleted: ctx._.neq(true) }, 5);
  for (const r of rows) {
    if (r && r.org_id === orgId && !r.is_deleted) return r;
  }
  return null;
}
async function getSensitiveKey(ctx) {
  const cfg = await ctx.getConfig();
  return R.resolveSensitiveKey(cfg);
}
function contractPatchFromEvent(event) {
  const p = {};
  for (const k of CONTRACT_KEYS) {
    if (event[k] !== undefined) p[k] = event[k];
  }
  return p;
}
function orgActor(ctx) {
  return ctx.operatorAccount || ctx.operatorRole || ctx.openid || '';
}
// 参数配置基线: 已有 manage_config 优先; 兼容 TP-1 夹具(仅顶层字段)从顶层派生, 缺失项用默认模板兜底
function configBaseOf(org) {
  if (org && org.manage_config && typeof org.manage_config === 'object') return org.manage_config;
  const o = org || {};
  return {
    qualification_required: Array.isArray(o.qualification_required) ? o.qualification_required : [],
    deposit_required: o.deposit_required === true,
    deposit_fen: Number(o.deposit_fen) || 0,
    insurance_required: o.insurance_required === true,
    insurance_min_coverage_fen: Number(o.insurance_min_coverage_fen) || 0,
    training_cert_required: o.training_cert_required === true
  };
}

// ───────── 列表 / 详情 ─────────
async function partner_org_list(ctx) {
  const { event, _, ok, fail, adminScope } = ctx;
  if (!adminScope) return fail('scope_fail_closed', '账号无有效权限作用域, 已拒绝(fail-closed)');
  const orgIdIn = str(event.org_id);
  if (orgIdIn) {
    const scopeErr = ctx.assertRegionScope('', orgIdIn);
    if (scopeErr) return scopeErr;
  }
  let rows = await fetchAll(ctx, 'partner_org', { is_deleted: _.neq(true) }, 500);
  if (!adminScope.is_platform) {
    rows = rows.filter((r) => r && r.org_id === adminScope.org_id);
  } else if (orgIdIn) {
    rows = rows.filter((r) => r && r.org_id === orgIdIn);
  }
  const status = str(event.status);
  if (status) {
    if (R.ORG_STATUSES.indexOf(status) < 0) return fail('PARTNER_ORG_BAD_FIELD', 'status 非法');
    rows = rows.filter((r) => r.status === status);
  }
  const city = str(event.city_code);
  if (city) rows = rows.filter((r) => Array.isArray(r.service_city_codes) && r.service_city_codes.indexOf(city) >= 0);
  rows.sort((a, b) => (Number(b.updated_at) || 0) - (Number(a.updated_at) || 0));
  const limit = Math.min(Math.max(toInt(event.limit) || 50, 1), 100);
  const total = rows.length;
  const list = rows.slice(0, limit).map((r) => R.projectOrgForView(r, { summary: true }));
  return ok({ list, total, limit });
}

async function partner_org_get(ctx) {
  const { event, _, ok, fail, adminScope } = ctx;
  if (!adminScope) return fail('scope_fail_closed', '账号无有效权限作用域, 已拒绝(fail-closed)');
  const orgId = str(event.org_id) || str(event._id);
  if (!R.isValidId(orgId)) return fail('PARTNER_ORG_BAD_FIELD', 'org_id 必填');
  const scopeErr = ctx.assertRegionScope('', orgId);
  if (scopeErr) return scopeErr;
  const org = await findOrg(ctx, orgId);
  if (!org) return fail('ORG_NOT_FOUND', '合作方不存在');
  const quals = await fetchAll(ctx, 'partner_qualification', { org_id: orgId, is_deleted: _.neq(true) }, 200);
  const bindings = await fetchAll(ctx, 'region_org_binding', { org_id: orgId, is_deleted: _.neq(true) }, 100);
  const qStatus = R.computeQualificationStatus(org, quals, Date.now());
  return ok({
    org: R.projectOrgForView(org),
    qualification_status_computed: qStatus,
    qualifications: quals.map((q) => R.projectQualificationForView(q)),
    bindings: bindings.map((b) => ({
      binding_id: b.binding_id, region_id: b.region_id, status: b.status,
      priority: b.priority, weight: b.weight, suspended_by_org: b.suspended_by_org === true
    })),
    termination: org.termination || null,
    user_data_visible: R.canViewUserData(org)
  });
}

// ───────── 入驻申请 / 审核 ─────────
async function partner_org_apply(ctx) {
  const { event, col, _, now, ok, fail, adminScope, operatorAccount, operatorRole, openid, logEvent } = ctx;
  if (!adminScope) return fail('scope_fail_closed', '账号无有效权限作用域, 已拒绝(fail-closed)');
  let orgId = str(event.org_id);
  if (orgId) {
    if (!validId(orgId)) return fail('PARTNER_ORG_BAD_FIELD', 'org_id 格式不正确');
    const scopeErr = ctx.assertRegionScope('', orgId, 'partner.config.read');
    if (scopeErr) return scopeErr;
  } else {
    if (!adminScope.is_platform) return fail('ORG_ID_REQUIRED', '区域账号提交须显式指定本合作方 org_id');
    orgId = 'ORG_' + crypto.randomBytes(4).toString('hex').toUpperCase();
  }
  if (!adminScope.is_platform && orgId !== adminScope.org_id) return fail('SCOPE_FORBIDDEN', '无权限为其他合作方提交申请');
  const v = R.validateApplyFields(event);
  if (!v.ok) return fail(v.code, v.msg);
  const existed = await findOrg(ctx, orgId);
  if (existed) return fail('ORG_EXISTS', '合作方已存在: ' + orgId);
  const key = await getSensitiveKey(ctx);
  const sw = R.buildSensitiveWrite(v.fields, key);
  if (!sw.ok) return fail(sw.code, sw.msg);
  const f = v.fields;
  const mc = f.manage_config;
  const actor = orgActor(ctx);
  const qBase = R.computeQualificationStatus({ qualification_required: mc.qualification_required }, [], now);
  const doc = {
    _id: orgId, org_id: orgId, name: f.name, service_city_codes: f.service_city_codes,
    contract_no: f.contract_no, contract_party: f.contract_party,
    after_sales_party: f.after_sales_party, compensation_party: f.compensation_party,
    invoice_profile: f.invoice_profile,
    deposit_required: mc.deposit_required, deposit_fen: mc.deposit_fen,
    insurance_required: mc.insurance_required, qualification_required: mc.qualification_required,
    training_cert_required: mc.training_cert_required,
    qualification_status: qBase.status,
    status: 'applied', started_at: null, ended_at: null,
    manage_config: mc, config_version: 1,
    config_history: [{ version: 1, config: mc, reason: '入驻申请初始化', changed_by: actor, changed_at: now }],
    dpa_signed: false, dpa_signed_at: null,
    deposit_transactions: [],
    created_by: actor, created_at: now, updated_at: now, is_deleted: false
  };
  const cRaw = R.pickContractFields(f);
  const cVal = R.validateContractFields(cRaw, { now });
  if (cVal.ok) {
    doc.contract_version = 1;
    doc.contract_history = [{ version: 1, contract: cVal.fields, reason: '入驻申请初始化', changed_by: actor, changed_at: now }];
  } else {
    doc.contract_version = 0;
    doc.contract_history = [];
  }
  Object.assign(doc, sw.patch);
  try {
    await col('partner_org').add({ data: doc });
  } catch (e) {
    if (isDupKeyErr(e)) return fail('ORG_EXISTS', '合作方已存在(并发冲突)');
    return fail('ORG_WRITE_FAILED', '合作方写入失败: ' + ((e && e.message) || e));
  }
  await logEvent('P2', 'partner_org_apply', openid, {
    org_id: orgId, service_city_codes: f.service_city_codes,
    qualification_required: mc.qualification_required, deposit_required: mc.deposit_required,
    change_before: null, change_after: { status: 'applied', qualification_status: qBase.status },
    reason: '入驻申请', by: actor
  });
  return ok({ org: R.projectOrgForView(doc) });
}

async function partner_org_review(ctx) {
  const { event, col, _, now, ok, fail, adminScope, openid, logEvent } = ctx;
  if (!adminScope) return fail('scope_fail_closed', '账号无有效权限作用域, 已拒绝(fail-closed)');
  const orgId = str(event.org_id);
  if (!R.isValidId(orgId)) return fail('PARTNER_ORG_BAD_FIELD', 'org_id 必填');
  const scopeErr = ctx.assertRegionScope('', orgId, 'partner.review');
  if (scopeErr) return scopeErr;
  const org = await findOrg(ctx, orgId);
  if (!org) return fail('ORG_NOT_FOUND', '合作方不存在');
  const rv = R.validateReview({ decision: event.decision, current_status: org.status, reason: event.reason });
  if (!rv.ok) return fail(rv.code, rv.msg);
  const quals = await fetchAll(ctx, 'partner_qualification', { org_id: orgId, is_deleted: _.neq(true) }, 200);
  let qStatus = org.qualification_status || '';
  if (rv.decision === 'approve') {
    const gate = R.evaluateQualificationGate(org, quals, now);
    if (!gate.ok) return fail(gate.code, gate.msg);
    qStatus = 'approved';
  }
  const actor = orgActor(ctx);
  const beforeStatus = org.status;
  const patch = {
    status: rv.next_status, updated_at: now, reviewed_by: actor, reviewed_at: now,
    review_reason: rv.reason || '', qualification_status: qStatus
  };
  if (rv.next_status === 'approved') patch.approved_at = now;
  const up = await col('partner_org').where({ _id: org._id, status: beforeStatus }).update({ data: patch });
  if (!up || !up.stats || up.stats.updated !== 1) return fail('ORG_STATUS_CONFLICT', '合作方状态已变更(并发冲突), 请刷新重试');
  await logEvent('P2', 'partner_org_review', openid, {
    org_id: orgId, decision: rv.decision,
    change_before: { status: beforeStatus }, change_after: { status: rv.next_status, qualification_status: qStatus },
    reason: rv.reason || '', by: actor
  });
  return ok({ org_id: orgId, status: rv.next_status, qualification_status: qStatus, reviewed_by: actor });
}

// ───────── 状态变更(启用/暂停/待续期; 终止走 SOP) ─────────
async function partner_org_set_status(ctx) {
  const { event, col, _, now, ok, fail, adminScope, openid, logEvent } = ctx;
  if (!adminScope) return fail('scope_fail_closed', '账号无有效权限作用域, 已拒绝(fail-closed)');
  const orgId = str(event.org_id);
  const target = str(event.status);
  const reason = str(event.reason);
  if (!R.isValidId(orgId)) return fail('PARTNER_ORG_BAD_FIELD', 'org_id 必填');
  const scopeErr = ctx.assertRegionScope('', orgId, 'partner.config.write');
  if (scopeErr) return scopeErr;
  if (target === 'terminated') return fail('ORG_TERMINATE_USE_SOP', '终止须经终止 SOP(partner_org_terminate_sop)');
  if (['reviewing', 'approved', 'rejected'].indexOf(target) >= 0) {
    return fail('ORG_STATUS_TRANSITION_FORBIDDEN', '审核流转请使用 partner_org_review');
  }
  const org = await findOrg(ctx, orgId);
  if (!org) return fail('ORG_NOT_FOUND', '合作方不存在');
  const tr = R.canTransitionOrg(org.status, target);
  if (!tr.ok) return fail(tr.code, tr.msg);
  if (org.termination && org.termination.status === 'in_progress' && target === 'active') {
    return fail('TERMINATION_IN_PROGRESS', '终止 SOP 进行中, 不可恢复为 active');
  }
  if ((target === 'suspended' || target === 'pending_renewal') && (reason.length < 2 || reason.length > 200)) {
    return fail('ORG_REASON_REQUIRED', '暂停/待续期须填写原因(2~200 字)');
  }
  const quals = await fetchAll(ctx, 'partner_qualification', { org_id: orgId, is_deleted: _.neq(true) }, 200);
  let qStatus = org.qualification_status || '';
  if (target === 'active') {
    const cCheck = R.validateContractFields(R.pickContractFields(org), { now });
    if (!cCheck.ok) return fail('CONTRACT_REQUIRED', '启用前须完成合同/责任主体配置: ' + cCheck.msg);
    const gate = R.evaluateQualificationGate(org, quals, now);
    if (!gate.ok) return fail(gate.code, gate.msg);
    qStatus = 'approved';
  }
  if (target === 'pending_renewal') qStatus = R.computeQualificationStatus(org, quals, now).status;
  const actor = orgActor(ctx);
  const beforeStatus = org.status;
  const patch = {
    status: target, updated_at: now, status_reason: reason, status_changed_by: actor,
    qualification_status: qStatus
  };
  if (target === 'active') {
    if (!org.started_at) patch.started_at = now;
    patch.ended_at = null;
    patch.accepting_new_orders = true;
  }
  if (target === 'suspended' || target === 'pending_renewal') {
    patch.accepting_new_orders = false;
  }
  const up = await col('partner_org').where({ _id: org._id, status: beforeStatus }).update({ data: patch });
  if (!up || !up.stats || up.stats.updated !== 1) return fail('ORG_STATUS_CONFLICT', '合作方状态已变更(并发冲突), 请刷新重试');
  let bindingsAffected = 0;
  if (target === 'suspended' || target === 'pending_renewal') {
    const bu = await col('region_org_binding').where({ org_id: orgId, status: 'active', is_deleted: _.neq(true) }).update({
      data: { status: 'suspended', suspended_by_org: true, suspend_reason: 'org_' + target, updated_at: now }
    });
    bindingsAffected = (bu && bu.stats && bu.stats.updated) || 0;
  } else if (target === 'active') {
    const bu = await col('region_org_binding').where({ org_id: orgId, status: 'suspended', suspended_by_org: true, is_deleted: _.neq(true) }).update({
      data: { status: 'active', suspended_by_org: false, suspend_reason: '', updated_at: now }
    });
    bindingsAffected = (bu && bu.stats && bu.stats.updated) || 0;
  }
  await logEvent('P2', 'partner_org_set_status', openid, {
    org_id: orgId,
    change_before: { status: beforeStatus }, change_after: { status: target, qualification_status: qStatus },
    reason, bindings_affected: bindingsAffected, by: actor
  });
  return ok({ org_id: orgId, status: target, qualification_status: qStatus, bindings_affected: bindingsAffected });
}

// ───────── 终止 SOP(在途→冻结→保证金→发票结清→数据交还) ─────────
async function partner_org_terminate_sop(ctx) {
  const { event, col, _, now, ok, fail, adminScope, openid, logEvent } = ctx;
  if (!adminScope) return fail('scope_fail_closed', '账号无有效权限作用域, 已拒绝(fail-closed)');
  const orgId = str(event.org_id);
  const op = str(event.op) || 'status';
  if (!R.isValidId(orgId)) return fail('PARTNER_ORG_BAD_FIELD', 'org_id 必填');
  const scopeErr = ctx.assertRegionScope('', orgId, 'partner.config.write');
  if (scopeErr) return scopeErr;
  const org = await findOrg(ctx, orgId);
  if (!org) return fail('ORG_NOT_FOUND', '合作方不存在');
  const actor = orgActor(ctx);

  if (op === 'status') {
    const t = org.termination || null;
    return ok({
      org_id: orgId, status: org.status, termination: t,
      steps: R.TERMINATION_STEPS,
      completed: t ? R.completedTerminationSteps(t) : [],
      next_step: t ? R.nextTerminationStep(t) : 'start'
    });
  }

  if (op === 'start') {
    const vs = R.validateTerminationStart({ freeze_days: event.freeze_days });
    if (!vs.ok) return fail(vs.code, vs.msg);
    if (org.status === 'terminated') return fail('ORG_ALREADY_TERMINATED', '合作方已终止');
    if (['applied', 'reviewing', 'approved', 'rejected'].indexOf(org.status) >= 0) {
      return fail('ORG_STATUS_TRANSITION_FORBIDDEN', '仅 active/pending_renewal/suspended 可发起终止 SOP');
    }
    if (org.termination && org.termination.status === 'in_progress') {
      return ok({ org_id: orgId, status: org.status, termination: org.termination, bindings_affected: 0, idempotent: true });
    }
    const reason = str(event.reason);
    if (reason.length < 2 || reason.length > 200) return fail('ORG_REASON_REQUIRED', '终止须填写原因(2~200 字)');
    const plan = R.createTerminationPlan(now, { freeze_days: vs.freeze_days, started_by: actor });
    plan.reason = reason;
    const beforeStatus = org.status;
    const patch = { termination: plan, updated_at: now };
    if (beforeStatus !== 'suspended') {
      patch.status = 'suspended';
      patch.status_reason = 'termination_sop_started';
      patch.accepting_new_orders = false;
      patch.status_changed_by = actor;
    }
    const up = await col('partner_org').where({ _id: org._id, status: beforeStatus }).update({ data: patch });
    if (!up || !up.stats || up.stats.updated !== 1) return fail('ORG_STATUS_CONFLICT', '合作方状态已变更(并发冲突), 请刷新重试');
    const bu = await col('region_org_binding').where({ org_id: orgId, status: 'active', is_deleted: _.neq(true) }).update({
      data: { status: 'suspended', suspended_by_org: true, suspend_reason: 'termination_sop', updated_at: now }
    });
    const bindingsAffected = (bu && bu.stats && bu.stats.updated) || 0;
    await logEvent('P2', 'partner_org_terminate_start', openid, {
      org_id: orgId,
      change_before: { status: beforeStatus },
      change_after: { status: 'suspended', termination: 'in_progress' },
      reason, freeze_days: plan.freeze_days, bindings_affected: bindingsAffected, by: actor
    });
    return ok({ org_id: orgId, status: 'suspended', termination: plan, bindings_affected: bindingsAffected });
  }

  if (op === 'step') {
    const t = org.termination;
    if (!t) return fail('TERMINATION_NOT_STARTED', '终止 SOP 未启动');
    const step = str(event.step);
    const params = Object.assign({}, event);
    if (step === 'inflight') {
      const openRows = await fetchAll(ctx, 'order_main', { org_id: orgId, status: _.in(ACTIVE_ORDER_STATUSES), is_deleted: _.neq(true) }, 500);
      params.open_orders = openRows.length;
    }
    const sv = R.validateTerminationStep({ step, termination: t, org, params, now, drill: event.drill === true, maker: actor });
    if (!sv.ok) return fail(sv.code, sv.msg);
    if (sv.idempotent) return ok({ org_id: orgId, step, termination: t, drill: t.drill === true, idempotent: true });
    const next = JSON.parse(JSON.stringify(t));
    next.steps = next.steps || {};
    next.steps[step] = true;
    if (sv.patch) {
      for (const k of Object.keys(sv.patch)) {
        if (k === 'deposit' && step === 'deposit') { next.deposit = sv.patch.deposit; continue; }
        next[k] = sv.patch[k];
      }
    }
    next[step + '_at'] = now;
    next[step + '_by'] = actor;
    const patch = { termination: next, updated_at: now };
    if (step === 'deposit') {
      const dep = sv.patch.deposit || {};
      if (dep.required) {
        const txns = Array.isArray(org.deposit_transactions) ? org.deposit_transactions.slice() : [];
        txns.push({
          txn_id: 'DEP_' + crypto.randomBytes(6).toString('hex'), deposit_fen: dep.deposit_fen,
          disposition: dep.disposition, deduct_fen: dep.deduct_fen, refund_fen: dep.refund_fen,
          maker: dep.maker, checker: dep.checker, reason: dep.reason, at: now,
          drill: next.drill === true, simulate_flag: true
        });
        patch.deposit_transactions = txns;
      }
    }
    const up = await col('partner_org').where({ _id: org._id, 'termination.status': 'in_progress' }).update({ data: patch });
    if (!up || !up.stats || up.stats.updated !== 1) return fail('TERMINATION_CONFLICT', '终止 SOP 状态已变更(并发冲突), 请刷新重试');
    await logEvent('P2', 'partner_org_terminate_step', openid, {
      org_id: orgId, step,
      change_before: { step_done: false }, change_after: { step_done: true, detail: sv.patch || {} },
      reason: str(event.reason || event.inflight_note || event.deposit_reason || event.data_return_note || event.invoice_note),
      by: actor
    });
    return ok({ org_id: orgId, step, termination: next, drill: next.drill === true, simulate_flag: true });
  }

  if (op === 'finalize') {
    const t = org.termination;
    if (!t) return fail('TERMINATION_NOT_STARTED', '终止 SOP 未启动');
    if (t.status !== 'in_progress') return fail('TERMINATION_BAD_STATUS', '终止 SOP 已结束');
    if (!R.isTerminationComplete(t)) {
      const remaining = R.TERMINATION_STEPS.filter((s) => !(t.steps && t.steps[s] === true));
      return fail('TERMINATION_STEPS_INCOMPLETE', '终止 SOP 尚有未完成步骤: ' + remaining.join(', '));
    }
    const finalT = Object.assign({}, t, { status: 'completed', completed_at: now, completed_by: actor });
    const up = await col('partner_org').where({ _id: org._id, status: 'suspended', 'termination.status': 'in_progress' }).update({
      data: { status: 'terminated', ended_at: now, accepting_new_orders: false, termination: finalT, updated_at: now }
    });
    if (!up || !up.stats || up.stats.updated !== 1) return fail('ORG_STATUS_CONFLICT', '合作方状态已变更(并发冲突), 请刷新重试');
    const bu = await col('region_org_binding').where({ org_id: orgId, status: _.in(['active', 'suspended']), is_deleted: _.neq(true) }).update({
      data: { status: 'terminated', suspended_by_org: false, updated_at: now }
    });
    const bindingsTerminated = (bu && bu.stats && bu.stats.updated) || 0;
    await logEvent('P2', 'partner_org_terminated', openid, {
      org_id: orgId,
      change_before: { status: 'suspended', termination: 'in_progress' },
      change_after: { status: 'terminated', termination: 'completed' },
      steps: R.completedTerminationSteps(finalT), deposit: finalT.deposit || null,
      drill: finalT.drill === true, bindings_terminated: bindingsTerminated,
      reason: str(event.reason || t.reason || 'termination_sop_completed'), by: actor
    });
    return ok({
      org_id: orgId, status: 'terminated', termination: finalT,
      bindings_terminated: bindingsTerminated, drill: finalT.drill === true, simulate_flag: true
    });
  }

  return fail('TERMINATION_BAD_OP', 'op 仅支持 status/start/step/finalize');
}

// ───────── 资质提交 / 审核 / 到期扫描 ─────────
async function partner_qualification_submit(ctx) {
  const { event, col, _, now, ok, fail, adminScope, openid, logEvent } = ctx;
  if (!adminScope) return fail('scope_fail_closed', '账号无有效权限作用域, 已拒绝(fail-closed)');
  const orgId = str(event.org_id);
  if (!R.isValidId(orgId)) return fail('PARTNER_ORG_BAD_FIELD', 'org_id 必填');
  const v = R.validateQualificationFields(event);
  if (!v.ok) return fail(v.code, v.msg);
  const scopeErr = ctx.assertRegionScope(v.fields.region_id || '', orgId, 'partner.config.read');
  if (scopeErr) return scopeErr;
  if (!adminScope.is_platform && orgId !== adminScope.org_id) return fail('SCOPE_FORBIDDEN', '无权限为其他合作方提交资质');
  const org = await findOrg(ctx, orgId);
  if (!org) return fail('ORG_NOT_FOUND', '合作方不存在');
  if (org.status === 'terminated' || org.status === 'rejected') return fail('ORG_STATUS_FORBIDDEN', '合作方已终止/驳回, 不可提交资质');
  const key = await getSensitiveKey(ctx);
  if (!R.isHexKey(key)) return fail('PARTNER_ENC_KEY_MISSING', '敏感字段加密密钥未配置(admin_config.partner_aes_key 或 phone_aes_key)');
  if (Number(v.fields.valid_to) < now) return fail('QUALIFICATION_EXPIRED', '资质有效期已过期, 不可提交');
  const qualId = 'QUAL_' + crypto.randomBytes(8).toString('hex');
  const actor = orgActor(ctx);
  const doc = {
    _id: qualId, qual_id: qualId, org_id: orgId, region_id: v.fields.region_id || '',
    type: v.fields.type, cert_no_enc: R.encryptSensitive(v.fields.cert_no, key),
    cert_no_mask: R.maskAccount(v.fields.cert_no), issuing_authority: v.fields.issuing_authority,
    valid_from: v.fields.valid_from, valid_to: v.fields.valid_to, file_ids: v.fields.file_ids,
    status: 'pending', reviewed_by: '', reviewed_at: null, review_reason: '',
    created_by: actor, created_at: now, updated_at: now, is_deleted: false
  };
  try {
    await col('partner_qualification').add({ data: doc });
  } catch (e) {
    return fail('QUALIFICATION_WRITE_FAILED', '资质写入失败: ' + ((e && e.message) || e));
  }
  const quals = await fetchAll(ctx, 'partner_qualification', { org_id: orgId, is_deleted: _.neq(true) }, 200);
  const qStatus = R.computeQualificationStatus(org, quals, now).status;
  const beforeQStatus = org.qualification_status || '';
  await col('partner_org').where({ _id: org._id }).update({ data: { qualification_status: qStatus, updated_at: now } });
  await logEvent('P2', 'partner_qualification_submit', openid, {
    org_id: orgId, qual_id: qualId, type: doc.type, cert_no_mask: doc.cert_no_mask,
    valid_from: doc.valid_from, valid_to: doc.valid_to,
    change_before: { qualification_status: beforeQStatus },
    change_after: { qualification_status: qStatus }, by: actor
  });
  return ok({ qualification: R.projectQualificationForView(doc), org_qualification_status: qStatus });
}

async function partner_qualification_review(ctx) {
  const { event, col, _, now, ok, fail, adminScope, openid, logEvent } = ctx;
  if (!adminScope) return fail('scope_fail_closed', '账号无有效权限作用域, 已拒绝(fail-closed)');
  const qualId = str(event.qual_id);
  if (!validId(qualId)) return fail('QUALIFICATION_NOT_FOUND', '资质不存在');
  const qual = await getDoc(ctx, 'partner_qualification', qualId);
  if (!qual) return fail('QUALIFICATION_NOT_FOUND', '资质不存在');
  const scopeErr = ctx.assertRegionScope(qual.region_id || '', qual.org_id, 'partner.review');
  if (scopeErr) return scopeErr;
  const rv = R.validateQualificationReview({ decision: event.decision, current_status: qual.status, reason: event.reason });
  if (!rv.ok) return fail(rv.code, rv.msg);
  const actor = orgActor(ctx);
  const up = await col('partner_qualification').where({ _id: qual._id, status: 'pending' }).update({
    data: { status: rv.next_status, reviewed_by: actor, reviewed_at: now, review_reason: rv.reason || '', updated_at: now }
  });
  if (!up || !up.stats || up.stats.updated !== 1) return fail('QUALIFICATION_STATUS_CONFLICT', '资质状态已变更(并发冲突), 请刷新重试');
  const org = await findOrg(ctx, qual.org_id);
  let qStatus = '';
  if (org) {
    const quals = await fetchAll(ctx, 'partner_qualification', { org_id: qual.org_id, is_deleted: _.neq(true) }, 200);
    qStatus = R.computeQualificationStatus(org, quals, now).status;
    await col('partner_org').where({ _id: org._id }).update({ data: { qualification_status: qStatus, updated_at: now } });
  }
  await logEvent('P2', 'partner_qualification_review', openid, {
    org_id: qual.org_id, qual_id: qualId, decision: rv.decision, type: qual.type,
    change_before: { status: 'pending' }, change_after: { status: rv.next_status, qualification_status: qStatus },
    reason: rv.reason || '', by: actor
  });
  return ok({ qual_id: qualId, status: rv.next_status, org_id: qual.org_id, org_qualification_status: qStatus, reviewed_by: actor });
}

async function partner_qualification_expire_scan(ctx) {
  const { event, col, _, now, ok, fail, adminScope, openid, logEvent } = ctx;
  if (!adminScope) return fail('scope_fail_closed', '账号无有效权限作用域, 已拒绝(fail-closed)');
  if (!adminScope.is_platform) return fail('SCOPE_FORBIDDEN', '资质到期扫描仅平台角色可执行');
  const maxScan = Math.min(Math.max(toInt(event.limit) || 200, 1), 500);
  const approved = await fetchAll(ctx, 'partner_qualification', { status: 'approved', is_deleted: _.neq(true) }, maxScan);
  const expiredQuals = approved.filter((q) => R.isQualificationExpired(q, now)).slice(0, maxScan);
  const expiredIds = [];
  const orgSet = [];
  for (const q of expiredQuals) {
    const up = await col('partner_qualification').where({ _id: q._id, status: 'approved' }).update({
      data: { status: 'expired', expired_at: now, updated_at: now }
    });
    if (up && up.stats && up.stats.updated === 1) {
      expiredIds.push(q.qual_id || q._id);
      if (q.org_id && orgSet.indexOf(q.org_id) < 0) orgSet.push(q.org_id);
    }
  }
  const pendingOrgs = [];
  const orgStatusChanges = [];
  const actor = orgActor(ctx);
  for (const orgId of orgSet) {
    const org = await findOrg(ctx, orgId);
    if (!org) continue;
    const quals = await fetchAll(ctx, 'partner_qualification', { org_id: orgId, is_deleted: _.neq(true) }, 200);
    const qStatus = R.computeQualificationStatus(org, quals, now).status;
    if (org.status === 'active' && qStatus !== 'approved') {
      const up = await col('partner_org').where({ _id: org._id, status: 'active' }).update({
        data: {
          status: 'pending_renewal', qualification_status: qStatus,
          pending_renewal_reason: 'qualification_expired', status_changed_by: actor, updated_at: now
        }
      });
      if (up && up.stats && up.stats.updated === 1) {
        pendingOrgs.push(orgId);
        await col('region_org_binding').where({ org_id: orgId, status: 'active', is_deleted: _.neq(true) }).update({
          data: { status: 'suspended', suspended_by_org: true, suspend_reason: 'qualification_expired', updated_at: now }
        });
        orgStatusChanges.push({ org_id: orgId, before: 'active', after: 'pending_renewal', qualification_status: qStatus });
      }
    } else if (org.qualification_status !== qStatus) {
      await col('partner_org').where({ _id: org._id }).update({ data: { qualification_status: qStatus, updated_at: now } });
      orgStatusChanges.push({ org_id: orgId, before: org.status, after: org.status, qualification_status: qStatus });
    }
  }
  await logEvent('P2', 'partner_qualification_expire_scan', openid, {
    expired_count: expiredIds.length, expired_qual_ids: expiredIds,
    orgs_pending_renewal: pendingOrgs, org_changes: orgStatusChanges,
    scanned_at: now, limit: maxScan, by: actor
  });
  return ok({
    expired_count: expiredIds.length, expired_qual_ids: expiredIds,
    orgs_pending_renewal: pendingOrgs, org_changes: orgStatusChanges, scanned_at: now
  });
}

// ───────── 参数配置中心(版本化+审计+回滚) ─────────
async function partner_manage_config_set(ctx) {
  const { event, col, _, now, ok, fail, adminScope, openid, logEvent } = ctx;
  if (!adminScope) return fail('scope_fail_closed', '账号无有效权限作用域, 已拒绝(fail-closed)');
  const orgId = str(event.org_id);
  if (!R.isValidId(orgId)) return fail('PARTNER_ORG_BAD_FIELD', 'org_id 必填');
  const scopeErr = ctx.assertRegionScope('', orgId, 'partner.config.write');
  if (scopeErr) return scopeErr;
  if (!adminScope.is_platform) return fail('SCOPE_FORBIDDEN', '参数配置仅平台角色可写');
  const reason = str(event.reason);
  if (reason.length < 2 || reason.length > 200) return fail('PARTNER_CONFIG_REASON_REQUIRED', '参数变更须填写原因(2~200 字)');
  const org = await findOrg(ctx, orgId);
  if (!org) return fail('ORG_NOT_FOUND', '合作方不存在');
  if (org.status === 'terminated') return fail('ORG_TERMINATED', '合作方已终止, 参数只读');
  const patch = event.config && typeof event.config === 'object' ? event.config : {};
  const merged = R.mergeManageConfig(configBaseOf(org), patch);
  const v = R.validateManageConfig(merged);
  if (!v.ok) return fail(v.code, v.msg);
  const prevVer = Number(org.config_version) || 0;
  const version = R.nextVersion(prevVer);
  const actor = orgActor(ctx);
  const snap = { version, config: v.fields, reason, changed_by: actor, changed_at: now };
  const quals = await fetchAll(ctx, 'partner_qualification', { org_id: orgId, is_deleted: _.neq(true) }, 200);
  const qStatus = R.computeQualificationStatus({ qualification_required: v.fields.qualification_required }, quals, now).status;
  const casWhere = { _id: org._id, config_version: org.config_version === undefined ? _.exists(false) : org.config_version };
  const up = await col('partner_org').where(casWhere).update({
    data: {
      manage_config: v.fields,
      config_version: version,
      config_history: R.appendHistory(org.config_history, snap, 20),
      qualification_required: v.fields.qualification_required,
      deposit_required: v.fields.deposit_required,
      deposit_fen: v.fields.deposit_fen,
      insurance_required: v.fields.insurance_required,
      training_cert_required: v.fields.training_cert_required,
      qualification_status: qStatus,
      updated_at: now
    }
  });
  if (!up || !up.stats || up.stats.updated !== 1) return fail('CONFIG_VERSION_CONFLICT', '参数配置版本冲突(并发更新), 请刷新重试');
  await logEvent('P2', 'partner_manage_config_set', openid, {
    org_id: orgId,
    change_before: { config_version: prevVer },
    change_after: { config_version: version, config: v.fields },
    reason, by: actor
  });
  return ok({ org_id: orgId, config_version: version, manage_config: v.fields, qualification_status: qStatus });
}

async function partner_manage_config_rollback(ctx) {
  const { event, col, _, now, ok, fail, adminScope, openid, logEvent } = ctx;
  if (!adminScope) return fail('scope_fail_closed', '账号无有效权限作用域, 已拒绝(fail-closed)');
  const orgId = str(event.org_id);
  if (!R.isValidId(orgId)) return fail('PARTNER_ORG_BAD_FIELD', 'org_id 必填');
  const scopeErr = ctx.assertRegionScope('', orgId, 'partner.config.write');
  if (scopeErr) return scopeErr;
  if (!adminScope.is_platform) return fail('SCOPE_FORBIDDEN', '参数配置仅平台角色可回滚');
  const reason = str(event.reason);
  if (reason.length < 2 || reason.length > 200) return fail('PARTNER_CONFIG_REASON_REQUIRED', '回滚须填写原因(2~200 字)');
  const toVer = toInt(event.to_version);
  if (!Number.isInteger(toVer) || toVer <= 0) return fail('CONFIG_VERSION_NOT_FOUND', 'to_version 非法');
  const org = await findOrg(ctx, orgId);
  if (!org) return fail('ORG_NOT_FOUND', '合作方不存在');
  if (org.status === 'terminated') return fail('ORG_TERMINATED', '合作方已终止, 参数只读');
  const snap = R.findSnapshot(org.config_history, toVer);
  if (!snap) return fail('CONFIG_VERSION_NOT_FOUND', '目标历史版本不存在');
  const v = R.validateManageConfig(snap.config);
  if (!v.ok) return fail(v.code, v.msg);
  const prevVer = Number(org.config_version) || 0;
  const version = prevVer + 1;
  const actor = orgActor(ctx);
  const newSnap = {
    version, config: v.fields, reason, changed_by: actor, changed_at: now,
    rolled_back_from: toVer
  };
  const quals = await fetchAll(ctx, 'partner_qualification', { org_id: orgId, is_deleted: _.neq(true) }, 200);
  const qStatus = R.computeQualificationStatus({ qualification_required: v.fields.qualification_required }, quals, now).status;
  const casWhere = { _id: org._id, config_version: org.config_version === undefined ? _.exists(false) : org.config_version };
  const up = await col('partner_org').where(casWhere).update({
    data: {
      manage_config: v.fields,
      config_version: version,
      config_history: R.appendHistory(org.config_history, newSnap, 20),
      qualification_required: v.fields.qualification_required,
      deposit_required: v.fields.deposit_required,
      deposit_fen: v.fields.deposit_fen,
      insurance_required: v.fields.insurance_required,
      training_cert_required: v.fields.training_cert_required,
      qualification_status: qStatus,
      updated_at: now
    }
  });
  if (!up || !up.stats || up.stats.updated !== 1) return fail('CONFIG_VERSION_CONFLICT', '参数配置版本冲突(并发更新), 请刷新重试');
  await logEvent('P2', 'partner_manage_config_rollback', openid, {
    org_id: orgId,
    change_before: { config_version: prevVer },
    change_after: { config_version: version, rolled_back_from: toVer, config: v.fields },
    reason, by: actor
  });
  return ok({
    org_id: orgId, config_version: version, rolled_back_from: toVer,
    manage_config: v.fields, qualification_status: qStatus
  });
}

// ───────── 合同/责任模板(版本化+审计+回滚) ─────────
async function partner_contract_set(ctx) {
  const { event, col, _, now, ok, fail, adminScope, openid, logEvent } = ctx;
  if (!adminScope) return fail('scope_fail_closed', '账号无有效权限作用域, 已拒绝(fail-closed)');
  const orgId = str(event.org_id);
  if (!R.isValidId(orgId)) return fail('PARTNER_ORG_BAD_FIELD', 'org_id 必填');
  const scopeErr = ctx.assertRegionScope('', orgId, 'partner.config.write');
  if (scopeErr) return scopeErr;
  if (!adminScope.is_platform) return fail('SCOPE_FORBIDDEN', '合同/责任模板仅平台角色可写');
  const reason = str(event.reason);
  if (reason.length < 2 || reason.length > 200) return fail('PARTNER_CONTRACT_REASON_REQUIRED', '合同变更须填写原因(2~200 字)');
  const org = await findOrg(ctx, orgId);
  if (!org) return fail('ORG_NOT_FOUND', '合作方不存在');
  if (org.status === 'terminated') return fail('ORG_TERMINATED', '合作方已终止, 合同只读');
  const merged = R.mergeContractFields(R.pickContractFields(org), contractPatchFromEvent(event));
  const v = R.validateContractFields(merged, { now });
  if (!v.ok) return fail(v.code, v.msg);
  const prevVer = Number(org.contract_version) || 0;
  const version = R.nextVersion(prevVer);
  const actor = orgActor(ctx);
  const snap = { version, contract: v.fields, reason, changed_by: actor, changed_at: now };
  const casWhere = { _id: org._id, contract_version: org.contract_version === undefined ? _.exists(false) : org.contract_version };
  const up = await col('partner_org').where(casWhere).update({
    data: Object.assign({
      contract_version: version,
      contract_history: R.appendHistory(org.contract_history, snap, 20),
      updated_at: now
    }, v.fields)
  });
  if (!up || !up.stats || up.stats.updated !== 1) return fail('CONTRACT_VERSION_CONFLICT', '合同版本冲突(并发更新), 请刷新重试');
  await logEvent('P2', 'partner_contract_set', openid, {
    org_id: orgId,
    change_before: { contract_version: prevVer },
    change_after: { contract_version: version, contract: v.fields },
    reason, by: actor
  });
  const out = R.projectOrgForView(Object.assign({}, org, v.fields, { contract_version: version }));
  return ok({ org_id: orgId, contract_version: version, contract: v.fields, user_data_visible: out.user_data_visible });
}

async function partner_contract_rollback(ctx) {
  const { event, col, _, now, ok, fail, adminScope, openid, logEvent } = ctx;
  if (!adminScope) return fail('scope_fail_closed', '账号无有效权限作用域, 已拒绝(fail-closed)');
  const orgId = str(event.org_id);
  if (!R.isValidId(orgId)) return fail('PARTNER_ORG_BAD_FIELD', 'org_id 必填');
  const scopeErr = ctx.assertRegionScope('', orgId, 'partner.config.write');
  if (scopeErr) return scopeErr;
  if (!adminScope.is_platform) return fail('SCOPE_FORBIDDEN', '合同/责任模板仅平台角色可回滚');
  const reason = str(event.reason);
  if (reason.length < 2 || reason.length > 200) return fail('PARTNER_CONTRACT_REASON_REQUIRED', '回滚须填写原因(2~200 字)');
  const toVer = toInt(event.to_version);
  if (!Number.isInteger(toVer) || toVer <= 0) return fail('CONTRACT_VERSION_NOT_FOUND', 'to_version 非法');
  const org = await findOrg(ctx, orgId);
  if (!org) return fail('ORG_NOT_FOUND', '合作方不存在');
  if (org.status === 'terminated') return fail('ORG_TERMINATED', '合作方已终止, 合同只读');
  const snap = R.findSnapshot(org.contract_history, toVer);
  if (!snap) return fail('CONTRACT_VERSION_NOT_FOUND', '目标历史版本不存在');
  const v = R.validateContractFields(snap.contract, { now });
  if (!v.ok) return fail(v.code, v.msg);
  const prevVer = Number(org.contract_version) || 0;
  const version = prevVer + 1;
  const actor = orgActor(ctx);
  const newSnap = {
    version, contract: v.fields, reason, changed_by: actor, changed_at: now,
    rolled_back_from: toVer
  };
  const casWhere = { _id: org._id, contract_version: org.contract_version === undefined ? _.exists(false) : org.contract_version };
  const up = await col('partner_org').where(casWhere).update({
    data: Object.assign({
      contract_version: version,
      contract_history: R.appendHistory(org.contract_history, newSnap, 20),
      updated_at: now
    }, v.fields)
  });
  if (!up || !up.stats || up.stats.updated !== 1) return fail('CONTRACT_VERSION_CONFLICT', '合同版本冲突(并发更新), 请刷新重试');
  await logEvent('P2', 'partner_contract_rollback', openid, {
    org_id: orgId,
    change_before: { contract_version: prevVer },
    change_after: { contract_version: version, rolled_back_from: toVer, contract: v.fields },
    reason, by: actor
  });
  const out = R.projectOrgForView(Object.assign({}, org, v.fields, { contract_version: version }));
  return ok({
    org_id: orgId, contract_version: version, rolled_back_from: toVer,
    contract: v.fields, user_data_visible: out.user_data_visible
  });
}

module.exports = {
  partner_org_list, partner_org_get, partner_org_apply, partner_org_review,
  partner_org_set_status, partner_org_terminate_sop,
  partner_qualification_submit, partner_qualification_review, partner_qualification_expire_scan,
  partner_manage_config_set, partner_manage_config_rollback,
  partner_contract_set, partner_contract_rollback
};
