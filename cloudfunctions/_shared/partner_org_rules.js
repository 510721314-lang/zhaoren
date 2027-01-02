// partner_org_rules.js — 区域联营 TP-6 合作方管理纯规则(规范源/单一实现, 零 DB 依赖)
// 依据: docs/specs/region-joint-operation-p0-detailed-design-v1.0.md §2.1(partner_org/partner_qualification)/§5.2(合作方域 action);
//       docs/specs/region-joint-operation-enhancement-spec.md §5.1/§10(合作方管理独立后台模块 R-07)/§12.2;
//       docs/specs/region-joint-operation-final-execution-plan-v1.0.md TP-6 行;
//       docs/specs/region-joint-operation-g0-default-params-draft-v1.0.md §四(入驻与治理默认参数 D-7 占位).
// 铁律:
//   ①状态机统一枚举 applied→reviewing→approved→active→pending_renewal/suspended/terminated; rejected 为申请驳回终态;
//     所有迁移须合法(canTransitionOrg)+调用方 CAS(where 旧状态, updated===1)+原因+审计; terminated 只能经终止 SOP 达成.
//   ②资质到期/未续保 → pending_renewal(限制新单, 不追溯已履约单); 必选资质缺失/过期/待审 → QUALIFICATION_EXPIRED / QUALIFICATION_MISSING.
//   ③敏感字段(统一社会信用代码/法人/联系方式/结算账户/资质证书号)落库一律 AES-256-GCM 密文(_enc)+脱敏掩码(_mask),
//     输出层 projectOrgForView/projectQualificationForView 永不回明文或密文; 密钥缺失 fail-closed(PARTNER_ENC_KEY_MISSING).
//   ④参数配置/合同/责任模板版本化(版本单调+快照历史+可回滚=追加新版本, 不改历史快照); 变更须原因+审计(变更前后).
//   ⑤保证金退还/扣罚双人复核(maker≠checker); 终止 SOP 五步有序(在途→冻结→保证金→发票结清→数据交还),
//     冻结期默认 30 天(G0-6 占位, 演练 drill=true 显式放行并留痕).
//   ⑥未签 DPA(dpa_signed!==true)合作方不可见用户数据(canViewUserData=false, 供 TP-7 导出/看板门控复用).
// ⚠️ 微信云开发按单函数目录打包, 不支持跨目录 require('../_shared/')。
// 本文件为「规范源」, 修改后需运行 sync-partner_org_rules.ps1 同步复制到:
//   cloudfunctions/admin-action/partner_org_rules.js
// 同步纪律: scripts/check-shared-sync.js SYNC_MAP['partner_org_rules.js'](漏同步即门禁拦截)。
// 单测: 同目录 partner_org_rules.test.js (node:test)

const crypto = require('crypto');

// ───────── 常量(设计 §2.1/§10) ─────────
const ORG_STATUSES = ['applied', 'reviewing', 'approved', 'active', 'pending_renewal', 'suspended', 'rejected', 'terminated'];
const ORG_TRANSITIONS = {
  applied: ['reviewing', 'rejected'],
  reviewing: ['approved', 'rejected'],
  approved: ['active', 'rejected'],
  active: ['pending_renewal', 'suspended', 'terminated'],
  pending_renewal: ['active', 'suspended', 'terminated'],
  suspended: ['active', 'terminated'],
  rejected: [],
  terminated: []
};
const ORG_QUAL_STATUSES = ['approved', 'pending', 'expired', 'insufficient'];
const QUAL_TYPES = ['license', 'insurance', 'industry', 'training', 'background'];
const QUAL_STATUSES = ['pending', 'approved', 'rejected', 'expired'];
const SENSITIVE_FIELDS = ['unified_social_credit_code', 'legal_rep', 'contact', 'settlement_account'];
const SLA_KEYS = ['first_response_h', 'accept_h', 'escalate_h', 'close_h'];
const TERMINATION_STEPS = ['inflight', 'settlement_freeze', 'deposit', 'invoice', 'data_return'];
const DEFAULT_TERMINATION_FREEZE_DAYS = 30;
const DAY_MS = 86400000;

// G0-6 占位默认(G0-2/G0-4 结论前仅占位; 后台可配+审计)
function defaultManageConfig() {
  return {
    qualification_required: ['license', 'training'],
    deposit_required: true,
    deposit_fen: 2000000,               // 占位 20000 元(分)
    insurance_required: true,
    insurance_min_coverage_fen: 50000000, // 占位 50 万元(分)
    training_cert_required: true,
    after_sales_sla: { first_response_h: 2, accept_h: 24, escalate_h: 48, close_h: 72 },
    penalty_cap: { order_rate_bp: 1000, single_max_fen: 2000, monthly_deposit_rate_bp: 2000 },
    insurance_claim_process: ''
  };
}

