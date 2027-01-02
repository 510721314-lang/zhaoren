// admin-action · 区域联营 TP-7 看板/导出/工单(区域看板聚合/数据策略与异步导出任务/工单区域路由与 SLA)
// 依据: docs/specs/region-joint-operation-p0-detailed-design-v1.0.md §2.1(export_task/region_data_policy)/§5.2(数据策略与导出/看板/工单 action);
//       docs/specs/region-joint-operation-enhancement-spec.md §5.1/§11(区域看板)/§12.2(导出与工单路由/SLA);
//       docs/specs/region-joint-operation-final-execution-plan-v1.0.md TP-7 行;
//       docs/specs/region-joint-operation-g0-default-params-draft-v1.0.md §五(导出开关默认关/审批链 P_OPS→P_FINANCE/保留期 7 天占位)、§SLA(首响2h/受理24h/升级48h/结单72h 占位可配).
// 口径:
//   - 导出默认关(export_allowed=false, G0-3 签署前不开放区域导出): 区域角色先由平台 data_policy_set 按角色开启 + 合作方完成 DPA 签署(canViewUserData)方可创建;
//     所有导出必须走审批链(默认 P_OPS→P_FINANCE, 超管可任级, 防自批/防同人多级连批), 未批不可下载(EXPORT_NOT_APPROVED);
//     create 同步返回 task_id → export_task_poll 轮询(running 完成签发短期 download_token+签名 file_ref+水印+保留期) → export_task_download 校验令牌/过期;
//     频控(每小时/每日/并发上限) EXPORT_PENDING_LIMIT; 红线字段一律拒绝(EXPORT_FORBIDDEN_FIELD); 任务可取消; 过期自动置 expired.
//   - 数据策略(region_data_policy) 版本化: version 单调 + 旧版 archived + 回滚=追加新版本(rolled_back_from), 变更须原因+审计.
//   - 看板聚合仅指标(无 PII), 比率 bp 整数; 区域角色按 scope 强制 region_ids/org_id 过滤; 同步窗口 ≤366 天, 更大走异步导出.
//   - 工单扩展既有 complaint 集合(区域路由字段+ SLA+历史), 不破坏原有投诉字段; 路由 R_CS→R_ADMIN→P_OPS 单向升级, 默认 SLA 可配置(版本化+审计); 输出 openid 脱敏.
// 共享符号通过 ctx 注入, 禁止反向 require('./index'); 纯规则在规范源 _shared/region_ops_rules.js(本地副本 region_ops_rules.js).
const crypto = require('crypto');
const R = require('./region_ops_rules');
const scopeRules = require('./admin_scope');
const ROrg = require('./partner_org_rules');

const DAY_MS = R.DAY_MS;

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
    ctx.log.d('ops getDoc miss:', name, e && e.message);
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
      ctx.log.d('ops fetchAll fail:', name, e && e.message);
      break;
    }
    const rows = (r && r.data) || [];
    for (const x of rows) out.push(x);
    if (rows.length < LIM) break;
  }
  return out.slice(0, max);
}
async function ensureExportColl(ctx) {
  try {
    await ctx.db.createCollection('export_task');
  } catch (e) {
    ctx.log.d('export_task collection exists:', e && e.message);
  }
}
function actorOf(ctx) { return ctx.operatorAccount || ctx.operatorRole || ctx.openid || ''; }

// ───────── 工单 SLA 配置(admin_config.ticket_sla, 版本化) ─────────
async function loadSlaDoc(ctx) {
  let r = null;
  try {
    r = await ctx.col('admin_config').doc('ticket_sla').get();
  } catch (e) {
    ctx.log.d('ticket_sla read miss:', e && e.message);
    return null;
  }
  const d = r && r.data;
  return d && !d.is_deleted ? d : null;
}
function slaCfgOf(doc) {
  if (!doc) return { config: R.defaultSlaConfig(), version: 0 };
  const v = R.validateSlaConfig(doc.config || {}, null);
  return { config: v.ok ? v.fields : R.defaultSlaConfig(), version: Number(doc.version) || 1 };
}

// ───────── 看板数据装载与聚合(看板/看板导出复用) ─────────
async function loadDashboardData(ctx, filters, adminScope) {
  const { _ } = ctx;
  const isPlat = adminScope.is_platform;
  const qD = { is_deleted: _.neq(true) };
  const qO = { is_deleted: _.neq(true) };
  const qC = { is_deleted: _.neq(true) };
  const qB = { is_deleted: _.neq(true) };
  const qL = { is_deleted: _.neq(true) };
  if (isPlat) {
    if (filters.region_id) { qD.region_id = filters.region_id; qO.region_id = filters.region_id; qC.region_id = filters.region_id; qB.region_id = filters.region_id; qL.region_id = filters.region_id; }
    if (filters.org_id) { qO.org_id = filters.org_id; qB.org_id = filters.org_id; qL.org_id = filters.org_id; }
  } else {
    const regionIn = _.in(adminScope.region_ids.slice());
    qD.region_id = regionIn;
    qC.region_id = regionIn;
    qO.region_id = regionIn; qO.org_id = adminScope.org_id;
    qB.region_id = regionIn; qB.org_id = adminScope.org_id;
    qL.region_id = regionIn; qL.org_id = adminScope.org_id;
  }
  const [demands, orders, complaints, bindings, ledger] = await Promise.all([
    fetchAll(ctx, 'demand', qD, 2000),
    fetchAll(ctx, 'order_main', qO, 2000),
    fetchAll(ctx, 'complaint', qC, 2000),
    fetchAll(ctx, 'region_org_binding', qB, 500),
    fetchAll(ctx, 'settlement_ledger', qL, 2000)
  ]);
  const effOrg = isPlat ? filters.org_id : adminScope.org_id;
  const city = filters.city_code || '';
  const inWin = (t) => {
    if (t === undefined || t === null) return true;
    const n = Number(t) || 0;
    return n >= filters.start_at && n <= filters.end_at;
  };
  let ds = demands.filter((d) => d && d.is_deleted !== true);
  let os = orders.filter((o) => o && o.is_deleted !== true);
  let cs = complaints.filter((c) => c && c.is_deleted !== true);
  let bs = bindings.filter((b) => b && b.is_deleted !== true);
  let ls = ledger.filter((l) => l && l.is_deleted !== true);
  if (effOrg) {
    ds = ds.filter((d) => !d.org_id || d.org_id === effOrg);
    cs = cs.filter((c) => !c.assigned_org_id || c.assigned_org_id === effOrg);
  }
  if (city) {
    ds = ds.filter((d) => (d.city || d.city_code || '') === city);
    os = os.filter((o) => (o.city || o.city_code || '') === city);
    cs = cs.filter((c) => (c.city || c.city_code || '') === city);
    ls = ls.filter((l) => (l.city_code || '') === city);
  }
  ds = ds.filter((d) => inWin(d.created_at != null ? d.created_at : d.published_at));
  os = os.filter((o) => inWin(o.created_at));
  cs = cs.filter((c) => inWin(c.created_at));
  ls = ls.filter((l) => inWin(l.occurred_at != null ? l.occurred_at : l.created_at));
  return { demands: ds, orders: os, complaints: cs, bindings: bs, ledger: ls };
}

