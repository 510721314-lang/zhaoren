// 区域定时器(region_timer)健康 + P0-L9 显式配置就绪自检（2027-01-02 P0-L9 剩余收尾）
// 背景：P0-L9 D4 要求观察 15 分钟自动触发心跳；B5/B6 已显式落库安全默认策略与工单 SLA 模板，
//       此前仅靠人工 tcb 查询留证，本脚本固化为可重复门禁（异常边界/自动触发停摆/配置缺失可复现判定）。
// 判据（默认）：region_timer 配置存在且 enabled；region_timer_state 心跳新鲜（默认 30min）、last_status=ok、
//       errors=0、retry_queue 空、regions_processed ≥ 已启用区域数；若存在显式全局数据策略则 export_allowed 必须 false。
// 判据（--expect-p0l9）：额外校验开发阶段模拟 P0-L9 显式配置——region_default 文档 active（B1）且已启用、dry_run=false；
//       region_default 仅一条生效中的 active 结算规则（B2）；B7 四任务与阈值与确认默认一致；
//       存在显式全局安全默认策略 dp_GLOBAL_DEFAULT_v1 字段一致；存在显式 admin_config.ticket_sla v1 默认模板；
//       存在三条 is_test:true mock 夹具（fx_mock_org_default/q_mock_default/fx_mock_binding_default），且 B3/B4 语义成立
//       （合作方 active+DPA 已签、资质 approved 且在有效期、绑定 active+容量>0 且饱和度<90%）；
//       region_default 对账报告存在、ledger_vs_statement_ok/refund_ok 非 false、同 org+period_key 无重复（D3/D4 幂等）；
//       D3/C5 业务集合零写入：settlement_statement/settlement_ledger/settlement_adjustment/export_task（region_default）计数须为 0。
// 模式：默认严格（读不到云端即 FAIL，供 verify / 手动 check）；--offline 宽容（读不到仅 WARN，供 verify:offline）。
const { execTcbCommands } = require('./tcb-exec');

const THRESHOLD_MIN_DEFAULT = 30;

function unwrap(v) {
  if (Array.isArray(v)) return v.map(unwrap);
  if (v && typeof v === 'object') {
    if (v.$numberInt !== undefined) return Number(v.$numberInt);
    if (v.$numberLong !== undefined) return Number(v.$numberLong);
    if (v.$numberDouble !== undefined) return Number(v.$numberDouble);
    const out = {};
    for (const k of Object.keys(v)) out[k] = unwrap(v[k]);
    return out;
  }
  return v;
}

// 心跳新鲜度判据（与 check-timer-heartbeat.judge 同构；阈值含等号）
function judgeHeartbeat(beatAt, now, thresholdMin = THRESHOLD_MIN_DEFAULT) {
  const t = Number(beatAt) || 0;
  if (!t) return { ok: false, reason: 'missing', ageMin: null };
  const ageMin = (now - t) / 60000;
  return { ok: ageMin <= thresholdMin, reason: ageMin <= thresholdMin ? 'fresh' : 'stale', ageMin };
}