// ───────── 基础工具 ─────────
function str(v) { return typeof v === 'string' ? v.trim() : ''; }
function isInt(n) { return typeof n === 'number' && Number.isInteger(n); }
function isValidId(s) { return typeof s === 'string' && /^[A-Za-z0-9_\-:.]{1,96}$/.test(s); }
function parseBool(v, def) {
  if (v === undefined || v === null) return def;
  if (v === true || v === false) return v;
  return undefined;
}
function normalizeCityCodes(v) {
  if (!Array.isArray(v)) return [];
  const out = [];
  for (const x of v) {
    const s = str(x);
    if (s && s.length <= 64 && out.indexOf(s) < 0) out.push(s);
    if (out.length >= 20) break;
  }
  return out;
}

// ───────── 状态机(§10.4) ─────────
function canTransitionOrg(from, to) {
  if (ORG_STATUSES.indexOf(from) < 0 || ORG_STATUSES.indexOf(to) < 0) {
    return { ok: false, code: 'ORG_STATUS_INVALID', msg: '非法合作方状态' };
  }
  const allowed = ORG_TRANSITIONS[from] || [];
  if (allowed.indexOf(to) < 0) {
    return { ok: false, code: 'ORG_STATUS_TRANSITION_FORBIDDEN', msg: '状态不允许从 ' + from + ' 变更为 ' + to };
  }
  return { ok: true };
}

// ───────── 入驻申请字段校验(状态机 applied 起点) ─────────
function validateApplyFields(input) {
  const inp = input || {};
  const bad = (msg) => ({ ok: false, code: 'PARTNER_ORG_BAD_FIELD', msg });
  const name = str(inp.name);
  if (!name || name.length > 100) return bad('name 必填且 ≤100 字');
  const cities = normalizeCityCodes(inp.service_city_codes);
  if (cities.length === 0) return bad('service_city_codes 必须为非空城市编码数组(≤20 个)');
  const fields = { name, service_city_codes: cities };
  // 敏感字段: 申请时明文传入, 落库前由 buildSensitiveWrite 加密(不落明文)
  for (const k of SENSITIVE_FIELDS) {
    const v = str(inp[k]);
    if (!v || v.length > 128) return bad(k + ' 必填且 ≤128 字');
    fields[k] = v;
  }
  const opt = (k, max) => {
    const raw = inp[k] == null ? '' : String(inp[k]).trim();
    if (raw.length > max) return null;
    return raw;
  };
  const contractNo = opt('contract_no', 64);
  const contractParty = opt('contract_party', 100);
  const afterSales = opt('after_sales_party', 100);
  const compParty = opt('compensation_party', 100);
  const invoiceProfile = inp.invoice_profile == null ? 'platform' : (typeof inp.invoice_profile === 'string' ? inp.invoice_profile.trim() : inp.invoice_profile);
  if (contractNo === null || contractParty === null || afterSales === null || compParty === null) {
    return bad('合同/责任主体字段超长(contract_no≤64, party≤100)');
  }
  if (typeof invoiceProfile === 'string' && invoiceProfile.length > 100) return bad('invoice_profile 超长(≤100)');
  fields.contract_no = contractNo;
  fields.contract_party = contractParty;
  fields.after_sales_party = afterSales;
  fields.compensation_party = compParty;
  fields.invoice_profile = invoiceProfile;
  // 默认配置模板(G0-6 占位)可用申请入参覆盖(必须合法)
  const base = defaultManageConfig();
  const patch = {};
  const cfgKeys = ['qualification_required', 'deposit_required', 'deposit_fen', 'insurance_required',
    'insurance_min_coverage_fen', 'training_cert_required', 'after_sales_sla', 'penalty_cap', 'insurance_claim_process'];
  for (const k of cfgKeys) {
    if (inp[k] !== undefined) patch[k] = inp[k];
  }
  const merged = mergeManageConfig(base, patch);
  const cfg = validateManageConfig(merged);
  if (!cfg.ok) return cfg;
  fields.manage_config = cfg.fields;
  return { ok: true, fields };
}