// ───────── 看板 ─────────
async function region_dashboard(ctx) {
  const { event, ok, fail, now, adminScope } = ctx;
  if (!adminScope) return fail('scope_fail_closed', '账号无有效权限作用域, 已拒绝(fail-closed)');
  const vf = R.validateDashboardFilters(event, now);
  if (!vf.ok) return fail(vf.code, vf.msg);
  const f = vf.filters;
  const scopeErr = ctx.assertRegionScope(f.region_id, f.org_id);
  if (scopeErr) return scopeErr;
  const data = await loadDashboardData(ctx, f, adminScope);
  const metrics = R.computeDashboardMetrics(Object.assign({ now }, data));
  return ok({
    scope: adminScope.is_platform ? 'platform' : 'region',
    region_id: adminScope.is_platform ? f.region_id : '',
    org_id: adminScope.is_platform ? f.org_id : adminScope.org_id,
    filters: f, metrics, generated_at: now
  });
}

// ───────── P0-L9 区域定时器只读健康巡检（RegionOpsCenter 顶部健康卡; 无 PII, 仅平台/区域看板角色可读） ─────────
async function region_timer_status(ctx) {
  const { ok, fail, adminScope, now } = ctx;
  if (!adminScope) return fail('scope_fail_closed', '账号无有效权限作用域, 已拒绝(fail-closed)');
  const cfgDoc = await getDoc(ctx, 'admin_config', 'region_timer');
  const stDoc = await getDoc(ctx, 'admin_config', 'region_timer_state');
  const cfg = (cfgDoc && cfgDoc.config) || {};
  const enabledRegions = Object.keys(cfg.regions || {}).filter((k) => cfg.regions[k] && cfg.regions[k].enabled === true);
  // 作用域隔离：平台角色见全部启用区域，区域角色仅见自身 scope 内启用区域（避免跨区灰度清单暴露，fail-closed 空集）
  const isPlatform = adminScope.is_platform === true;
  const scopeRegions = Array.isArray(adminScope.region_ids) ? adminScope.region_ids : [];
  const visibleRegions = isPlatform ? enabledRegions : enabledRegions.filter((id) => scopeRegions.indexOf(id) >= 0);
  const st = stDoc ? {
    heartbeat_at: stDoc.heartbeat_at || 0,
    last_run_at: stDoc.last_run_at || 0,
    last_status: stDoc.last_status || '',
    last_summary: stDoc.last_summary || null,
    retry_queue_len: Array.isArray(stDoc.retry_queue) ? stDoc.retry_queue.length : 0
  } : null;
  // 服务端健康判定：避免浏览器时钟偏差影响；口径与 scripts/check-region-timer.js 对齐（心跳 ≤30min、无 last_run_at 漂移、ok、0 错误、无重试队列/死信/丢弃）
  const beat = Number(st && st.heartbeat_at) || 0;
  const lastRun = Number(st && st.last_run_at) || 0;
  const hbAgeMs = beat > 0 ? Math.max(0, now - beat) : null;
  const retries = (st && st.last_summary && st.last_summary.retries) || {};
  const checks = {
    heartbeat_fresh: hbAgeMs != null && hbAgeMs <= 30 * 60000,
    no_run_drift: !!st && beat > 0 && lastRun === beat,
    last_status_ok: !!st && st.last_status === 'ok',
    no_errors: !!st && Number((st.last_summary && st.last_summary.errors) || 0) === 0,
    no_retry_queue: !!st && st.retry_queue_len === 0,
    retries_no_dead: Number(retries.dead || 0) === 0,
    retries_no_dropped: Number(retries.dropped || 0) === 0
  };
  // 与 CLI WARN 口径一致：requeued>0 不判失败但需复核提示
  const warnings = [];
  if (Number(retries.requeued || 0) > 0) warnings.push('retries_requeued:' + Number(retries.requeued));
  const health = { ok: Object.keys(checks).every((k) => checks[k] === true), heartbeat_age_ms: hbAgeMs, checks, warnings };
  return ok({
    config: {
      version: Number(cfgDoc && cfgDoc.version) || 0,
      enabled: cfg.enabled === true,
      dry_run: cfg.dry_run === true,
      gray_regions: visibleRegions,
      scope_limited: !isPlatform,
      tasks: cfg.tasks || {}
    },
    state: st,
    health,
    generated_at: now
  });
}

