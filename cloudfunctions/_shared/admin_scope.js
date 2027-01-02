// admin_scope.js — 区域联营 TP-2: 后台账号作用域解析/越权断言/查询注入/数据策略投影(规范源)
// 依据:
//   docs/specs/region-joint-operation-p0-detailed-design-v1.0.md §3(权限矩阵验收口径/数据策略 D-6/红线七类);
//   docs/specs/region-joint-operation-enhancement-spec.md §5.2(admin_accounts 扩展与鉴权优先级)/§6.2(权限矩阵)/§6.4(执行机制);
//   roadmap TP-2 行: resolveScope/assertScope/scopeFilter/applyDataPolicy + admin_accounts 扩展 + sync SHA 门禁。
// 铁律:
//   ①fail-closed: scope_role 与旧 role 皆无/非法 → resolveScope 返回 null, 调用方必须拒绝(方案 §5.2);
//     区域级角色(R_*)缺 org_id 或 region_ids 为空 → 同样 null; 未声明 action/能力 → 默认拒绝。
//   ②兼容: 旧账号无 scope_role 时按旧 role 映射平台级(R1→P_SUPER/R2→P_AUDIT/R3→P_OPS), is_legacy=true,
//     旧链路 canAccess 行为逐字不变(TP-2 零行为变更); 有 scope_role 时按新作用域(scope_role 优先, 方案 §5.2)。
//   ③红线七类不可配置放宽(方案 §6.3): 原始身份证号/证件照、原始手机号(只能脱敏)、支付凭证、其他区域/合作方数据
//     (scope 层断言)、未满 18 周岁数据(整行剔除)、健康/医疗/生物特征、原始附件下载 —— applyDataPolicy 恒强制裁剪,
//     调用方传入更宽松 policy 也无法解除(测试覆盖「策略不可放宽红线」)。
//   ④本模块纯函数零 DB 依赖(wx-server-sdk 亦不引), 会话/token→账号文档的解析留在 admin-action/index.js 身份链
//     (设计 §6.4 resolveScope(token) 的 P0 落地口径: token 解析与账号读取在消费方, 本模块吃 admin_accounts 文档);
//     区域资源字段(region_id/org_id)随 TP-4 区域化查询落地, 本阶段 assertScope/scopeFilter 以注入点形式就位。
// 口径备忘:
//   - P0 的 SCOPE_ACTION_GRANTS 为 action 级粗粒度门(未声明=拒, fail-closed); 「按授权/审批链」细粒度项
//     (P_OPS 区域配置发布、R_FINANCE 结算规则、区域角色导出审批等)待对应机制落地后再显式声明。
//   - 现存区域无 scope_role 账号(云端实勘 2027-01-01: 5 账号全为合法 R1/R3), 旧链路 fail-closed 化零行为变更。
// ⚠️ 微信云开发按单函数目录打包, 不支持跨目录 require('../_shared/')。
// 本文件为「规范源」, 修改后需运行 sync-admin_scope.ps1 同步复制到:
//   cloudfunctions/admin-action/admin_scope.js
// 同步纪律: scripts/check-shared-sync.js SYNC_MAP['admin_scope.js'](漏同步即门禁拦截)。

// ───────── 角色常量(方案 §6.1) ─────────
const PLATFORM_ROLES = ['P_SUPER', 'P_OPS', 'P_AUDIT', 'P_FINANCE'];
const REGION_ROLES = ['R_ADMIN', 'R_OPS', 'R_REVIEW', 'R_FINANCE', 'R_CS'];
const ALL_SCOPE_ROLES = PLATFORM_ROLES.concat(REGION_ROLES);
// 旧 R1/R2/R3 → 平台级映射(方案 §5.2: R1→P_SUPER、R2→P_AUDIT、R3→P_OPS)
const LEGACY_ROLE_MAP = { R1: 'P_SUPER', R2: 'P_AUDIT', R3: 'P_OPS' };
const LEGACY_ROLES = ['R1', 'R2', 'R3'];