// ───────── 合作协议/责任模板(§10.6) ─────────
function pickContractFields(src) {
  const s = src || {};
  return {
    contract_no: s.contract_no == null ? '' : s.contract_no,
    contract_party: s.contract_party == null ? '' : s.contract_party,
    after_sales_party: s.after_sales_party == null ? '' : s.after_sales_party,
    compensation_party: s.compensation_party == null ? '' : s.compensation_party,
    invoice_profile: s.invoice_profile == null ? 'platform' : s.invoice_profile,
    dpa_signed: s.dpa_signed === true,
    dpa_signed_at: s.dpa_signed_at == null ? null : s.dpa_signed_at,
    contract_template_version: s.contract_template_version == null ? '' : s.contract_template_version,
    e_sign_ref: s.e_sign_ref == null ? '' : s.e_sign_ref
  };
}
function mergeContractFields(base, patch) {
  const out = pickContractFields(base);
  const p = patch || {};
  for (const k of Object.keys(out)) {
    if (p[k] !== undefined) out[k] = p[k];
  }
  return out;
}
function validateContractFields(input, opts) {
  const c = input || {};
  const now = Number(opts && opts.now) || Date.now();
  const bad = (msg) => ({ ok: false, code: 'PARTNER_CONTRACT_BAD_FIELD', msg });
  const req = (k, max, label) => {
    const v = str(c[k]);
    if (!v || v.length > max) return '';
    return v;
  };
  const contractNo = req('contract_no', 64);
  if (!contractNo) return bad('contract_no 必填且 ≤64 字');
  const contractParty = req('contract_party', 100);
  if (!contractParty) return bad('contract_party(签约主体) 必填且 ≤100 字');
  const afterSales = req('after_sales_party', 100);
  if (!afterSales) return bad('after_sales_party(售后责任方) 必填且 ≤100 字');
  const compParty = req('compensation_party', 100);
  if (!compParty) return bad('compensation_party(赔付责任方) 必填且 ≤100 字');
  const invoiceProfile = c.invoice_profile == null ? 'platform' : (typeof c.invoice_profile === 'string' ? c.invoice_profile.trim() : c.invoice_profile);
  if (typeof invoiceProfile === 'string' && invoiceProfile.length > 100) return bad('invoice_profile 超长(≤100)');
  const dpaSigned = parseBool(c.dpa_signed, false);
  if (dpaSigned === undefined) return bad('dpa_signed 须为布尔');
  let dpaAt = c.dpa_signed_at == null || c.dpa_signed_at === '' ? null : Number(c.dpa_signed_at);
  if (dpaSigned) {
    if (dpaAt === null || !Number.isFinite(dpaAt) || dpaAt <= 0) dpaAt = now;
  } else {
    dpaAt = null;
  }
  const tplVer = c.contract_template_version == null ? '' : String(c.contract_template_version).trim();
  if (tplVer.length > 32) return bad('contract_template_version 超长(≤32)');
  const eSign = c.e_sign_ref == null ? '' : String(c.e_sign_ref).trim();
  if (eSign.length > 128) return bad('e_sign_ref 超长(≤128)');
  return {
    ok: true,
    fields: {
      contract_no: contractNo,
      contract_party: contractParty,
      after_sales_party: afterSales,
      compensation_party: compParty,
      invoice_profile: invoiceProfile,
      dpa_signed: dpaSigned,
      dpa_signed_at: dpaAt,
      contract_template_version: tplVer,
      e_sign_ref: eSign
    }
  };
}
// 未签 DPA 不可见用户数据(方案 §10/G0-3; 终止/驳回后数据交还/冻结)
function canViewUserData(org) {
  if (!org || org.dpa_signed !== true) return false;
  if (org.status === 'terminated' || org.status === 'rejected') return false;
  return true;
}