// ───────── 导出任务公共创建(export_task_create / dashboard_export_async 复用) ─────────
function projectTask(task, summary) {
  const t = task || {};
  const out = {
    task_id: t.task_id || t._id, type: t.type, requester: t.requester, requester_role: t.requester_role || '',
    region_id: t.region_id || '', org_id: t.org_id || '',
    status: t.status, approve_status: t.approve_status,
    approval_chain: Array.isArray(t.approval_chain) ? t.approval_chain : [],
    approvals: Array.isArray(t.approvals) ? t.approvals : [],
    approver: t.approver || '', approved_by: t.approved_by || '', approved_at: t.approved_at || null,
    rejected_by: t.rejected_by || '', rejected_at: t.rejected_at || null,
    fail_code: t.fail_code || '', fail_reason: t.fail_reason || '',
    row_count: Number(t.row_count) || 0, watermark: t.watermark || R.EXPORT_WATERMARK,
    expires_at: t.expires_at == null ? null : t.expires_at,
    file_ref: (t.approve_status === 'approved' && t.status === 'success') ? (t.file_ref || '') : '',
    storage: t.storage || 'sim',
    simulate_flag: true, created_at: t.created_at || null, updated_at: t.updated_at || null
  };
  if (!summary) {
    out.fields = Array.isArray(t.fields) ? t.fields : [];
    out.result_preview = t.result_preview || null;
    out.result_columns = Array.isArray(t.result_columns) ? t.result_columns : (Array.isArray(t.fields) ? t.fields : []);
    if (t.status === 'success') out.download_token = t.download_token || '';
    out.policy_source = t.policy_source || 'default';
    out.policy_version = Number(t.policy_version) || 0;
  }
  return out;
}
async function createExportTaskCore(ctx, type, filters, fields, event) {
  const { col, _, now, ok, fail, adminScope, operatorAccount, openid, logEvent } = ctx;
  if (!adminScope) return fail('scope_fail_closed', '账号无有效权限作用域, 已拒绝(fail-closed)');
  const regionIdIn = str(event.region_id || (filters && filters.region_id));
  const orgIdIn = str(event.org_id || (filters && filters.org_id));
  const scopeErr = ctx.assertRegionScope(regionIdIn, orgIdIn, 'export');
  if (scopeErr) return scopeErr;
  const vf = R.validateExportFields(type, fields);
  if (!vf.ok) return fail(vf.code, vf.msg);
  const policyRows = await fetchAll(ctx, 'region_data_policy', { is_deleted: _.neq(true) }, 500);
  const picked = R.pickPolicy(policyRows, adminScope.is_platform ? orgIdIn : adminScope.org_id, adminScope.scope_role);
  const canEx = scopeRules.canExport(adminScope, picked.policy);
  if (!canEx.ok) return fail(canEx.code, canEx.msg);
  // G0-3: 未签 DPA(或已终止/驳回)合作方不开放区域导出(canViewUserData 同源 TP-6)
  const effOrgId = adminScope.is_platform ? orgIdIn : adminScope.org_id;
  if (!adminScope.is_platform && effOrgId) {
    const orgRows = await fetchAll(ctx, 'partner_org', { org_id: effOrgId, is_deleted: _.neq(true) }, 5);
    const org = orgRows.find((x) => x && x.org_id === effOrgId && x.is_deleted !== true) || null;
    if (!org) return fail('ORG_NOT_FOUND', '合作方不存在: ' + effOrgId);
    if (!ROrg.canViewUserData(org)) return fail('EXPORT_DPA_REQUIRED', '合作方未完成 DPA 签署或已终止, 不开放区域导出(G0-3)');
  }
  const requester = operatorAccount || openid || '';
  if (!requester) return fail('EXPORT_REQUESTER_MISSING', '申请人身份缺失');
  const mine = await fetchAll(ctx, 'export_task', { requester }, 500);
  const quota = R.checkExportQuota({ tasks: mine, requester, now, limits: event.limits });
  if (!quota.ok) return fail(quota.code, quota.msg);
  const chain = R.approvalChainOf(picked.policy);
  const taskId = 'EXP_' + crypto.randomBytes(8).toString('hex');
  const retentionDays = Number(picked.policy.retention_days) || R.DEFAULT_RETENTION_DAYS;
  // 作用域固化: 区域角色任务强制落本合作方/本区(单区时补 region; 多区不指定时执行期按 scope.region_ids 过滤)
  const effRegion = adminScope.is_platform ? regionIdIn : (regionIdIn || (adminScope.region_ids.length === 1 ? adminScope.region_ids[0] : ''));
  const effOrg = adminScope.is_platform ? orgIdIn : adminScope.org_id;
  const doc = {
    _id: taskId, task_id: taskId, type,
    requester, requester_openid: openid || '', requester_role: adminScope.scope_role,
    region_id: effRegion || '', org_id: effOrg || '',
    filters: (filters && typeof filters === 'object') ? filters : {},
    fields: vf.fields,
    status: 'pending', approve_status: 'pending',
    approval_chain: chain, approvals: [], approver: '', approved_by: '', approved_at: null,
    rejected_by: '', rejected_at: null, fail_code: '', fail_reason: '',
    retention_days: retentionDays, expires_at: null, file_ref: '', download_token: '',
    row_count: 0, result_preview: null, result_columns: vf.fields,
    watermark: R.EXPORT_WATERMARK, simulate_flag: true,
    policy_source: picked.source, policy_version: picked.version, policy_doc_id: picked.policy_doc_id,
    created_at: now, updated_at: now, is_deleted: false
  };
  await ensureExportColl(ctx);
  try {
    await col('export_task').add({ data: doc });
  } catch (e) {
    return fail('EXPORT_TASK_WRITE_FAILED', '导出任务写入失败: ' + ((e && e.message) || e));
  }
  await logEvent('P2', 'region_export_task_create', openid, {
    task_id: taskId, type, region_id: doc.region_id, org_id: doc.org_id,
    fields: vf.fields, approval_chain: chain, policy_version: picked.version,
    change_before: null, change_after: { status: 'pending', approve_status: 'pending' },
    reason: str(event.reason || '导出任务申请'), by: requester
  });
  return ok({
    task_id: taskId, status: 'pending', approve_status: 'pending',
    approval_chain: chain, approvals: [], fields: vf.fields,
    watermark: doc.watermark, simulate_flag: true, expires_at: null
  });
}

async function export_task_create(ctx) {
  const { event } = ctx;
  const type = str(event.type);
  const filters = (event.filters && typeof event.filters === 'object') ? event.filters : {};
  return createExportTaskCore(ctx, type, filters, event.fields, event);
}
async function dashboard_export_async(ctx) {
  const { event, now, fail } = ctx;
  const vf = R.validateDashboardFilters(event, now);
  if (!vf.ok) return fail(vf.code, vf.msg);
  return createExportTaskCore(ctx, 'dashboard', vf.filters, event.fields, event);
}