// ───────── 数据策略默认值(方案 §3.2/§6.3, D-6) ─────────
const DEFAULT_DATA_POLICY = {
  order_detail_level: 'summary',          // full/summary/masked, 区域默认 summary(仅金额/状态/时间)
  user_info_level: 'masked_only',         // masked_only/no_contact/deny, 默认昵称脱敏+手机号掩码
  complaint_visibility: 'own_region_masked', // own_region_masked/deny/read
  export_allowed: false                   // 未完成 DPA/隐私改版前不开放区域导出(G0-3)
};
// 合法枚举(非法值一律回默认安全档, fail-closed)
const POLICY_ENUMS = {
  order_detail_level: ['full', 'summary', 'masked'],
  user_info_level: ['masked_only', 'no_contact', 'deny'],
  complaint_visibility: ['own_region_masked', 'deny', 'read']
};

// ───────── 红线七类(方案 §6.3, 不可配置放宽) ─────────
// 分类键: 身份证/手机号/支付凭证/他区数据(scope 层)/未成年人/健康医疗生物特征/原始附件
const REDLINE_CATEGORIES = [
  'id_card_raw', 'phone_raw', 'payment_credential', 'cross_region_data',
  'minor_under_18', 'health_medical_bio', 'attachment_raw'
];
// 字段名命中即剥离(与 policy 无关, 恒强制); phone_raw 走脱敏/剥离双轨见 applyDataPolicy
const REDLINE_STRIP_PATTERNS = [
  [/^(id_?card|identity)(_.*)?$/i, 'id_card_raw'],
  [/^id_?number$/i, 'id_card_raw'],
  [/^cert(_?no|number|_?img|_?photo|_?pic|_?url|_?file)$/i, 'id_card_raw'],
  [/^pay(ment)?_?(voucher|proof|credential|receipt)$/i, 'payment_credential'],
  [/^voucher_?(img|photo|pic|url|file)$/i, 'payment_credential'],
  [/^pay_?(img|pic|photo|url|file|screenshot)$/i, 'payment_credential'],
  [/^(health|medical|biometric)(_.*)?$/i, 'health_medical_bio'],
  [/^face_?(img|photo|data|print)$/i, 'health_medical_bio'],
  [/^(genome|dna|blood_type)(_.*)?$/i, 'health_medical_bio'],
  [/^(attachment|raw_?file|file_?raw)(_.*)?$/i, 'attachment_raw']
];
// 联系方式/用户标识字段(按 user_info_level 脱敏或剥离)
const PHONE_FIELDS = [/^phone(_.*)?$/i, /^mobile(_.*)?$/i, /^tel(_.*)?$/i, /^contact_?phone$/i];
const NICK_FIELDS = [/^(user_?name|nick(_?name)?|user_?nick_?name)$/i];
const ADDRESS_FIELDS = [/^(address|addr|location_detail)(_.*)?$/i, /^door(_.*)?$/i];
// 密文/哈希/键类字段豁免(非原始 PII 且 phone_hash 是确定性查询键, 掩码会破坏查询口径)
const TECHNICAL_FIELDS = /(_hash|_enc|encrypted|_cipher|_key|_sig|_token)$/i;
// 订单 summary 投影白名单(仅金额/状态/时间 + 归属标识, 方案 §6.3)
const ORDER_SUMMARY_KEEP = [
  '_id', 'order_id', 'order_no', 'demand_id', 'status', 'scene', 'city', 'region_id', 'org_id',
  'amount_fen', 'pay_amount_fen', 'total_fen', 'partner_income_fen', 'tip_total_fen',
  'platform_fee_fen', 'rate_fen', 'settle_status', 'created_at', 'updated_at'
];