function judgeReadiness(input, opts) {
  const o = opts || {};
  const now = Number(o.now) || Date.now();
  const thresholdMin = Number(o.thresholdMin) || THRESHOLD_MIN_DEFAULT;
  const expectP0L9 = o.expectP0L9 === true;
  const fails = [];
  const warnings = [];
  const info = {};

  const timerDoc = input && input.regionTimer;
  const stateDoc = input && input.regionTimerState;
  const slaDoc = input && input.slaDoc;
  const cfg = (timerDoc && timerDoc.config) || {};
  const regions = cfg.regions || {};
  const enabledRegions = Object.keys(regions).filter((k) => regions[k] && regions[k].enabled === true);

  info.region_timer_version = timerDoc ? Number(timerDoc.version) || 0 : 0;
  info.enabled_regions = enabledRegions;
  info.dry_run = cfg.dry_run === true;

  // 1. 配置存在且启用
  if (!timerDoc) fails.push('缺少 admin_config.region_timer 文档');
  else {
    if (cfg.enabled !== true) fails.push('region_timer config.enabled 非 true');
    if (!enabledRegions.length) fails.push('region_timer 无已启用区域');
  }

  // 2. 心跳与上轮状态
  if (!stateDoc) fails.push('缺少 admin_config.region_timer_state 文档');
  else {
    const beat = Number(stateDoc.heartbeat_at) || 0;
    const hb = judgeHeartbeat(beat, now, thresholdMin);
    info.heartbeat_at = beat;
    info.heartbeat_age_min = hb.ageMin == null ? null : Number(hb.ageMin.toFixed(2));
    if (!hb.ok) {
      if (hb.reason === 'missing') fails.push('region_timer_state 缺少 heartbeat_at');
      else fails.push(`region_timer 心跳超时(${hb.ageMin.toFixed(1)}min > 阈值 ${thresholdMin}min，可能停摆)`);
    }
    if (stateDoc.last_status !== 'ok') fails.push(`last_status=${stateDoc.last_status}（期望 ok）`);
    if (stateDoc.last_run_at != null && beat && Number(stateDoc.last_run_at) !== beat) {
      fails.push(`last_run_at(${stateDoc.last_run_at}) 与 heartbeat_at(${beat}) 不一致（心跳/运行时间漂移）`);
    }
    const sum = stateDoc.last_summary || {};
    const processed = Number(sum.regions_processed) || 0;
    const alerts = Number(sum.alerts) || 0;
    const errors = Number(sum.errors) || 0;
    info.last_summary = { regions_processed: processed, alerts, errors };
    if (errors > 0) fails.push('last_summary.errors=' + errors + '（应无错误）');
    if (alerts > 0) warnings.push('last_summary.alerts=' + alerts + '（需核对告警是否为预期业务告警）');
    const retries = sum.retries || {};
    const retryStat = {
      processed: Number(retries.processed) || 0, recovered: Number(retries.recovered) || 0,
      requeued: Number(retries.requeued) || 0, dead: Number(retries.dead) || 0, dropped: Number(retries.dropped) || 0
    };
    info.retries = retryStat;
    if (retryStat.dead > 0) fails.push('重试死信 dead=' + retryStat.dead + '（存在不可恢复区域任务）');
    if (retryStat.dropped > 0) fails.push('重试丢弃 dropped=' + retryStat.dropped);
    if (retryStat.requeued > 0) warnings.push('重试 requeued=' + retryStat.requeued + '（需核对是否已恢复）');
    const retryQueue = Array.isArray(stateDoc.retry_queue) ? stateDoc.retry_queue : [];
    info.retry_queue_len = retryQueue.length;
    if (retryQueue.length > 0) fails.push('retry_queue 非空(' + retryQueue.length + ')，存在待重试区域');
    if (timerDoc && cfg.enabled === true && processed < enabledRegions.length) {
      fails.push(`regions_processed=${processed} < 已启用区域数 ${enabledRegions.length}`);
    }
  }

  // 3. 数据策略（B5）：显式全局安全默认档存在时不得开启导出
  const policyRows = (Array.isArray(input && input.policyRows) ? input.policyRows : []).map(unwrap);
  const activePolicies = policyRows.filter((d) => d && d.is_deleted !== true && d.status !== 'archived');
  const globalPolicy = activePolicies.find((d) => String(d.org_id || '') === '' && String(d.role_scope || '') === '') || null;
  info.data_policy_active = activePolicies.length;
  info.data_policy_explicit_global = !!globalPolicy;
  if (globalPolicy) {
    if (globalPolicy.export_allowed !== false) {
      fails.push('显式全局数据策略 export_allowed 非 false（违反 G0-3 前导出默认关闭）');
    }
    const expectFields = {
      order_detail_level: 'summary', user_info_level: 'masked_only', complaint_visibility: 'own_region_masked',
      export_allowed: false, export_approval_chain: ['P_OPS', 'P_FINANCE'], retention_days: 7
    };
    const mismatch = [];
    if (globalPolicy.order_detail_level !== expectFields.order_detail_level) mismatch.push('order_detail_level');
    if (globalPolicy.user_info_level !== expectFields.user_info_level) mismatch.push('user_info_level');
    if (globalPolicy.complaint_visibility !== expectFields.complaint_visibility) mismatch.push('complaint_visibility');
    if (JSON.stringify(globalPolicy.export_approval_chain || []) !== JSON.stringify(expectFields.export_approval_chain)) mismatch.push('export_approval_chain');
    if (Number(globalPolicy.retention_days) !== expectFields.retention_days) mismatch.push('retention_days');
    if (Array.isArray(globalPolicy.export_fields) && globalPolicy.export_fields.length > 0) mismatch.push('export_fields');
    if (mismatch.length) {
      const msg = '显式全局数据策略与确认安全默认档不一致: ' + mismatch.join(',');
      if (expectP0L9) fails.push(msg); else warnings.push(msg);
    }
  } else if (expectP0L9) {
    fails.push('缺少显式全局安全默认数据策略文档(org_id=role_scope="")');
  }

  // 4. 工单 SLA（B6）：显式文档存在时校验字段；P0-L9 要求显式 v1 默认模板
  const expectSla = { first_response_h: 2, accept_h: 24, escalate_h: 48, close_h: 72, overdue_remind: true, penalty_score: 5 };
  if (slaDoc) {
    const doc = unwrap(slaDoc);
    const sc = doc.config || {};
    info.ticket_sla_version = Number(doc.version) || 0;
    const badSla = [];
    for (const k of Object.keys(expectSla)) {
      if (sc[k] !== expectSla[k]) badSla.push(k);
    }
    if (badSla.length) {
      const msg = '显式 ticket_sla 配置与默认模板不一致: ' + badSla.join(',');
      if (expectP0L9) fails.push(msg); else warnings.push(msg);
    }
    if (expectP0L9 && !(Number(doc.version) >= 1)) fails.push('ticket_sla 版本号非法: ' + doc.version);
  } else {
    info.ticket_sla_version = 0;
    if (expectP0L9) fails.push('缺少显式 admin_config.ticket_sla 文档');
  }

  // 5. P0-L9 开发阶段模拟显式配置
  if (expectP0L9) {
    // B1: region_default 区域文档存在且 active
    if (!input || !input.regionDoc) fails.push('缺少 region_default 区域文档（B1）');
    else if (input.regionDoc.status !== 'active') fails.push('region_default 区域文档 status=' + input.regionDoc.status + '（期望 active）');

    // B2: region_default 结算规则有且仅一条生效中的 active
    const rules = (Array.isArray(input && input.regionRules) ? input.regionRules : []).filter((r) => r && r.is_deleted !== true);
    const activeRules = rules.filter((r) => r.status === 'active'
      && (r.effective_from == null || Number(r.effective_from) <= now)
      && (r.effective_to == null || Number(r.effective_to) > now));
    info.region_active_rules = activeRules.map((r) => ({ rule_id: r.rule_id || '', version: Number(r.version) || 0 }));
    if (!activeRules.length) fails.push('region_default 无生效中的 active 结算规则（B2）');
    else if (activeRules.length > 1) fails.push('region_default 存在多条 active 结算规则(' + activeRules.length + '，版本单调应仅一条)');

    // B7: 四任务全开 + 确认阈值未被静默改写
    const getCfg = (path) => path.split('.').reduce((a, k) => (a && a[k] != null ? a[k] : undefined), cfg);
    const badCfg = [];
    if (!cfg.tasks || cfg.tasks.reconcile !== true || cfg.tasks.expire_remind !== true
      || cfg.tasks.cleanup !== true || cfg.tasks.quota_alert !== true) badCfg.push('tasks(四任务应全开)');
    const expectThresholds = [
      ['reconcile.window_days', 1], ['reconcile.max_orgs', 50], ['reconcile.alert_on_diff', true],
      ['quota.saturation_pct', 90], ['quota.export_pending_max_age_min', 30], ['quota.export_daily_max', 200],
      ['cleanup.export_purge_days', 30], ['cleanup.run_log_days', 30], ['cleanup.batch', 200],
      ['remind.qualification_days', 30]
    ];
    for (const [path, expected] of expectThresholds) {
      if (getCfg(path) !== expected) badCfg.push(path + '=' + getCfg(path));
    }
    if (badCfg.length) fails.push('B7 四任务/阈值与确认默认不一致: ' + badCfg.join(','));

    // D3/D4: region_default 对账报告存在、健康、无同周期重复
    const reports = Array.isArray(input && input.regionReports) ? input.regionReports : [];
    info.region_reconcile_reports = reports.length;
    if (!reports.length) fails.push('缺少 region_default 对账报告（D3 mock 绑定未产生报告）');
    else {
      const seen = new Map();
      const mockOrgId = ((input.fixtures && input.fixtures.binding && input.fixtures.binding.org_id)
        || (input.fixtures && input.fixtures.org && input.fixtures.org.org_id) || '');
      for (const rep of reports) {
        const pl = (rep && rep.payload) || {};
        const key = [pl.org_id || '', pl.period_key || ''].join('|');
        seen.set(key, (seen.get(key) || 0) + 1);
        if (pl.ledger_vs_statement_ok === false) fails.push('对账报告 ledger_vs_statement_ok=false: ' + key);
        if (pl.refund_ok === false) fails.push('对账报告 refund_ok=false: ' + key);
        if (mockOrgId && pl.org_id && pl.org_id !== mockOrgId) fails.push('对账报告 org_id=' + pl.org_id + ' 与 mock 绑定 org_id=' + mockOrgId + ' 不一致');
        const badChecks = (Array.isArray(pl.checks) ? pl.checks : [])
          .filter((c) => c && c.ok === false && c.informational !== true)
          .map((c) => c.key || 'unknown');
        if (badChecks.length) fails.push('对账报告子检查失败(' + key + '): ' + badChecks.join(','));
      }
      const dups = [];
      for (const [k, c] of seen.entries()) if (c > 1) dups.push(k + '×' + c);
      if (dups.length) fails.push('region_default 存在重复对账报告(幂等异常): ' + dups.join(','));
    }

    // D3/C5: 开发模拟期间 region_default 业务集合零写入（扩灰度测试不产生真实/模拟业务单据）
    const z = input && input.regionZero;
    if (!z) fails.push('缺少 region_default 业务集合零写入检查结果');
    else {
      info.region_business_counts = {
        statements: Number(z.statements) || 0, ledger: Number(z.ledger) || 0,
        adjustments: Number(z.adjustments) || 0, export_tasks: Number(z.export_tasks) || 0
      };
      const nz = Object.keys(info.region_business_counts).filter((k) => info.region_business_counts[k] > 0);
      if (nz.length) {
        fails.push('region_default 业务集合非零(违反 P0-L9 开发模拟零写入): '
          + nz.map((k) => k + '=' + info.region_business_counts[k]).join(','));
      }
    }

    if (enabledRegions.indexOf('region_default') < 0) fails.push('region_default 未启用（期望开发阶段模拟启用）');
    if (cfg.dry_run === true) fails.push('region_timer dry_run=true（期望 false）');
    const fx = (input && input.fixtures) || {};
    if (!fx.mockOrg) fails.push('缺少 is_test:true 合作方夹具 fx_mock_org_default');
    else if (fx.org) {
      if (fx.org.status !== 'active') fails.push('mock 合作方夹具 status=' + fx.org.status + '（期望 active，B3）');
      if (fx.org.dpa_signed !== true) fails.push('mock 合作方夹具 dpa_signed 非 true（B3）');
    }
    if (!fx.mockQual) fails.push('缺少 is_test:true 资质夹具 q_mock_default');
    else if (fx.qual) {
      if (fx.qual.status !== 'approved') fails.push('mock 资质夹具 status=' + fx.qual.status + '（期望 approved，B3）');
      if (fx.qual.valid_to != null && Number(fx.qual.valid_to) <= now) fails.push('mock 资质夹具已过有效期（B3）');
      if (fx.org && fx.org.org_id && fx.qual.org_id && fx.qual.org_id !== fx.org.org_id) fails.push('mock 资质夹具 org_id 与 mock 合作方不一致（B3）');
    }
    if (!fx.mockBinding) fails.push('缺少 region_default is_test:true 绑定夹具 fx_mock_binding_default');
    else if (fx.binding) {
      const b = fx.binding;
      if (b.status !== 'active') fails.push('mock 绑定夹具 status=' + b.status + '（期望 active，B4）');
      if (b.region_id !== 'region_default') fails.push('mock 绑定夹具 region_id=' + b.region_id + '（期望 region_default，B4）');
      const cap = Number(b.capacity_quota) || 0;
      const used = Number(b.quota_used) || 0;
      if (!(cap > 0)) fails.push('mock 绑定夹具 capacity_quota 须 >0（避免 0/0 误报，B4）');
      else if (used < 0 || used > cap) fails.push('mock 绑定夹具 quota_used 越界(' + used + '/' + cap + '，B4)');
      else if ((used / cap) * 100 >= 90) fails.push('mock 绑定夹具饱和度 ' + ((used / cap) * 100).toFixed(1) + '% ≥ 90%（B7 将触发 quota 告警）');
      if (fx.org && fx.org.org_id && b.org_id && b.org_id !== fx.org.org_id) fails.push('mock 绑定夹具 org_id 与 mock 合作方不一致（B4）');
    }
  }

  return { ok: fails.length === 0, fails, warnings, info };
}