// ───────── 数据策略(region_data_policy, 版本化+审计+回滚) ─────────
function policyFieldsOf(cfg) {
  return {
    order_detail_level: cfg.order_detail_level, user_info_level: cfg.user_info_level,
    complaint_visibility: cfg.complaint_visibility, export_allowed: cfg.export_allowed === true,
    export_fields: cfg.export_fields || [], export_approval_chain: cfg.export_approval_chain || R.DEFAULT_APPROVAL_CHAIN.slice(),
    retention_days: cfg.retention_days == null ? R.DEFAULT_RETENTION_DAYS : cfg.retention_days
  };
}
function policyIdOf(orgId, roleScope) {
  return 'dp_' + (orgId || 'GLOBAL') + '_' + (roleScope || 'DEFAULT');
}
async function data_policy_get(ctx) {
  const { event, _, ok, fail, adminScope } = ctx;
  if (!adminScope) return fail('scope_fail_closed', '账号无有效权限作用域, 已拒绝(fail-closed)');
  let orgId = str(event.org_id);
  const roleScope = str(event.role_scope);
  if (!adminScope.is_platform) {
    if (orgId && orgId !== adminScope.org_id) return fail('SCOPE_FORBIDDEN', '无权限读取其他合作方数据策略');
    orgId = adminScope.org_id;
  } else if (orgId) {
    const scopeErr = ctx.assertRegionScope('', orgId);
    if (scopeErr) return scopeErr;
  }
  if (roleScope && scopeRules.ALL_SCOPE_ROLES.indexOf(roleScope) < 0) {
    return fail('DATA_POLICY_BAD_FIELD', 'role_scope 非法');
  }
  const rows = await fetchAll(ctx, 'region_data_policy', { is_deleted: _.neq(true) }, 500);
  if (roleScope) {
    const picked = R.pickPolicy(rows, orgId, roleScope);
    return ok({
      org_id: orgId || '', role_scope: roleScope, policy: picked.policy,
      source: picked.source, version: picked.version, policy_doc_id: picked.policy_doc_id,
      defaults: R.defaultDataPolicy()
    });
  }
  const list = rows.filter((d) => d && d.status !== 'archived' && d.is_deleted !== true && (!orgId || str(d.org_id) === orgId || str(d.org_id) === ''))
    .map((d) => {
      const v = R.validatePolicyConfig(d);
      return {
        policy_doc_id: d._id || '', org_id: d.org_id || '', role_scope: d.role_scope || '',
        version: Number(d.version) || 1, policy: v.ok ? v.fields : R.defaultDataPolicy()
      };
    });
  return ok({ org_id: orgId || '', list, defaults: R.defaultDataPolicy() });
}
async function data_policy_set(ctx) {
  const { event, col, _, now, ok, fail, adminScope, openid, logEvent } = ctx;
  if (!adminScope) return fail('scope_fail_closed', '账号无有效权限作用域, 已拒绝(fail-closed)');
  if (!adminScope.is_platform) return fail('SCOPE_FORBIDDEN', '数据策略仅平台角色可配置');
  const orgId = str(event.org_id);
  const roleScope = str(event.role_scope);
  if (roleScope && scopeRules.ALL_SCOPE_ROLES.indexOf(roleScope) < 0) return fail('DATA_POLICY_BAD_FIELD', 'role_scope 非法');
  const reason = str(event.reason);
  if (reason.length < 2 || reason.length > 200) return fail('DATA_POLICY_REASON_REQUIRED', '策略变更须填写原因(2~200 字)');
  const rows = await fetchAll(ctx, 'region_data_policy', { is_deleted: _.neq(true) }, 500);
  const policyId = policyIdOf(orgId, roleScope);
  const hist = rows.filter((d) => d && d.policy_id === policyId).sort((a, b) => (Number(b.version) || 0) - (Number(a.version) || 0));
  const cur = hist[0] || null;
  const merged = R.mergePolicy(cur ? policyFieldsOf(cur) : {}, event.policy || event.config || {});
  const v = R.validatePolicyConfig(merged);
  if (!v.ok) return fail(v.code, v.msg);
  const prevVer = cur ? (Number(cur.version) || 0) : 0;
  const version = prevVer + 1;
  const actor = actorOf(ctx);
  if (cur) {
    await col('region_data_policy').where({ policy_id: policyId, status: 'active' }).update({
      data: { status: 'archived', archived_at: now, updated_at: now }
    });
  }
  const doc = Object.assign({
    _id: policyId + '_v' + version, policy_id: policyId, policy_doc_id: policyId + '_v' + version,
    org_id: orgId, role_scope: roleScope, version, status: 'active',
    reason, changed_by: actor, created_at: now, updated_at: now, is_deleted: false
  }, v.fields);
  try {
    await col('region_data_policy').add({ data: doc });
  } catch (e) {
    if (isDupKeyErr(e)) return fail('DATA_POLICY_VERSION_CONFLICT', '数据策略版本冲突(并发更新), 请刷新重试');
    return fail('DATA_POLICY_WRITE_FAILED', '数据策略写入失败: ' + ((e && e.message) || e));
  }
  await logEvent('P2', 'region_data_policy_set', openid, {
    policy_id: policyId, org_id: orgId, role_scope: roleScope,
    change_before: cur ? { version: prevVer, policy: policyFieldsOf(cur) } : null,
    change_after: { version, policy: v.fields }, reason, by: actor
  });
  return ok({ policy_id: policyId, org_id: orgId, role_scope: roleScope, version, policy: v.fields });
}
async function data_policy_rollback(ctx) {
  const { event, col, _, now, ok, fail, adminScope, openid, logEvent } = ctx;
  if (!adminScope) return fail('scope_fail_closed', '账号无有效权限作用域, 已拒绝(fail-closed)');
  if (!adminScope.is_platform) return fail('SCOPE_FORBIDDEN', '数据策略仅平台角色可回滚');
  const orgId = str(event.org_id);
  const roleScope = str(event.role_scope);
  if (roleScope && scopeRules.ALL_SCOPE_ROLES.indexOf(roleScope) < 0) return fail('DATA_POLICY_BAD_FIELD', 'role_scope 非法');
  const reason = str(event.reason);
  if (reason.length < 2 || reason.length > 200) return fail('DATA_POLICY_REASON_REQUIRED', '回滚须填写原因(2~200 字)');
  const toVer = toInt(event.to_version);
  if (!Number.isInteger(toVer) || toVer <= 0) return fail('DATA_POLICY_VERSION_NOT_FOUND', 'to_version 非法');
  const rows = await fetchAll(ctx, 'region_data_policy', { is_deleted: _.neq(true) }, 500);
  const policyId = policyIdOf(orgId, roleScope);
  const hist = rows.filter((d) => d && d.policy_id === policyId).sort((a, b) => (Number(b.version) || 0) - (Number(a.version) || 0));
  const cur = hist[0] || null;
  const snap = hist.find((d) => Number(d.version) === toVer) || null;
  if (!snap) return fail('DATA_POLICY_VERSION_NOT_FOUND', '目标历史版本不存在');
  const v = R.validatePolicyConfig(policyFieldsOf(snap));
  if (!v.ok) return fail(v.code, v.msg);
  const prevVer = cur ? (Number(cur.version) || 0) : 0;
  const version = prevVer + 1;
  const actor = actorOf(ctx);
  if (cur) {
    await col('region_data_policy').where({ policy_id: policyId, status: 'active' }).update({
      data: { status: 'archived', archived_at: now, updated_at: now }
    });
  }
  const doc = Object.assign({
    _id: policyId + '_v' + version, policy_id: policyId, policy_doc_id: policyId + '_v' + version,
    org_id: orgId, role_scope: roleScope, version, status: 'active', rolled_back_from: toVer,
    reason, changed_by: actor, created_at: now, updated_at: now, is_deleted: false
  }, v.fields);
  try {
    await col('region_data_policy').add({ data: doc });
  } catch (e) {
    if (isDupKeyErr(e)) return fail('DATA_POLICY_VERSION_CONFLICT', '数据策略版本冲突(并发更新), 请刷新重试');
    return fail('DATA_POLICY_WRITE_FAILED', '数据策略写入失败: ' + ((e && e.message) || e));
  }
  await logEvent('P2', 'region_data_policy_rollback', openid, {
    policy_id: policyId, org_id: orgId, role_scope: roleScope,
    change_before: cur ? { version: prevVer } : null,
    change_after: { version, rolled_back_from: toVer, policy: v.fields }, reason, by: actor
  });
  return ok({ policy_id: policyId, org_id: orgId, role_scope: roleScope, version, rolled_back_from: toVer, policy: v.fields });
}

