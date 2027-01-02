// admin-action · 云端备份导出（export_admin_config / export_collection，从 index.js 物理抽出，行为逐字不变）
// EXPORT_COLLECTIONS 白名单随 handler 一同内联；共享符号通过 ctx 注入，禁止反向 require('./index')。

const EXPORT_COLLECTIONS = new Set([
  // 2027-01-01 TP-1 主数据（区域联营 P0a）11 项，与 canonical 同步
  'region', 'partner_org', 'partner_qualification', 'region_org_binding', 'region_assignment_override',
  'region_config', 'region_settlement_rule', 'settlement_ledger', 'settlement_statement',
  'settlement_adjustment', 'region_data_policy',
  // 2027-01-02 TP-7 看板/导出/工单: export_task(异步导出任务), 与 canonical 51 项同步
  'export_task',
  'admin_config', 'admin_web_sessions', 'config_history',
  'user_account', 'partner_profile',
  'demand', 'demand_draft',
  'order_main', 'order_confirmations', 'order_status_log',
  'pay_transaction', 'settlement',
  'emergency_contact', 'credit_score_log',
  'platform_event', 'audit_log', 'admin_accounts',
  'system_notice', 'disclaimer_signature', 'evaluation',
  'safety_report', 'insurance_record',
  'withdraw_record', 'withdraw_lock',
  'complaint', 'no_show_report',
  'im_conversation', 'im_message',
  'blog_post', 'blog_like', 'blog_comment', 'legal_doc',
  'exam_bank', 'questions', 'exam_sessions', 'certificates',
  'study_records', 'study_content',
  'service_sop'
]);

async function export_admin_config(ctx) {
  const { event, col, maskDocDeep, openid, logEvent, now, ok, fail } = ctx;
  if (event.confirm !== true) return fail('export_need_confirm', '敏感导出需 confirm:true 二次确认');
  const cfgR = await col('admin_config').doc('global').get();
  const cfg = (cfgR.data) || {};
  const safe = maskDocDeep(cfg);
  if (safe.idcard_aes_key !== undefined) safe.idcard_aes_key_set = !!safe.idcard_aes_key;
  delete safe.idcard_aes_key;
  if (safe.admin_web_key !== undefined) safe.admin_web_key_set = !!safe.admin_web_key;
  delete safe.admin_web_key;
  await logEvent('P2', 'export_admin_config', openid, { size: JSON.stringify(safe).length });
  return ok({ config: safe, exported_at: now });
}

// 2026-12-09 P3-51: 单集合导出口径上限 10000→100000（日志类集合 platform_event/audit_log 已超 1 万，原上限会导致备份截断）
const EXPORT_MAX = 100000;

async function export_collection(ctx) {
  const { event, col, maskDocDeep, openid, logEvent, ok, fail } = ctx;
  if (event.confirm !== true) return fail('export_need_confirm', '敏感导出需 confirm:true 二次确认');
  const collection = String(event.collection || '').trim();
  if (!EXPORT_COLLECTIONS.has(collection)) {
    return fail('export_bad_collection', `不在导出白名单: ${collection}`);
  }
  const page = Math.max(1, parseInt(event.page, 10) || 1);
  const pageSize = Math.min(100, Math.max(1, parseInt(event.page_size, 10) || 100));
  const skip = (page - 1) * pageSize;
  const limit = Math.min(EXPORT_MAX, skip + pageSize);
  const totalR = await col(collection).count().catch(() => ({ total: 0 }));
  const total = totalR.total || 0;
  const docs = await col(collection).skip(skip).limit(pageSize).get().catch(() => ({ data: [] }));
  // 2026-11-10 修复(安全): admin_web_sessions 的 _id 即会话 token(12h 有效), maskDocDeep 只按字段名脱敏、不处理 _id 值;
  // 导出时把 _id 替换为不可用占位, 防后台凭据随备份文件外泄(该集合不参与灾备恢复, 可安全脱敏)
  const list = (docs.data || []).map((d) => {
    const safe = maskDocDeep(d);
    if (collection === 'admin_web_sessions' && safe && typeof safe._id === 'string') {
      safe._id = String(safe._id).slice(0, 6) + '****(redacted)';
    }
    return safe;
  });
  await logEvent('P2', 'export_collection', openid, { collection, page, pageSize, count: list.length });
  return ok({
    collection,
    page,
    page_size: pageSize,
    total,
    has_more: (page * pageSize) < total && (page * pageSize) < EXPORT_MAX,
    truncated: total > EXPORT_MAX,
    list
  });
}

module.exports = { export_admin_config, export_collection };