// ───────── 权限矩阵(方案 §6.2, 能力 → 允许的 scope_role) ─────────
// P_OPS 的「按授权」项(区域配置发布/暂停开关细授权)P0 未授, 待授权机制落地再声明
// 2027-01-02 P0 技术遗留补齐: 区域主数据 CRUD/绑定/路由按详细设计 §5.2 平台 P_SUPER/P_OPS 放行(区域配置版本写仍仅 P_SUPER)
const CAPABILITY_GRANTS = {
  'region.manage': ['P_SUPER', 'P_OPS'],
  'partner.review': ['P_SUPER', 'P_OPS', 'P_AUDIT', 'R_ADMIN', 'R_REVIEW'],
  'partner.config.read': ['P_SUPER', 'P_OPS', 'R_ADMIN'],
  'partner.config.write': ['P_SUPER', 'P_OPS'],
  'region.config.read': PLATFORM_ROLES.concat(REGION_ROLES),
  'region.config.write': ['P_SUPER'],
  'settlement.rule.write': ['P_SUPER', 'P_FINANCE'],
  'order.read': PLATFORM_ROLES.concat(REGION_ROLES),
  'order.refund': ['P_SUPER', 'P_OPS', 'P_AUDIT', 'R_REVIEW'],
  'ledger.read': ['P_SUPER', 'P_OPS', 'P_FINANCE', 'R_ADMIN', 'R_FINANCE'],
  'ledger.adjust': ['P_SUPER', 'P_FINANCE', 'R_FINANCE'],
  'export': ['P_SUPER', 'P_OPS', 'P_AUDIT', 'P_FINANCE', 'R_ADMIN', 'R_OPS', 'R_FINANCE'],
  'region.pause': ['P_SUPER', 'P_OPS'],
  'ticket.handle': ['P_SUPER', 'P_OPS', 'R_CS']
};