// ───────── 导出任务列表/轮询/审批/下载/取消 ─────────
async function export_task_list(ctx) {
  const { event, _, ok, fail, adminScope, operatorAccount } = ctx;
  if (!adminScope) return fail('scope_fail_closed', '账号无有效权限作用域, 已拒绝(fail-closed)');
  let rows = await fetchAll(ctx, 'export_task', { is_deleted: _.neq(true) }, 500);
  if (!adminScope.is_platform) {
    const acc = operatorAccount || '';
    rows = rows.filter((t) => t && (
      (t.org_id && t.org_id === adminScope.org_id)
      || (t.region_id && adminScope.region_ids.indexOf(t.region_id) >= 0)
      || (acc && t.requester === acc)
    ));
  }
  const taskId = str(event.task_id);
  if (taskId) rows = rows.filter((t) => t && t.task_id === taskId);
  const type = str(event.type);
  if (type) rows = rows.filter((t) => t && t.type === type);
  const status = str(event.status);
  if (status) {
    if (R.EXPORT_TASK_STATUSES.indexOf(status) < 0) return fail('EXPORT_BAD_FIELD', 'status 非法');
    rows = rows.filter((t) => t && t.status === status);
  }
  const ast = str(event.approve_status);
  if (ast) {
    if (R.EXPORT_APPROVE_STATUSES.indexOf(ast) < 0) return fail('EXPORT_BAD_FIELD', 'approve_status 非法');
    rows = rows.filter((t) => t && t.approve_status === ast);
  }
  rows.sort((a, b) => (Number(b.created_at) || 0) - (Number(a.created_at) || 0));
  const limit = Math.min(Math.max(toInt(event.limit) || 50, 1), 100);
  const total = rows.length;
  const list = rows.slice(0, limit).map((t) => projectTask(t, true));
  return ok({ list, total, limit });
}

// 导出数据装载(按任务类型: ledger/statement/qualification/dashboard)
async function runExportRows(ctx, task, adminScope) {
  const { _ } = ctx;
  const type = task.type;
  const filters = (task.filters && typeof task.filters === 'object') ? task.filters : {};
  const fields = Array.isArray(task.fields) ? task.fields : [];
  if (type === 'dashboard') {
    const startAt = toInt(filters.start_at);
    const endAt = toInt(filters.end_at);
    const f = {
      region_id: task.region_id || str(filters.region_id),
      org_id: task.org_id || str(filters.org_id),
      city_code: str(filters.city_code),
      start_at: Number.isInteger(startAt) ? startAt : 0,
      end_at: Number.isInteger(endAt) ? endAt : (Number(task.created_at) || 0) + DAY_MS
    };
    const data = await loadDashboardData(ctx, f, adminScope);
    const metrics = R.computeDashboardMetrics(Object.assign({ now: Date.now() }, data));
    return R.projectExportRows(R.dashboardMetricRows(metrics, f), fields);
  }
  const q = { is_deleted: _.neq(true) };
  if (task.region_id) q.region_id = task.region_id;
  if (task.org_id) q.org_id = task.org_id;
  if (!adminScope.is_platform) {
    // 区域视角执行时强制回归本域(防跨区/跨合作方), 平台视角按任务固化范围执行
    q.org_id = adminScope.org_id;
    q.region_id = task.region_id || _.in(adminScope.region_ids.slice());
  }
  let rows;
  if (type === 'ledger') {
    rows = await fetchAll(ctx, 'settlement_ledger', q, 5000);
  } else if (type === 'statement') {
    rows = await fetchAll(ctx, 'settlement_statement', q, 5000);
  } else if (type === 'qualification') {
    rows = (await fetchAll(ctx, 'partner_qualification', q, 5000)).map((x) => ROrg.projectQualificationForView(x) || {});
  } else {
    return [];
  }
  const startAt = toInt(filters.start_at);
  const endAt = toInt(filters.end_at);
  if (Number.isInteger(startAt) && Number.isInteger(endAt)) {
    rows = rows.filter((r) => {
      const t = r.occurred_at != null ? r.occurred_at : (r.created_at != null ? r.created_at : r.updated_at);
      if (t === undefined || t === null) return true;
      const n = Number(t) || 0;
      return n >= startAt && n <= endAt;
    });
  }
  return R.projectExportRows(rows, fields);
}