// ───────── 参数配置中心(§10.3, 版本化) ─────────
function mergeManageConfig(base, patch) {
  const out = Object.assign({}, defaultManageConfig(), base || {});
  const p = patch || {};
  for (const k of Object.keys(p)) {
    if (k === 'after_sales_sla' || k === 'penalty_cap') {
      out[k] = Object.assign({}, out[k] || {}, p[k] || {});
    } else {
      out[k] = p[k];
    }
  }
  return out;
}
function validateManageConfig(input) {
  const c = input || {};
  const bad = (msg) => ({ ok: false, code: 'PARTNER_CONFIG_BAD_FIELD', msg });
  const src = Object.assign({}, defaultManageConfig(), c);
  const qreq = [];
  if (!Array.isArray(src.qualification_required)) return bad('qualification_required 须为数组');
  for (const t of src.qualification_required) {
    if (QUAL_TYPES.indexOf(t) < 0) return bad('qualification_required 含非法资质类型: ' + t);
    if (qreq.indexOf(t) < 0) qreq.push(t);
  }
  const depReq = parseBool(src.deposit_required, false);
  if (depReq === undefined) return bad('deposit_required 须为布尔');
  const depFen = src.deposit_fen === undefined || src.deposit_fen === null ? 0 : src.deposit_fen;
  if (!isInt(depFen) || depFen < 0 || depFen > 100000000) return bad('deposit_fen 须为 0..100000000 整数(分)');
  if (depReq && depFen <= 0) return bad('deposit_required=true 时 deposit_fen 须 >0');
  if (!depReq && depFen !== 0) return bad('deposit_required=false 时 deposit_fen 必须为 0');
  const insReq = parseBool(src.insurance_required, false);
  if (insReq === undefined) return bad('insurance_required 须为布尔');
  const insMin = src.insurance_min_coverage_fen === undefined || src.insurance_min_coverage_fen === null ? 0 : src.insurance_min_coverage_fen;
  if (!isInt(insMin) || insMin < 0 || insMin > 100000000) return bad('insurance_min_coverage_fen 须为 0..100000000 整数(分)');
  if (insReq && insMin <= 0) return bad('insurance_required=true 时 insurance_min_coverage_fen 须 >0');
  if (!insReq && insMin !== 0) return bad('insurance_required=false 时 insurance_min_coverage_fen 必须为 0');
  const trainReq = parseBool(src.training_cert_required, false);
  if (trainReq === undefined) return bad('training_cert_required 须为布尔');
  const slaIn = src.after_sales_sla || {};
  const sla = {};
  const slaDef = defaultManageConfig().after_sales_sla;
  for (const k of SLA_KEYS) {
    const v = slaIn[k] === undefined ? slaDef[k] : slaIn[k];
    if (!isInt(v) || v < 1 || v > 720) return bad('after_sales_sla.' + k + ' 须为 1..720 整数(小时)');
    sla[k] = v;
  }
  const penIn = src.penalty_cap || {};
  const penDef = defaultManageConfig().penalty_cap;
  const pen = {
    order_rate_bp: penIn.order_rate_bp === undefined ? penDef.order_rate_bp : penIn.order_rate_bp,
    single_max_fen: penIn.single_max_fen === undefined ? penDef.single_max_fen : penIn.single_max_fen,
    monthly_deposit_rate_bp: penIn.monthly_deposit_rate_bp === undefined ? penDef.monthly_deposit_rate_bp : penIn.monthly_deposit_rate_bp
  };
  if (!isInt(pen.order_rate_bp) || pen.order_rate_bp < 0 || pen.order_rate_bp > 10000) return bad('penalty_cap.order_rate_bp 须为 0..10000 整数');
  if (!isInt(pen.single_max_fen) || pen.single_max_fen < 0 || pen.single_max_fen > 1000000) return bad('penalty_cap.single_max_fen 须为 0..1000000 整数(分)');
  if (!isInt(pen.monthly_deposit_rate_bp) || pen.monthly_deposit_rate_bp < 0 || pen.monthly_deposit_rate_bp > 10000) return bad('penalty_cap.monthly_deposit_rate_bp 须为 0..10000 整数');
  const process = src.insurance_claim_process == null ? '' : String(src.insurance_claim_process).trim();
  if (process.length > 500) return bad('insurance_claim_process 超长(≤500 字)');
  return {
    ok: true,
    fields: {
      qualification_required: qreq,
      deposit_required: depReq,
      deposit_fen: depFen,
      insurance_required: insReq,
      insurance_min_coverage_fen: insMin,
      training_cert_required: trainReq,
      after_sales_sla: sla,
      penalty_cap: pen,
      insurance_claim_process: process
    }
  };
}