// ───────── action 级放行表(P0 粗粒度, 未声明=拒绝/fail-closed; P_SUPER 恒放行) ─────────
// 口径: P_OPS ≈ 现网 R3 全集 + 合作方审核 + 争议处置; P_AUDIT ≈ 现网 R2 审核域;
//       区域角色仅本域只读/审核动作(区域过滤随 TP-4 区域化查询接线)。
const SCOPE_ACTION_GRANTS = {
  P_OPS: [
    'dashboard', 'config_get', 'config_log_list', 'legal_doc_list', 'legal_doc_get',
    'home_activity_list', 'home_activity_create', 'home_activity_update', 'home_activity_delete',
    'upload_image', 'notice_send', 'kefu_conv_list', 'kefu_conv_reply',
    'user_list', 'user_detail', 'partner_list', 'partner_detail',
    'finance_list', 'finance_stats', 'withdraw_list', 'settlement_list', 'credit_log_list', 'penalty',
    'exam_subject_list', 'exam_subject_detail', 'exam_subject_create', 'exam_subject_update',
    'exam_subject_delete', 'exam_bank_seed', 'exam_subject_overview', 'exam_subject_meta_update',
    'question_list', 'question_detail', 'question_upsert', 'question_delete',
    'question_bulk_status', 'question_import_markdown', 'content_list', 'content_detail',
    'report_list', 'blog_list', 'demand_list', 'demand_offline',
    'order_list', 'order_query', 'order_detail',
    'dispute_list', 'dispute_detail', 'dispute_handle',
    'no_show_report_list', 'no_show_decide',
    'partner_profile_pending_list', 'partner_profile_review', 'review',
    // TP-5: 台账/对账单只读(方案 §6.2 P_OPS 只读; 写/发布/调整均未授)
    'settlement_rule_get', 'ledger_list', 'statement_list', 'statement_get', 'statement_poll',
    // TP-6: 合作方管理(R-07 平台运营域: 提交/审核/状态机/资质/到期扫描/参数与合同版本化/终止 SOP)
    'partner_org_list', 'partner_org_get', 'partner_org_apply', 'partner_org_review',
    'partner_org_set_status', 'partner_org_terminate_sop',
    'partner_qualification_submit', 'partner_qualification_review', 'partner_qualification_expire_scan',
    'partner_manage_config_set', 'partner_manage_config_rollback',
    'partner_contract_set', 'partner_contract_rollback',
    // TP-7: 看板/导出/工单(平台运营: 看板/策略/导出任务与审批/下载/取消/工单路由/SLA)
    'region_dashboard', 'region_timer_status', 'dashboard_export_async',
    'data_policy_get', 'data_policy_set', 'data_policy_rollback',
    'export_task_create', 'export_task_list', 'export_task_poll', 'export_approve', 'export_task_download', 'export_task_cancel',
    'ticket_route', 'ticket_list', 'ticket_sla_get', 'ticket_sla_set',
    // P0 技术遗留补齐: 区域主数据 CRUD/状态、绑定/路由、配置只读、改派申请/审批/列表
    'region_list', 'region_create', 'region_update', 'region_set_status',
    'region_org_bind', 'region_org_unbind', 'region_org_set_status', 'routing_config_set',
    'region_config_get',
    'region_override_request', 'region_override_approve', 'region_override_list'
  ],
  P_AUDIT: [
    'audit_init', 'audit_query', 'audit_verify', 'evidence_query',
    'partner_profile_pending_list', 'partner_profile_review', 'review',
    'im_degraded_list', 'im_message_admin_list', 'report_list', 'report_handle',
    'safety_log_list', 'insurance_list',
    'blog_list', 'blog_offline', 'blog_restore', 'blog_delete', 'blog_comment_list', 'blog_comment_delete',
    'demand_list', 'demand_offline', 'order_list', 'order_query', 'order_detail',
    'dispute_list', 'dispute_detail', 'dispute_handle',
    'no_show_report_list', 'no_show_decide', 'penalty',
    // TP-6: 合作方审核域只读+审核(CAPABILITY_GRANTS partner.review; 写配置/状态未授)
    'partner_org_list', 'partner_org_get', 'partner_org_review', 'partner_qualification_review',
    // TP-7: 看板/策略/导出只读与下载/工单只读(审核域, 不授审批与平台写配置)
    'region_dashboard', 'region_timer_status', 'data_policy_get',
    'export_task_list', 'export_task_poll', 'export_task_download',
    'ticket_list', 'ticket_sla_get',
    // P0 技术遗留补齐: 区域/配置/改派只读
    'region_list', 'region_config_get', 'region_override_list'
  ],
  P_FINANCE: [
    'finance_list', 'finance_stats', 'withdraw_list', 'settlement_list', 'order_query',
    // TP-5: 结算规则配置中心(仅结算规则与财务会签, 方案 §6.2)/台账/对账单/双人复核调整单
    'settlement_rule_get', 'settlement_rule_set', 'settlement_rule_publish', 'settlement_rule_rollback',
    'ledger_list', 'statement_list', 'statement_generate_async', 'statement_poll', 'statement_get',
    'statement_confirm', 'statement_dispute', 'statement_simulate_pay', 'statement_close',
    'adjustment_request', 'adjustment_approve',
    // TP-7: 导出审批链财务会签/导出只读下载/策略只读(不授策略写与看板/工单)
    'data_policy_get', 'export_task_list', 'export_task_poll', 'export_approve', 'export_task_download',
    'ticket_sla_get',
    // P0 技术遗留补齐: 区域配置只读
    'region_config_get'
  ],
  R_ADMIN: [
    'partner_list', 'partner_detail', 'user_list', 'user_detail',
    'order_list', 'order_query', 'order_detail', 'demand_list', 'dispute_list', 'dispute_detail',
    // TP-5: 本区台账/对账单只读
    'settlement_rule_get', 'ledger_list', 'statement_list', 'statement_get', 'statement_poll',
    // TP-6: 合作方管理区域提交+本合作方只读/审核(方案 §6.2: 区域提交, 平台最终配置写未授)
    'partner_org_list', 'partner_org_get', 'partner_org_apply', 'partner_org_review',
    'partner_qualification_submit', 'partner_qualification_review',
    // TP-7: 本区看板/导出申请(默认关, 需策略开启+DPA 签署, 审批链通过方可下载)/工单路由与列表/SLA 只读
    'region_dashboard', 'region_timer_status', 'dashboard_export_async', 'data_policy_get',
    'export_task_create', 'export_task_list', 'export_task_poll', 'export_task_download', 'export_task_cancel',
    'ticket_route', 'ticket_list', 'ticket_sla_get',
    // P0 技术遗留补齐: 本区配置只读 + 改派申请(本合作方)/列表
    'region_config_get', 'region_override_request', 'region_override_list'
  ],
  R_OPS: [
    'user_list', 'user_detail', 'order_list', 'order_query', 'order_detail', 'demand_list',
    // TP-7: 本区看板/导出申请/工单只读
    'region_dashboard', 'region_timer_status', 'data_policy_get',
    'export_task_create', 'export_task_list', 'export_task_poll', 'export_task_download', 'export_task_cancel',
    'ticket_list', 'ticket_sla_get',
    // P0 技术遗留补齐: 本区配置只读 + 改派申请/列表
    'region_config_get', 'region_override_request', 'region_override_list'
  ],
  R_REVIEW: [
    'audit_init', 'audit_query', 'audit_verify', 'evidence_query',
    'partner_profile_pending_list', 'partner_profile_review', 'review',
    'report_list', 'report_handle', 'safety_log_list', 'insurance_list',
    'im_degraded_list', 'im_message_admin_list', 'blog_list', 'blog_comment_list',
    'demand_list', 'order_list', 'order_query', 'order_detail',
    'dispute_list', 'dispute_detail', 'dispute_handle',
    'no_show_report_list', 'no_show_decide',
    // TP-6: 合作方/资质审核只读+审核(本合作方; CAPABILITY_GRANTS partner.review)
    'partner_org_list', 'partner_org_get', 'partner_org_review', 'partner_qualification_review',
    // TP-7: 看板/策略只读(审核域, 无导出能力)
    'region_dashboard', 'region_timer_status', 'data_policy_get', 'ticket_sla_get',
    // P0 技术遗留补齐: 本区配置只读
    'region_config_get'
  ],
  R_FINANCE: [
    'finance_list', 'finance_stats', 'withdraw_list', 'settlement_list', 'order_query',
    // TP-5: 本区台账/对账单只读 + 对账差异调整发起/复核(方案 §6.2; 规则配置 P0 未授「按授权」项)
    'settlement_rule_get', 'ledger_list', 'statement_list', 'statement_poll', 'statement_get',
    'adjustment_request', 'adjustment_approve',
    // TP-7: 本区看板/导出申请(受策略+DPA+审批链约束; 无审批权)
    'region_dashboard', 'region_timer_status', 'data_policy_get',
    'export_task_create', 'export_task_list', 'export_task_poll', 'export_task_download', 'export_task_cancel',
    'ticket_sla_get',
    // P0 技术遗留补齐: 本区配置只读
    'region_config_get'
  ],
  R_CS: [
    'kefu_conv_list', 'kefu_conv_reply',
    // TP-7: 工单域(仅本区已路由工单: 列表/路由操作/升级/SLA 只读)
    'ticket_route', 'ticket_list', 'ticket_sla_get'
  ]
};