async function export_task_poll(ctx) {
  const { event, col, _, ok, fail, now, adminScope, openid, logEvent } = ctx;
  if (!adminScope) return fail('scope_fail_closed', '账号无有效权限作用域, 已拒绝(fail-closed)');
  const taskId = str(event.task_id);
  if (!validId(taskId)) return fail('EXPORT_TASK_NOT_FOUND', '导出任务不存在');
  let task = await getDoc(ctx, 'export_task', taskId);
  if (!task) return fail('EXPORT_TASK_NOT_FOUND', '导出任务不存在');
  const scopeErr = ctx.assertRegionScope(task.region_id || '', task.org_id || '');
  if (scopeErr) return scopeErr;
  if (R.isTaskExpired(task, now)) {
    await col('export_task').where({ _id: task._id, status: 'success' }).update({ data: { status: 'expired', expired_at: now, updated_at: now } });
    return fail('EXPORT_TASK_EXPIRED', '导出链接已过期, 请重新发起申请');
  }
  if (task.status === 'running' && task.approve_status === 'approved') {
    const rows = await runExportRows(ctx, task, adminScope);
    const token = crypto.randomBytes(16).toString('hex');
    const expiresAt = now + (Number(task.retention_days) || R.DEFAULT_RETENTION_DAYS) * DAY_MS;
    const watermark = task.watermark || R.EXPORT_WATERMARK;
    // P0-L7 真实导出存储: 云存储可用时上传 CSV(含水印/模拟标记) 并持久化 fileID 为 file_ref;
    //   上传失败/无云存储环境降级为演练模拟引用(任务仍成功, 下载返回 storage='sim'), 不阻断演练。
    let fileRef = R.makeFileRef(taskId, expiresAt, token);
    let storage = 'sim';
    if (ctx.cloud && typeof ctx.cloud.uploadFile === 'function') {
      try {
        const csv = R.buildExportCsv({ rows, fields: task.fields || [], watermark, taskId, simulateFlag: true });
        const cloudPath = R.exportObjectPath(taskId, now);
        const uploaded = await ctx.cloud.uploadFile({ cloudPath, fileContent: Buffer.from(csv, 'utf8') });
        const fid = uploaded && (uploaded.fileID || uploaded.fileId);
        if (fid) { fileRef = String(fid); storage = 'cloud'; }
      } catch (e) {
        if (ctx.log && typeof ctx.log.w === 'function') ctx.log.w('export upload fallback sim:', e && e.message);
        fileRef = R.makeFileRef(taskId, expiresAt, token);
        storage = 'sim';
      }
    }
    const preview = rows.slice(0, 50);
    const up = await col('export_task').where({ _id: task._id, status: 'running', approve_status: 'approved' }).update({
      data: {
        status: 'success', file_ref: fileRef, storage, download_token: token, expires_at: expiresAt,
        row_count: rows.length, result_preview: preview, completed_at: now, updated_at: now
      }
    });
    if (up && up.stats && up.stats.updated === 1) {
      task = Object.assign({}, task, {
        status: 'success', file_ref: fileRef, storage, download_token: token, expires_at: expiresAt,
        row_count: rows.length, result_preview: preview, completed_at: now, updated_at: now
      });
      await logEvent('P2', 'region_export_task_completed', openid, {
        task_id: taskId, type: task.type, row_count: rows.length, expires_at: expiresAt,
        watermark, storage,
        change_before: { status: 'running' }, change_after: { status: 'success' },
        by: actorOf(ctx)
      });
    } else {
      task = (await getDoc(ctx, 'export_task', taskId)) || task;
    }
  } else if (task.status === 'success' && task.expires_at != null && Number(task.expires_at) < now) {
    await col('export_task').where({ _id: task._id, status: 'success' }).update({ data: { status: 'expired', expired_at: now, updated_at: now } });
    return fail('EXPORT_TASK_EXPIRED', '导出链接已过期, 请重新发起申请');
  }
  return ok({
    task: projectTask(task, false),
    watermark: task.watermark || R.EXPORT_WATERMARK,
    simulate_flag: true
  });
}

async function export_approve(ctx) {
  const { event, col, ok, fail, now, adminScope, openid, logEvent } = ctx;
  if (!adminScope) return fail('scope_fail_closed', '账号无有效权限作用域, 已拒绝(fail-closed)');
  if (!adminScope.is_platform) return fail('SCOPE_FORBIDDEN', '导出审批仅平台角色可执行');
  const taskId = str(event.task_id);
  if (!validId(taskId)) return fail('EXPORT_TASK_NOT_FOUND', '导出任务不存在');
  const task = await getDoc(ctx, 'export_task', taskId);
  if (!task) return fail('EXPORT_TASK_NOT_FOUND', '导出任务不存在');
  const actor = actorOf(ctx);
  const v = R.validateExportApproval({
    task, decision: event.decision, reason: event.reason, note: event.note,
    scope_role: adminScope.scope_role, operator: actor, now
  });
  if (!v.ok) return fail(v.code, v.msg);
  const up = await col('export_task').where({ _id: task._id, approve_status: 'pending', status: 'pending' }).update({ data: v.patch });
  if (!up || !up.stats || up.stats.updated !== 1) return fail('EXPORT_TASK_CONFLICT', '导出任务状态已变更(并发冲突), 请刷新重试');
  const afterApprovals = v.patch.approvals || task.approvals || [];
  await logEvent('P2', 'region_export_approve', openid, {
    task_id: taskId, decision: v.decision, stage: v.stage || null, total_stage: v.total_stage || null,
    change_before: { approve_status: 'pending', status: 'pending' },
    change_after: {
      approve_status: v.patch.approve_status || 'pending',
      status: v.patch.status || 'pending',
      approvals_count: afterApprovals.length
    },
    reason: str(event.reason || ''), by: actor, role: adminScope.scope_role
  });
  return ok({
    task_id: taskId, decision: v.decision,
    status: v.patch.status || task.status,
    approve_status: v.patch.approve_status || task.approve_status,
    approvals: afterApprovals,
    approval_chain: task.approval_chain || R.DEFAULT_APPROVAL_CHAIN.slice(),
    done: v.done === true
  });
}

async function export_task_download(ctx) {
  const { event, col, ok, fail, now, adminScope, openid, logEvent } = ctx;
  if (!adminScope) return fail('scope_fail_closed', '账号无有效权限作用域, 已拒绝(fail-closed)');
  const taskId = str(event.task_id);
  if (!validId(taskId)) return fail('EXPORT_TASK_NOT_FOUND', '导出任务不存在');
  const task = await getDoc(ctx, 'export_task', taskId);
  if (!task) return fail('EXPORT_TASK_NOT_FOUND', '导出任务不存在');
  const scopeErr = ctx.assertRegionScope(task.region_id || '', task.org_id || '');
  if (scopeErr) return scopeErr;
  const token = str(event.download_token || event.token);
  const v = R.verifyDownload({ task, token, now });
  if (!v.ok) {
    if (v.code === 'EXPORT_TASK_EXPIRED' && task.status === 'success') {
      await col('export_task').where({ _id: task._id, status: 'success' }).update({ data: { status: 'expired', expired_at: now, updated_at: now } });
    }
    return fail(v.code, v.msg);
  }
  // 云存储文件: 下载时换取短期签名 URL(不落库); 失败降级返回 file_ref 本身; 模拟引用原样返回
  let fileUrl = task.file_ref;
  if (task.storage === 'cloud' && typeof task.file_ref === 'string' && task.file_ref.indexOf('cloud://') === 0 && ctx.cloud && typeof ctx.cloud.getTempFileURL === 'function') {
    try {
      const ur = await ctx.cloud.getTempFileURL({ fileList: [task.file_ref] });
      const f0 = ur && ur.fileList && ur.fileList[0];
      if (f0 && f0.tempFileURL) fileUrl = f0.tempFileURL;
    } catch (e) {
      if (ctx.log && typeof ctx.log.w === 'function') ctx.log.w('export getTempFileURL fail:', e && e.message);
    }
  }
  await logEvent('P2', 'region_export_download', openid, {
    task_id: taskId, type: task.type, row_count: Number(task.row_count) || 0,
    expires_at: task.expires_at, watermark: task.watermark || R.EXPORT_WATERMARK,
    storage: task.storage || 'sim', reason: '导出下载', by: actorOf(ctx)
  });
  return ok({
    task_id: taskId, file_url: fileUrl, storage: task.storage || 'sim',
    expires_at: task.expires_at, expires_in_s: v.expires_in_s,
    watermark: task.watermark || R.EXPORT_WATERMARK,
    row_count: Number(task.row_count) || 0,
    result_columns: Array.isArray(task.fields) ? task.fields : [],
    result_preview: task.result_preview || null,
    simulate_flag: true
  });
}