// ───────── 资质(§5.1 partner_qualification) ─────────
function validateQualificationFields(input) {
  const inp = input || {};
  const bad = (msg) => ({ ok: false, code: 'QUALIFICATION_BAD_FIELD', msg });
  const type = str(inp.type);
  if (QUAL_TYPES.indexOf(type) < 0) return bad('type 仅支持 license/insurance/industry/training/background');
  const certNo = str(inp.cert_no);
  if (!certNo || certNo.length > 128) return bad('cert_no 必填且 ≤128 字');
  const authority = inp.issuing_authority == null ? '' : String(inp.issuing_authority).trim();
  if (authority.length > 100) return bad('issuing_authority 超长(≤100 字)');
  const vf = inp.valid_from;
  const vt = inp.valid_to;
  if (!isInt(vf) || vf < 0) return bad('valid_from 须为合法毫秒时间戳');
  if (!isInt(vt) || vt <= vf) return bad('valid_to 须为整数毫秒时间戳且晚于 valid_from');
  const files = [];
  if (inp.file_ids !== undefined) {
    if (!Array.isArray(inp.file_ids)) return bad('file_ids 须为数组');
    for (const f of inp.file_ids) {
      const s = str(f);
      if (!s || s.length > 200) return bad('file_ids 含非法值');
      if (files.indexOf(s) < 0) files.push(s);
      if (files.length >= 10) break;
    }
  }
  const regionId = inp.region_id == null ? '' : str(inp.region_id);
  if (regionId && !isValidId(regionId)) return bad('region_id 格式不正确');
  return {
    ok: true,
    fields: { type, cert_no: certNo, issuing_authority: authority, valid_from: vf, valid_to: vt, file_ids: files, region_id: regionId }
  };
}
function isQualificationExpired(q, now) {
  if (!q || q.status !== 'approved') return false;
  const vt = q.valid_to == null ? null : Number(q.valid_to);
  return vt !== null && Number.isFinite(vt) && vt < Number(now);
}
// 合作方必选资质汇总(到期→expired; 待审→pending; 缺→insufficient; 全满足→approved)
function computeQualificationStatus(org, quals, now) {
  const required = Array.isArray(org && org.qualification_required) ? org.qualification_required : [];
  const list = Array.isArray(quals) ? quals : [];
  const t = Number(now) || 0;
  if (required.length === 0) return { status: 'approved', missing: [], expired: [], pending: [] };
  const missing = [];
  const expired = [];
  const pending = [];
  for (const rt of required) {
    const rel = list.filter((q) => q && q.type === rt && q.is_deleted !== true);
    const satisfied = rel.some((q) => q.status === 'approved' && !(q.valid_to != null && Number(q.valid_to) < t));
    if (satisfied) continue;
    const hasExpired = rel.some((q) => q.status === 'expired' || (q.status === 'approved' && q.valid_to != null && Number(q.valid_to) < t));
    if (hasExpired) expired.push(rt);
    else if (rel.some((q) => q.status === 'pending')) pending.push(rt);
    else missing.push(rt);
  }
  let status = 'approved';
  if (expired.length) status = 'expired';
  else if (pending.length) status = 'pending';
  else if (missing.length) status = 'insufficient';
  return { status, missing, expired, pending };
}
// 审核/启用/续期门控: 必选资质不满足即拒绝(过期→QUALIFICATION_EXPIRED; 缺/待审→QUALIFICATION_MISSING)
function evaluateQualificationGate(org, quals, now) {
  const r = computeQualificationStatus(org, quals, now);
  if (r.status === 'approved') return { ok: true, status: 'approved', detail: r };
  if (r.status === 'expired') {
    return { ok: false, code: 'QUALIFICATION_EXPIRED', msg: '必选资质已过期: ' + r.expired.join('/'), detail: r };
  }
  if (r.status === 'pending') {
    return { ok: false, code: 'QUALIFICATION_MISSING', msg: '必选资质待审核: ' + r.pending.join('/'), detail: r };
  }
  return { ok: false, code: 'QUALIFICATION_MISSING', msg: '缺少必选资质: ' + r.missing.join('/'), detail: r };
}
// 入驻审核决定(start→reviewing / approve→approved / reject→rejected; 驳回须原因)
function validateReview(input) {
  const inp = input || {};
  const decision = str(inp.decision);
  const cur = str(inp.current_status);
  const reason = str(inp.reason);
  if (['start', 'approve', 'reject'].indexOf(decision) < 0) {
    return { ok: false, code: 'ORG_REVIEW_BAD_DECISION', msg: 'decision 仅支持 start/approve/reject' };
  }
  if (decision === 'start') {
    if (cur !== 'applied') return { ok: false, code: 'ORG_STATUS_TRANSITION_FORBIDDEN', msg: '仅 applied 可进入审核(reviewing)' };
    return { ok: true, decision, current_status: cur, next_status: 'reviewing', reason };
  }
  if (decision === 'approve') {
    if (cur !== 'reviewing') return { ok: false, code: 'ORG_STATUS_TRANSITION_FORBIDDEN', msg: '仅 reviewing 可审核通过' };
    return { ok: true, decision, current_status: cur, next_status: 'approved', reason };
  }
  if (cur !== 'applied' && cur !== 'reviewing') {
    return { ok: false, code: 'ORG_STATUS_TRANSITION_FORBIDDEN', msg: '仅 applied/reviewing 可驳回' };
  }
  if (reason.length < 2 || reason.length > 200) return { ok: false, code: 'ORG_REVIEW_BAD_REASON', msg: '驳回须填写原因(2~200 字)' };
  return { ok: true, decision, current_status: cur, next_status: 'rejected', reason };
}
// 资质审核决定
function validateQualificationReview(input) {
  const inp = input || {};
  const decision = str(inp.decision);
  const cur = str(inp.current_status);
  const reason = str(inp.reason);
  if (decision !== 'approve' && decision !== 'reject') {
    return { ok: false, code: 'QUALIFICATION_BAD_DECISION', msg: 'decision 仅支持 approve/reject' };
  }
  if (cur !== 'pending') return { ok: false, code: 'QUALIFICATION_BAD_STATUS', msg: '仅 pending 资质可审核' };
  if (decision === 'reject' && (reason.length < 2 || reason.length > 200)) {
    return { ok: false, code: 'QUALIFICATION_BAD_REASON', msg: '驳回须填写原因(2~200 字)' };
  }
  return { ok: true, decision, current_status: cur, next_status: decision === 'approve' ? 'approved' : 'rejected', reason };
}

// ───────── 版本化(配置/合同历史; 回滚=追加新版本不改历史) ─────────
function nextVersion(cur) { return (Number(cur) || 0) + 1; }
function findSnapshot(history, version) {
  if (!Array.isArray(history)) return null;
  for (const h of history) {
    if (h && Number(h.version) === Number(version)) return h;
  }
  return null;
}
function appendHistory(history, snapshot, cap) {
  const arr = Array.isArray(history) ? history.slice() : [];
  arr.push(snapshot);
  const max = cap || 20;
  return arr.length > max ? arr.slice(arr.length - max) : arr;
}