// ───────── 内部工具 ─────────
function str(v) { return typeof v === 'string' ? v.trim() : ''; }
function sanitizeRegionIds(v) {
  if (!Array.isArray(v)) return [];
  const out = [];
  for (const x of v) {
    const s = str(x);
    if (s && s.length <= 64 && out.indexOf(s) < 0) out.push(s);
    if (out.length >= 50) break;
  }
  return out;
}
function maskPhone(p) {
  const s = String(p == null ? '' : p);
  return s.length >= 7 ? s.slice(0, 3) + '****' + s.slice(-4) : '****';
}
function maskName(n) {
  const s = String(n == null ? '' : n);
  return s ? s.slice(0, 1) + '**' : '';
}
function firstMatch(key, patterns) {
  for (const re of patterns) if (re.test(key)) return true;
  return false;
}

// ───────── resolveScope: admin_accounts 文档 → 作用域(皆无/非法 → null, fail-closed) ─────────
// 优先级(方案 §5.2): 有 scope_role 按新作用域 → 旧 role 映射平台级兼容 → 都没有/非法 → null
function resolveScope(acc) {
  if (!acc || typeof acc !== 'object') return null;
  const base = { admin_id: str(acc._id) || str(acc.account), is_legacy: false };
  const sr = str(acc.scope_role);
  if (sr) {
    if (PLATFORM_ROLES.indexOf(sr) >= 0) {
      // 平台级: 全平台范围, 忽略多余 org/region 字段(新账号不允许混挂区域范围)
      return Object.assign(base, { scope_role: sr, org_id: '', region_ids: [], is_platform: true, legacy_role: '' });
    }
    if (REGION_ROLES.indexOf(sr) >= 0) {
      const orgId = str(acc.org_id);
      const regionIds = sanitizeRegionIds(acc.region_ids);
      // 区域级必须带 org_id + 非空 region_ids(方案 §6.1), 缺即 fail-closed
      if (!orgId || orgId.length > 64 || regionIds.length === 0) return null;
      return Object.assign(base, { scope_role: sr, org_id: orgId, region_ids: regionIds, is_platform: false, legacy_role: '' });
    }
    return null; // scope_role 非法 → fail-closed(不回退旧 role, 防双轨混用提权)
  }
  const lr = str(acc.role);
  if (LEGACY_ROLES.indexOf(lr) < 0) return null; // 旧 role 缺失/非法 → fail-closed
  return Object.assign(base, {
    scope_role: LEGACY_ROLE_MAP[lr], org_id: '', region_ids: [],
    is_platform: true, is_legacy: true, legacy_role: lr
  });
}