async function export_task_cancel(ctx) {
  const { event, col, ok, fail, now, adminScope, operatorAccount, openid, logEvent } = ctx;
  if (!adminScope) return fail('scope_fail_closed', '账号无有效权限作用域, 已拒绝(fail-closed)');
  const taskId = str(event.task_id);
  if (!validId(taskId)) return fail('EXPORT_TASK_NOT_FOUND', '导出任务不存在');
  const task = await getDoc(ctx, 'export_task', taskId);
  if (!task) return fail('EXPORT_TASK_NOT_FOUND', '导出任务不存在');
  const scopeErr = ctx.assertRegionScope(task.region_id || '', task.org_id || '');
  if (scopeErr) return scopeErr;
  const actor = actorOf(ctx);
  if (!adminScope.is_platform && (!operatorAccount || operatorAccount !== task.requester)) {
    return fail('EXPORT_CANCEL_FORBIDDEN', '仅申请人或平台角色可取消导出任务');
  }
  const c = R.canCancelTask(task);
  if (!c.ok) return fail(c.code, c.msg);
  const beforeCancel = { status: task.status };
  const beforeApprovals = task.approvals || [];
  const up = await col('export_task').where({ _id: task._id, status: task.status }).update({
    data: { status: 'cancelled', cancelled_at: now, cancelled_by: actor, updated_at: now }
  });
  if (!up || !up.stats || up.stats.updated !== 1) return fail('EXPORT_TASK_CONFLICT', '导出任务状态已变更(并发冲突), 请刷新重试');
  await logEvent('P2', 'region_export_task_cancel', openid, {
    task_id: taskId, change_before: beforeCancel, change_after: { status: 'cancelled' },
    reason: str(event.reason || '取消导出任务'), by: actor
  });
  return ok({ task_id: taskId, status: 'cancelled', approvals: beforeApprovals });
}

// ───────── 工单区域路由与 SLA(扩展 complaint) ─────────
async function ticket_route(ctx) {
  const { event, col, _, ok, fail, now, adminScope, openid, logEvent } = ctx;
  if (!adminScope) return fail('scope_fail_closed', '账号无有效权限作用域, 已拒绝(fail-closed)');
  const ticketId = str(event.ticket_id);
  if (!validId(ticketId)) return fail('TICKET_NOT_FOUND', '工单不存在');
  const ticket = await getDoc(ctx, 'complaint', ticketId);
  if (!ticket) return fail('TICKET_NOT_FOUND', '工单不存在');
  const op = str(event.op) || 'route';
  const actor = actorOf(ctx);
  const casWhere = { _id: ticket._id, updated_at: ticket.updated_at === undefined ? _.exists(false) : ticket.updated_at };
  if (op === 'route') {
    const regionId = str(event.region_id) || (adminScope.is_platform ? '' : (adminScope.region_ids[0] || ''));
    const assignedOrgId = str(event.assigned_org_id) || (adminScope.is_platform ? '' : adminScope.org_id);
    if (!validId(regionId) || !validId(assignedOrgId)) return fail('TICKET_BAD_ROUTE', 'region_id/assigned_org_id 必填且格式合法');
    if (!adminScope.is_platform && assignedOrgId !== adminScope.org_id) return fail('SCOPE_FORBIDDEN', '无权限将工单路由至其他合作方');
    const scopeErr = ctx.assertRegionScope(regionId, assignedOrgId);
    if (scopeErr) return scopeErr;
    const slaDoc = await loadSlaDoc(ctx);
    const sc = slaCfgOf(slaDoc);
    const rv = R.routeTicket({
      ticket, region_id: regionId, assigned_org_id: assignedOrgId, city_code: event.city_code,
      assignee_account: event.assignee_account, routing_level: event.routing_level,
      sla_cfg: Object.assign({ version: sc.version }, sc.config),
      now, operator: actor, role: adminScope.scope_role, note: event.note
    });
    if (!rv.ok) return fail(rv.code, rv.msg);
    const patch = rv.patch;
    patch.sla_state = R.ticketSlaState(Object.assign({}, ticket, patch), now).sla_state;
    patch.ticket_history = (Array.isArray(ticket.ticket_history) ? ticket.ticket_history : []).concat([rv.history]);
    patch.ticket_last_op = 'route';
    const beforeRoute = { routing_level: ticket.routing_level || '', ticket_status: ticket.ticket_status || 'new' };
    const up = await col('complaint').where(casWhere).update({ data: patch });
    if (!up || !up.stats || up.stats.updated !== 1) return fail('TICKET_CONFLICT', '工单状态已变更(并发冲突), 请刷新重试');
    await logEvent('P2', 'region_ticket_route', openid, {
      ticket_id: ticket._id, op: 'route',
      change_before: beforeRoute,
      change_after: { routing_level: patch.routing_level, ticket_status: patch.ticket_status, region_id: regionId, assigned_org_id: assignedOrgId, sla_state: patch.sla_state },
      reason: str(event.note || '工单区域路由'), by: actor, role: adminScope.scope_role
    });
    return ok({ ticket: R.projectTicketForView(Object.assign({}, ticket, patch), { now }), op: 'route', sla_state: patch.sla_state });
  }
  // 非 route 操作: 必须已路由且在该账号作用域内
  const scopeErr2 = ctx.assertRegionScope(ticket.region_id || '', ticket.assigned_org_id || '');
  if (scopeErr2) return scopeErr2;
  const rv2 = R.validateTicketOp({
    ticket, op, assignee_account: event.assignee_account, routing_level: event.routing_level,
    operator: actor, role: adminScope.scope_role, note: event.note, now
  });
  if (!rv2.ok) return fail(rv2.code, rv2.msg);
  const patch2 = rv2.patch;
  patch2.ticket_history = (Array.isArray(ticket.ticket_history) ? ticket.ticket_history : []).concat([rv2.history]);
  patch2.ticket_last_op = op;
  const beforeOp = { ticket_status: ticket.ticket_status || 'new', routing_level: ticket.routing_level || '', sla_state: R.ticketSlaState(ticket, now).sla_state };
  const up2 = await col('complaint').where(casWhere).update({ data: patch2 });
  if (!up2 || !up2.stats || up2.stats.updated !== 1) return fail('TICKET_CONFLICT', '工单状态已变更(并发冲突), 请刷新重试');
  await logEvent('P2', 'region_ticket_route', openid, {
    ticket_id: ticket._id, op,
    change_before: beforeOp,
    change_after: { ticket_status: patch2.ticket_status, routing_level: patch2.routing_level || ticket.routing_level, sla_state: patch2.sla_state },
    reason: str(event.note || ('工单操作: ' + op)), by: actor, role: adminScope.scope_role
  });
  return ok({
    ticket: R.projectTicketForView(Object.assign({}, ticket, patch2), { now }),
    op, sla_state: rv2.sla_state
  });
}