// ───────── 保证金处置(双人复核) ─────────
function validateDepositDisposition(input) {
  const inp = input || {};
  const required = inp.required === true;
  const fen = Number(inp.deposit_fen) || 0;
  const disposition = str(inp.disposition);
  const maker = str(inp.maker);
  const checker = str(inp.checker);
  if (!required || fen <= 0) {
    return { ok: true, result: { required: false, deposit_fen: fen, disposition: 'not_required', deduct_fen: 0, refund_fen: fen, maker, checker, reason: str(inp.reason) } };
  }
  if (['refund', 'deduct'].indexOf(disposition) < 0) {
    return { ok: false, code: 'DEPOSIT_BAD_DISPOSITION', msg: '保证金处置须为 refund 或 deduct' };
  }
  if (!maker || !checker) {
    return { ok: false, code: 'DEPOSIT_DUAL_REVIEW_REQUIRED', msg: '保证金处置须双人复核(maker/checker)' };
  }
  if (maker === checker) {
    return { ok: false, code: 'DEPOSIT_DUAL_REVIEW_REQUIRED', msg: '保证金处置复核人不得与经办人相同(maker≠checker)' };
  }
  let deductFen = 0;
  if (disposition === 'deduct') {
    deductFen = inp.deduct_fen;
    if (!isInt(deductFen) || deductFen <= 0 || deductFen > fen) {
      return { ok: false, code: 'DEPOSIT_BAD_AMOUNT', msg: 'deduct_fen 须为 1..deposit_fen 整数(分)' };
    }
  }
  const reason = str(inp.reason);
  if (!reason || reason.length > 200) {
    return { ok: false, code: 'DEPOSIT_BAD_REASON', msg: '保证金处置须填写原因(≤200 字)' };
  }
  return {
    ok: true,
    result: {
      required: true, deposit_fen: fen, disposition, deduct_fen: deductFen, refund_fen: fen - deductFen,
      maker, checker, reason
    }
  };
}