// ───────── assertScope: 越权断言(返回 {ok, code?, msg?}, 不抛错, 调用方转 fail()) ─────────
// assertScope(scope, resourceRegionId, orgId, permission)
//   resourceRegionId/orgId: 目标资源归属(可空; 空则只做能力校验, 区域过滤随 TP-4 接线)
//   permission: CAPABILITY_GRANTS 能力键(可空)
function assertScope(scope, resourceRegionId, orgId, permission) {
  if (!scope || typeof scope !== 'object') {
    return { ok: false, code: 'SCOPE_FAIL_CLOSED', msg: '账号无有效权限作用域, 已拒绝(fail-closed)' };
  }
  if (permission) {
    if (scope.scope_role !== 'P_SUPER') {
      const grants = CAPABILITY_GRANTS[permission];
      if (!grants || grants.indexOf(scope.scope_role) < 0) {
        return { ok: false, code: 'SCOPE_FORBIDDEN', msg: '无权限执行此操作(能力受限: ' + permission + ')' };
      }
    }
  }
  if (!scope.is_platform) {
    const rid = str(resourceRegionId);
    if (rid && scope.region_ids.indexOf(rid) < 0) {
      return { ok: false, code: 'CROSS_REGION_FORBIDDEN', msg: '无权限访问其他区域数据' };
    }
    const oid = str(orgId);
    if (oid && oid !== scope.org_id) {
      return { ok: false, code: 'SCOPE_FORBIDDEN', msg: '无权限访问其他合作方数据' };
    }
  }
  return { ok: true };
}

// ───────── scopeFilter: 区域角色查询条件注入(平台角色不限) ─────────
// 返回纯描述符({region_id:{$in:[...]}, org_id}), 调用方转 db.command(_.in); null=scope 无效必须 fail-closed
function scopeFilter(scope) {
  if (!scope || typeof scope !== 'object') return null;
  if (scope.is_platform) return {};
  return { region_id: { $in: scope.region_ids.slice() }, org_id: scope.org_id };
}

// ───────── canScopeAccess: action 级门控(旧链路恒 true 由 canAccess 管; 未声明=拒绝) ─────────
function canScopeAccess(scope, action) {
  if (!scope || typeof scope !== 'object') return false;
  if (scope.is_legacy) return true;
  if (scope.scope_role === 'P_SUPER') return true;
  const grants = SCOPE_ACTION_GRANTS[scope.scope_role];
  return !!(grants && grants.indexOf(action) >= 0);
}