function query(table, filter, limit) {
  const r = execTcbCommands([{
    TableName: table,
    CommandType: 'COMMAND',
    Command: JSON.stringify({ find: table, filter: filter || {}, limit: limit || 5 })
  }]);
  if (r.status !== 0 || !Array.isArray(r.parsed)) return null;
  return r.parsed;
}

function readCloud(needFixtures) {
  const cfgRows = query('admin_config', { _id: { $in: ['region_timer', 'region_timer_state', 'ticket_sla'] } }, 5);
  if (!cfgRows) return null;
  const byId = {};
  cfgRows.forEach((d) => { if (d && d._id) byId[d._id] = unwrap(d); });
  const policyRows = query('region_data_policy', {}, 200);
  if (!policyRows) return null;
  const out = {
    regionTimer: byId.region_timer || null,
    regionTimerState: byId.region_timer_state || null,
    slaDoc: byId.ticket_sla || null,
    policyRows: policyRows.map(unwrap),
    fixtures: {}
  };
  if (needFixtures) {
    const orgs = (query('partner_org', { _id: 'fx_mock_org_default' }, 1) || []).map(unwrap);
    const quals = (query('partner_qualification', { _id: 'q_mock_default' }, 1) || []).map(unwrap);
    const binds = (query('region_org_binding', { _id: 'fx_mock_binding_default', region_id: 'region_default' }, 1) || []).map(unwrap);
    const orgDoc = orgs.find((d) => d && d.is_test === true && d.is_deleted !== true) || null;
    const qualDoc = quals.find((d) => d && d.is_test === true && d.is_deleted !== true) || null;
    const bindDoc = binds.find((d) => d && d.is_test === true && d.is_deleted !== true) || null;
    out.fixtures = {
      mockOrg: !!orgDoc, mockQual: !!qualDoc, mockBinding: !!bindDoc,
      org: orgDoc, qual: qualDoc, binding: bindDoc
    };
    const regionRows = query('region', { region_id: 'region_default' }, 2) || [];
    out.regionDoc = regionRows.map(unwrap).find((d) => d && d.region_id === 'region_default' && d.is_deleted !== true) || null;
    const ruleRows = query('region_settlement_rule', { region_id: 'region_default' }, 20) || [];
    out.regionRules = ruleRows.map(unwrap);
    const reportRows = query('platform_event', { type: 'region_timer_reconcile', 'payload.region_id': 'region_default' }, 200) || [];
    out.regionReports = reportRows.map(unwrap).filter((d) => d && d.payload && d.payload.region_id === 'region_default');
    const countRegion = (table) => (query(table, { region_id: 'region_default' }, 1) || []).length;
    out.regionZero = {
      statements: countRegion('settlement_statement'),
      ledger: countRegion('settlement_ledger'),
      adjustments: countRegion('settlement_adjustment'),
      export_tasks: countRegion('export_task')
    };
  }
  return out;
}