// ───────── 终止 SOP(§10.5) ─────────
function validateTerminationStart(input) {
  const inp = input || {};
  let days = DEFAULT_TERMINATION_FREEZE_DAYS;
  if (inp.freeze_days !== undefined && inp.freeze_days !== null && inp.freeze_days !== '') {
    days = Number(inp.freeze_days);
  }
  if (!isInt(days) || days < 1 || days > 90) {
    return { ok: false, code: 'TERMINATION_BAD_FREEZE_DAYS', msg: 'freeze_days 须为 1..90 整数(默认 30)' };
  }
  return { ok: true, freeze_days: days };
}
function createTerminationPlan(now, opts) {
  const o = opts || {};
  const days = isInt(o.freeze_days) ? o.freeze_days : DEFAULT_TERMINATION_FREEZE_DAYS;
  const steps = {};
  for (const s of TERMINATION_STEPS) steps[s] = false;
  return {
    status: 'in_progress',
    started_at: Number(now) || 0,
    started_by: str(o.started_by),
    freeze_days: days,
    freeze_until: null,
    steps,
    drill: false
  };
}
function completedTerminationSteps(t) {
  if (!t || !t.steps) return [];
  return TERMINATION_STEPS.filter((s) => t.steps[s] === true);
}
function nextTerminationStep(t) {
  if (!t || !t.steps) return TERMINATION_STEPS[0];
  for (const s of TERMINATION_STEPS) {
    if (t.steps[s] !== true) return s;
  }
  return '';
}
function isTerminationComplete(t) {
  if (!t || !t.steps) return false;
  return TERMINATION_STEPS.every((s) => t.steps[s] === true);
}
// 单步校验: 有序执行(先 inflight 再 settlement_freeze→deposit→invoice→data_return); 已完成的步幂等返回
function validateTerminationStep(input) {
  const inp = input || {};
  const step = str(inp.step);
  const t = inp.termination || {};
  const org = inp.org || {};
  const p = inp.params || {};
  const now = Number(inp.now) || 0;
  const drill = inp.drill === true;
  if (TERMINATION_STEPS.indexOf(step) < 0) return { ok: false, code: 'TERMINATION_BAD_STEP', msg: '非法终止步骤: ' + step };
  if (t.status !== 'in_progress') return { ok: false, code: 'TERMINATION_NOT_STARTED', msg: '终止 SOP 未启动或已结束' };
  if (t.steps && t.steps[step] === true) return { ok: true, idempotent: true, step, patch: null };
  const expected = nextTerminationStep(t);
  if (expected !== step) {
    return { ok: false, code: 'TERMINATION_STEP_ORDER', msg: '步骤须按顺序执行, 当前应执行: ' + (expected || '(无)') };
  }
  if (step === 'inflight') {
    const note = str(p.inflight_note);
    if (!note || note.length > 200) return { ok: false, code: 'TERMINATION_BAD_NOTE', msg: 'inflight_note 必填(≤200 字)' };
    const openOrders = Number.isFinite(Number(p.open_orders)) ? Number(p.open_orders) : 0;
    if (openOrders > 0 && p.inflight_handled !== true) {
      return { ok: false, code: 'TERMINATION_INFLIGHT_PENDING', msg: '存在在途单 ' + openOrders + ' 笔, 须确认已完成/改派(inflight_handled=true)' };
    }
    return { ok: true, step, patch: { inflight_note: note, inflight_open_orders: openOrders, inflight_handled: openOrders > 0 } };
  }
  if (step === 'settlement_freeze') {
    const hasIn = p.freeze_days !== undefined && p.freeze_days !== null && p.freeze_days !== '';
    const v = validateTerminationStart({ freeze_days: hasIn ? p.freeze_days : (t.freeze_days == null ? DEFAULT_TERMINATION_FREEZE_DAYS : t.freeze_days) });
    if (!v.ok) return v;
    const freezeUntil = now + v.freeze_days * DAY_MS;
    return { ok: true, step, patch: { freeze_days: v.freeze_days, freeze_started_at: now, freeze_until: freezeUntil } };
  }
  if (step === 'deposit') {
    const required = org.deposit_required === true;
    const fen = Number(org.deposit_fen) || 0;
    const disposition = required && fen > 0 ? str(p.deposit_disposition) : 'not_required';
    const dv = validateDepositDisposition({
      required,
      deposit_fen: fen,
      disposition,
      deduct_fen: p.deduct_fen,
      maker: str(inp.maker),
      checker: str(p.checker_account || p.checker),
      reason: str(p.deposit_reason || p.reason)
    });
    if (!dv.ok) return dv;
    const fz = t.freeze_until == null ? null : Number(t.freeze_until);
    if (fz !== null && now < fz && !drill) {
      return { ok: false, code: 'TERMINATION_FREEZE_ACTIVE', msg: '结算冻结期未满(至 ' + fz + '), 可采用演练模式 drill=true 并留痕' };
    }
    return { ok: true, step, patch: { deposit: dv.result, drill: drill || t.drill === true } };
  }
  if (step === 'invoice') {
    if (p.invoice_settled !== true) return { ok: false, code: 'TERMINATION_INVOICE_NOT_SETTLED', msg: '须确认发票/结算已结清(invoice_settled=true)' };
    const note = str(p.invoice_note);
    if (note.length > 200) return { ok: false, code: 'TERMINATION_BAD_NOTE', msg: 'invoice_note 超长(≤200 字)' };
    return { ok: true, step, patch: { invoice_note: note } };
  }
  if (step === 'data_return') {
    const mode = str(p.data_return_mode);
    if (['export_return', 'delete', 'retain_legal'].indexOf(mode) < 0) {
      return { ok: false, code: 'TERMINATION_DATA_RETURN_INVALID', msg: 'data_return_mode 仅支持 export_return/delete/retain_legal' };
    }
    const note = str(p.data_return_note);
    if (note.length > 200) return { ok: false, code: 'TERMINATION_BAD_NOTE', msg: 'data_return_note 超长(≤200 字)' };
    return { ok: true, step, patch: { data_return_mode: mode, data_return_note: note } };
  }
  return { ok: false, code: 'TERMINATION_BAD_STEP', msg: '非法终止步骤' };
}