// ───────── validateScopeAccount: 创建账号时的 scope 字段校验(action_admin_account 用) ─────────
function validateScopeAccount(input) {
  const inp = input || {};
  const sr = str(inp.scope_role);
  if (!sr || ALL_SCOPE_ROLES.indexOf(sr) < 0) {
    return { ok: false, code: 'acc_bad_scope_role', msg: 'scope_role 只能是 P_SUPER/P_OPS/P_AUDIT/P_FINANCE/R_ADMIN/R_OPS/R_REVIEW/R_FINANCE/R_CS' };
  }
  if (PLATFORM_ROLES.indexOf(sr) >= 0) {
    return { ok: true, fields: { scope_role: sr, org_id: '', region_ids: [] } };
  }
  const orgId = str(inp.org_id);
  if (!orgId || orgId.length > 64) {
    return { ok: false, code: 'acc_scope_need_org', msg: '区域级角色必须绑定 org_id(≤64 位)' };
  }
  const regionIds = sanitizeRegionIds(inp.region_ids);
  if (regionIds.length === 0) {
    return { ok: false, code: 'acc_scope_need_region', msg: '区域级角色必须绑定非空 region_ids(≤50 个)' };
  }
  return { ok: true, fields: { scope_role: sr, org_id: orgId, region_ids: regionIds } };
}

// ───────── 数据策略归一化(非法值回默认安全档, fail-closed) ─────────
function normalizeDataPolicy(policy) {
  const p = (policy && typeof policy === 'object') ? policy : {};
  const out = {};
  for (const k of Object.keys(DEFAULT_DATA_POLICY)) {
    const v = p[k];
    if (typeof DEFAULT_DATA_POLICY[k] === 'boolean') out[k] = v === true;
    else out[k] = POLICY_ENUMS[k].indexOf(v) >= 0 ? v : DEFAULT_DATA_POLICY[k];
  }
  return out;
}

// ───────── 红线字段裁剪(单行, 恒强制; hits 收集分类) ─────────
// containers: 嵌套用户/投诉对象一层(contact/user/user_info/complainant)
function stripRedlines(row, hits, userInfoLevel) {
  const containers = ['user', 'user_info', 'contact', 'complainant'];
  const walk = (obj) => {
    for (const key of Object.keys(obj)) {
      if (TECHNICAL_FIELDS.test(key)) continue; // 密文/哈希/键类: 非原始 PII, 原样保留
      let hitCat = null;
      for (const pair of REDLINE_STRIP_PATTERNS) {
        if (pair[0].test(key)) { hitCat = pair[1]; break; }
      }
      if (hitCat) {
        delete obj[key];
        if (hits.indexOf(hitCat) < 0) hits.push(hitCat);
        continue;
      }
      if (firstMatch(key, PHONE_FIELDS)) {
        if (userInfoLevel === 'deny' || userInfoLevel === 'no_contact') {
          delete obj[key];
          if (hits.indexOf('phone_raw') < 0) hits.push('phone_raw');
        } else {
          obj[key] = maskPhone(obj[key]); // masked_only: 原始手机号只能脱敏(方案 §6.3)
        }
        continue;
      }
      if (firstMatch(key, ADDRESS_FIELDS)) {
        delete obj[key]; // 地址细节对区域角色恒剥离(保留城市级归属字段 city 不受影响)
        continue;
      }
      if (firstMatch(key, NICK_FIELDS)) {
        obj[key] = maskName(obj[key]);
        continue;
      }
      const v = obj[key];
      if (v && typeof v === 'object' && containers.indexOf(key) >= 0) walk(v);
    }
  };
  walk(row);
}

// ───────── 红线字段检测(只记录不裁剪): summary 投影前对源行审计红线命中 ─────────
function detectRedlines(row, hits) {
  const containers = ['user', 'user_info', 'contact', 'complainant'];
  const walk = (obj) => {
    for (const key of Object.keys(obj)) {
      if (TECHNICAL_FIELDS.test(key)) continue;
      let hitCat = null;
      for (const pair of REDLINE_STRIP_PATTERNS) {
        if (pair[0].test(key)) { hitCat = pair[1]; break; }
      }
      if (hitCat) { if (hits.indexOf(hitCat) < 0) hits.push(hitCat); }
      else if (firstMatch(key, PHONE_FIELDS) && hits.indexOf('phone_raw') < 0) hits.push('phone_raw');
      const v = obj[key];
      if (v && typeof v === 'object' && !Array.isArray(v) && containers.indexOf(key) >= 0) walk(v);
    }
  };
  walk(row);
}