function main() {
  const args = process.argv.slice(2);
  const offline = args.includes('--offline');
  const expectP0L9 = args.includes('--expect-p0l9');
  const jsonOut = args.includes('--json');
  const thArg = args.find((a) => a.startsWith('--threshold-min='));
  const thresholdMin = thArg ? (Number(thArg.split('=')[1]) || THRESHOLD_MIN_DEFAULT) : THRESHOLD_MIN_DEFAULT;

  const cloud = readCloud(expectP0L9);
  if (!cloud) {
    if (offline) {
      console.log('[WARN] REGION-TIMER skip: 无法读取云端配置（离线/凭据不可用）');
      return 0;
    }
    console.error('[FAIL] REGION-TIMER: 无法读取云端 admin_config/region_data_policy（凭据/网络/CLI 不可用）');
    return 1;
  }
  const r = judgeReadiness(cloud, { now: Date.now(), thresholdMin, expectP0L9 });
  if (jsonOut) {
    console.log(JSON.stringify({ verdict: r, expectP0L9, thresholdMin }, null, 2));
  } else {
    for (const w of r.warnings) console.log('[WARN] ' + w);
    const at = r.info.heartbeat_at ? new Date(r.info.heartbeat_at).toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai' }) : '-';
    console.log(`REGION-TIMER ${r.ok ? 'OK' : 'FAIL'}: version=${r.info.region_timer_version} regions=${r.info.enabled_regions.join(',')} dry_run=${r.info.dry_run} heartbeat=${at} age=${r.info.heartbeat_age_min == null ? '-' : r.info.heartbeat_age_min + 'min'} summary=${JSON.stringify(r.info.last_summary || {})} policy_explicit=${r.info.data_policy_explicit_global} sla_version=${r.info.ticket_sla_version}`);
    for (const f of r.fails) console.error('[FAIL] ' + f);
  }
  return r.ok ? 0 : 1;
}

if (require.main === module) process.exit(main());

module.exports = { THRESHOLD_MIN_DEFAULT, unwrap, judgeHeartbeat, judgeReadiness };