// ───────── 敏感字段加密/脱敏(规范口径同 phone_crypt: AES-256-GCM, iv12+tag16+ct hex) ─────────
function isHexKey(k) { return !!k && /^[0-9a-f]{64}$/i.test(String(k)); }
// 密钥解析: 优先 admin_config.partner_aes_key, 回退既有 phone_aes_key; 皆无/非法 → ''(调用方 fail-closed)
function resolveSensitiveKey(config) {
  const c = config || {};
  if (isHexKey(c.partner_aes_key)) return String(c.partner_aes_key);
  if (isHexKey(c.phone_aes_key)) return String(c.phone_aes_key);
  return '';
}
function encryptSensitive(plain, keyHex) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', Buffer.from(String(keyHex), 'hex'), iv);
  const ct = Buffer.concat([cipher.update(String(plain), 'utf8'), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), ct]).toString('hex');
}
function decryptSensitive(encHex, keyHex) {
  if (!isHexKey(keyHex) || typeof encHex !== 'string' || !encHex) return '';
  const buf = Buffer.from(encHex, 'hex');
  if (buf.length < 28) return '';
  try {
    const iv = buf.subarray(0, 12);
    const tag = buf.subarray(12, 28);
    const ct = buf.subarray(28);
    const decipher = crypto.createDecipheriv('aes-256-gcm', Buffer.from(String(keyHex), 'hex'), iv);
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(ct), decipher.final()]).toString('utf8');
  } catch (e) {
    return '';
  }
}
function maskCreditCode(v) {
  const s = String(v == null ? '' : v).trim();
  if (!s) return '';
  return s.length <= 8 ? s.slice(0, 2) + '****' : s.slice(0, 4) + '****' + s.slice(-4);
}
function maskPersonName(v) {
  const s = String(v == null ? '' : v).trim();
  if (!s) return '';
  return s.slice(0, 1) + '**';
}
function maskContact(v) {
  const s = String(v == null ? '' : v).trim();
  if (!s) return '';
  if (/^\d{11}$/.test(s)) return s.slice(0, 3) + '****' + s.slice(7);
  return s.length <= 4 ? s.slice(0, 1) + '***' : s.slice(0, 2) + '***' + s.slice(-2);
}
function maskAccount(v) {
  const s = String(v == null ? '' : v).replace(/\s+/g, '');
  if (!s) return '';
  if (s.length <= 8) return s.slice(0, 2) + '****';
  return s.slice(0, 4) + '****' + s.slice(-4);
}
const SENSITIVE_MASKS = {
  unified_social_credit_code: maskCreditCode,
  legal_rep: maskPersonName,
  contact: maskContact,
  settlement_account: maskAccount
};
// 入驻写入补丁: 四敏感字段 → { <k>_enc, <k>_mask }; 密钥缺失 fail-closed
function buildSensitiveWrite(input, keyHex) {
  if (!isHexKey(keyHex)) {
    return { ok: false, code: 'PARTNER_ENC_KEY_MISSING', msg: '敏感字段加密密钥未配置(admin_config.partner_aes_key 或 phone_aes_key)' };
  }
  const inp = input || {};
  const patch = {};
  for (const k of SENSITIVE_FIELDS) {
    const plain = str(inp[k]);
    if (!plain) return { ok: false, code: 'PARTNER_ORG_BAD_FIELD', msg: k + ' 必填' };
    patch[k + '_enc'] = encryptSensitive(plain, keyHex);
    patch[k + '_mask'] = SENSITIVE_MASKS[k](plain);
  }
  return { ok: true, patch };
}
// 输出投影: 永不回明文/密文; 掩码优先取落库 _mask, 兼容 TP-1 夹具明文按口径现算
function projectOrgForView(org, opts) {
  if (!org || typeof org !== 'object') return null;
  const summary = !!(opts && opts.summary);
  const out = {};
  for (const k of Object.keys(org)) {
    if (SENSITIVE_FIELDS.indexOf(k) >= 0) continue;
    if (/_enc$/.test(k) && SENSITIVE_FIELDS.indexOf(k.replace(/_enc$/, '')) >= 0) continue;
    if (summary && (k === 'config_history' || k === 'contract_history' || k === 'termination' || k === 'deposit_transactions' || k === 'manage_config')) continue;
    out[k] = org[k];
  }
  for (const k of SENSITIVE_FIELDS) {
    let mask = org[k + '_mask'] ? String(org[k + '_mask']) : '';
    if (!mask && typeof org[k] === 'string' && org[k]) mask = SENSITIVE_MASKS[k](org[k]);
    out[k + '_mask'] = mask;
  }
  out.has_sensitive_enc = SENSITIVE_FIELDS.every((k) => typeof org[k + '_enc'] === 'string' && org[k + '_enc'].length > 0);
  out.user_data_visible = canViewUserData(org);
  return out;
}
function projectQualificationForView(q) {
  if (!q || typeof q !== 'object') return null;
  const out = {};
  for (const k of Object.keys(q)) {
    if (k === 'cert_no' || k === 'cert_no_enc') continue;
    out[k] = q[k];
  }
  out.cert_no_mask = q.cert_no_mask || (typeof q.cert_no === 'string' && q.cert_no ? maskAccount(q.cert_no) : '');
  return out;
}

module.exports = {
  ORG_STATUSES, ORG_TRANSITIONS, ORG_QUAL_STATUSES, QUAL_TYPES, QUAL_STATUSES,
  SENSITIVE_FIELDS, SLA_KEYS, TERMINATION_STEPS, DEFAULT_TERMINATION_FREEZE_DAYS, DAY_MS,
  defaultManageConfig, isInt, isValidId, parseBool, normalizeCityCodes,
  canTransitionOrg,
  validateApplyFields,
  pickContractFields, mergeContractFields, validateContractFields, canViewUserData,
  mergeManageConfig, validateManageConfig,
  validateQualificationFields, isQualificationExpired, computeQualificationStatus, evaluateQualificationGate,
  validateReview, validateQualificationReview,
  nextVersion, findSnapshot, appendHistory,
  validateDepositDisposition,
  validateTerminationStart, createTerminationPlan, completedTerminationSteps, nextTerminationStep,
  isTerminationComplete, validateTerminationStep,
  isHexKey, resolveSensitiveKey, encryptSensitive, decryptSensitive,
  maskCreditCode, maskPersonName, maskContact, maskAccount,
  buildSensitiveWrite, projectOrgForView, projectQualificationForView
};