// ───────── applyDataPolicy: 字段裁剪/投影(scope+rows+policy → {rows, redline_hits, policy}) ─────────
// 平台角色(is_platform)P0 全量放行(红线约束的是区域/合作方可见性与导出, 方案 §6.3);
// null scope → 空集 fail-closed; 未满 18 行整行剔除(禁导出/禁见, 法定监护人流程另行)。
function applyDataPolicy(scope, rows, policy) {
  const pol = normalizeDataPolicy(policy);
  if (!rows || !Array.isArray(rows)) return { rows: [], redline_hits: ['rows_not_array'], policy: pol };
  if (!scope || typeof scope !== 'object') return { rows: [], redline_hits: ['scope_missing'], policy: pol };
  if (scope.is_platform) return { rows: rows.slice(), redline_hits: [], policy: pol };
  const hits = [];
  const out = [];
  for (const row of rows) {
    if (!row || typeof row !== 'object' || Array.isArray(row)) continue;
    // 未满 18: 整行剔除(红线七类之一, 另走法定监护人流程)
    const age = Number(row.age != null ? row.age : row.user_age);
    if ((age !== 0 && age > 0 && age < 18) || row.is_minor === true) {
      if (hits.indexOf('minor_under_18') < 0) hits.push('minor_under_18');
      continue;
    }
    const r = Object.assign({}, row);
    if (pol.order_detail_level === 'summary') {
      detectRedlines(r, hits); // 投影白名单外即不可见, 但红线命中仍须审计可见
      // 仅金额/状态/时间/归属标识(方案 §6.3); 用户标识不在白名单即不可见
      const proj = {};
      for (const k of ORDER_SUMMARY_KEEP) {
        if (Object.prototype.hasOwnProperty.call(r, k)) proj[k] = r[k];
      }
      stripRedlines(proj, hits, pol.user_info_level);
      out.push(proj);
      continue;
    }
    // full/masked: 全字段 − 红线 − 联系方式按档(源行红线审计与 summary 同口径)
    detectRedlines(r, hits);
    stripRedlines(r, hits, pol.user_info_level);
    if (pol.complaint_visibility === 'deny' && r.complainant) {
      delete r.complainant; // 投诉可见性 deny: 投诉人信息整块剥离(配置收紧, 非红线违规, 不记 hits)
    }
    out.push(r);
  }
  return { rows: out, redline_hits: hits, policy: pol };
}

// ───────── canExport: 导出门(默认 export_allowed=false; R_REVIEW/R_CS 无导出能力) ─────────
function canExport(scope, policy) {
  if (!scope || typeof scope !== 'object') {
    return { ok: false, code: 'SCOPE_FAIL_CLOSED', msg: '账号无有效权限作用域, 已拒绝(fail-closed)' };
  }
  if (scope.is_platform) return { ok: true };
  const cap = CAPABILITY_GRANTS['export'];
  if (cap.indexOf(scope.scope_role) < 0) {
    return { ok: false, code: 'SCOPE_FORBIDDEN', msg: '当前角色无数据导出能力' };
  }
  const pol = normalizeDataPolicy(policy);
  if (!pol.export_allowed) {
    return { ok: false, code: 'EXPORT_FORBIDDEN', msg: '数据导出未开放(需平台审批链, 方案 D-6)' };
  }
  return { ok: true };
}

module.exports = {
  resolveScope, assertScope, scopeFilter, applyDataPolicy,
  canScopeAccess, validateScopeAccount, canExport, normalizeDataPolicy,
  DEFAULT_DATA_POLICY, PLATFORM_ROLES, REGION_ROLES, ALL_SCOPE_ROLES, LEGACY_ROLE_MAP,
  REDLINE_CATEGORIES, CAPABILITY_GRANTS, SCOPE_ACTION_GRANTS
};