async function ticket_list(ctx) {
  const { event, _, ok, fail, now, adminScope } = ctx;
  if (!adminScope) return fail('scope_fail_closed', '账号无有效权限作用域, 已拒绝(fail-closed)');
  const regionIn = str(event.region_id);
  if (regionIn) {
    const scopeErr = ctx.assertRegionScope(regionIn, '');
    if (scopeErr) return scopeErr;
  }
  let rows = await fetchAll(ctx, 'complaint', { is_deleted: _.neq(true) }, 500);
  rows = rows.filter((c) => c && c.is_deleted !== true);
  if (!adminScope.is_platform) {
    rows = rows.filter((c) => (c.region_id && adminScope.region_ids.indexOf(c.region_id) >= 0)
      || (c.assigned_org_id && c.assigned_org_id === adminScope.org_id));
  }
  if (regionIn) rows = rows.filter((c) => c.region_id === regionIn);
  const orgIn = str(event.assigned_org_id || event.org_id);
  if (orgIn) rows = rows.filter((c) => c.assigned_org_id === orgIn);
  const ticketId = str(event.ticket_id);
  if (ticketId) rows = rows.filter((c) => c._id === ticketId || c.ticket_id === ticketId);
  const orderId = str(event.order_id);
  if (orderId) rows = rows.filter((c) => c.order_id === orderId);
  const cStatus = str(event.status);
  if (cStatus) rows = rows.filter((c) => c.status === cStatus);
  const tStatus = str(event.ticket_status);
  if (tStatus) {
    if (tStatus === 'new') rows = rows.filter((c) => (c.ticket_status || 'new') === 'new');
    else rows = rows.filter((c) => c.ticket_status === tStatus);
  }
  const level = str(event.routing_level);
  if (level) rows = rows.filter((c) => c.routing_level === level);
  const overdueOnly = event.overdue_only === true || event.overdue_only === 'true';
  let mapped = rows.map((c) => R.projectTicketForView(c, { now }));
  if (overdueOnly) mapped = mapped.filter((t) => t.overdue);
  const slaState = str(event.sla_state);
  if (slaState) mapped = mapped.filter((t) => t.sla_state === slaState);
  mapped.sort((a, b) => (Number(b.updated_at) || 0) - (Number(a.updated_at) || 0));
  const limit = Math.min(Math.max(toInt(event.limit) || 50, 1), 100);
  const total = mapped.length;
  const summary = { total, overdue: mapped.filter((t) => t.overdue).length, by_level: {}, by_ticket_status: {} };
  for (const t of mapped) {
    const lv = t.routing_level || 'unrouted';
    summary.by_level[lv] = (summary.by_level[lv] || 0) + 1;
    const ts = t.ticket_status || 'new';
    summary.by_ticket_status[ts] = (summary.by_ticket_status[ts] || 0) + 1;
  }
  return ok({ list: mapped.slice(0, limit), total, limit, summary });
}

async function ticket_sla_get(ctx) {
  const { ok, adminScope, fail } = ctx;
  if (!adminScope) return fail('scope_fail_closed', '账号无有效权限作用域, 已拒绝(fail-closed)');
  const doc = await loadSlaDoc(ctx);
  const sc = slaCfgOf(doc);
  return ok({
    config: sc.config, version: sc.version, is_default: !doc,
    defaults: R.defaultSlaConfig(),
    levels: R.TICKET_LEVELS.slice()
  });
}

async function ticket_sla_set(ctx) {
  const { event, col, _, now, ok, fail, adminScope, openid, logEvent } = ctx;
  if (!adminScope) return fail('scope_fail_closed', '账号无有效权限作用域, 已拒绝(fail-closed)');
  if (!adminScope.is_platform) return fail('SCOPE_FORBIDDEN', '工单 SLA 模板仅平台角色可配置');
  const reason = str(event.reason);
  if (reason.length < 2 || reason.length > 200) return fail('TICKET_SLA_REASON_REQUIRED', 'SLA 配置变更须填写原因(2~200 字)');
  const doc = await loadSlaDoc(ctx);
  const cur = slaCfgOf(doc);
  const v = R.validateSlaConfig(event.config || event, cur.config);
  if (!v.ok) return fail(v.code, v.msg);
  const prevVer = doc ? (Number(doc.version) || 0) : 0;
  const version = prevVer + 1;
  const actor = actorOf(ctx);
  const hist = (doc && Array.isArray(doc.history) ? doc.history : []).concat([{ version, config: v.fields, reason, changed_by: actor, changed_at: now }]);
  const trimmed = hist.length > 20 ? hist.slice(hist.length - 20) : hist;
  const data = { config: v.fields, version, history: trimmed, changed_by: actor, reason, updated_at: now };
  const beforeSla = doc ? { version: prevVer, config: cur.config } : null;
  if (doc) {
    const casWhere = { _id: 'ticket_sla', version: doc.version === undefined ? _.exists(false) : doc.version };
    const up = await col('admin_config').where(casWhere).update({ data });
    if (!up || !up.stats || up.stats.updated !== 1) return fail('TICKET_SLA_VERSION_CONFLICT', 'SLA 配置版本冲突(并发更新), 请刷新重试');
  } else {
    try {
      await col('admin_config').add({ data: Object.assign({ _id: 'ticket_sla', created_at: now, is_deleted: false }, data) });
    } catch (e) {
      if (isDupKeyErr(e)) return fail('TICKET_SLA_VERSION_CONFLICT', 'SLA 配置版本冲突(并发创建), 请刷新重试');
      return fail('TICKET_SLA_WRITE_FAILED', 'SLA 配置写入失败: ' + ((e && e.message) || e));
    }
  }
  await logEvent('P2', 'region_ticket_sla_set', openid, {
    change_before: beforeSla,
    change_after: { version, config: v.fields }, reason, by: actor
  });
  return ok({ version, config: v.fields, history_count: trimmed.length });
}

module.exports = {
  region_timer_status,
  region_dashboard, dashboard_export_async,
  data_policy_get, data_policy_set, data_policy_rollback,
  export_task_create, export_task_list, export_task_poll, export_approve, export_task_download, export_task_cancel,
  ticket_route, ticket_list, ticket_sla_get, ticket_sla_set
};
