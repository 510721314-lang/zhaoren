// admin-action · 参数配置只读组（config_get / config_history_list / config_log_list，从 index.js 物理抽出，行为逐字不变）
// 共享符号通过 ctx 注入，禁止反向 require('./index')。
const { resolveModify, resolveS2Change } = require('./config_defaults');

function config_get(ctx) {
  const { config, ok, CONFIG_SCHEMA, resolveOperations } = ctx;
  return ok({
    env: config.env || 'prod',
    platform_fee_rate_fen: config.platform_fee_rate_fen,
    auto_approve_partner: !!config.auto_approve_partner,
    payment_visible: config.payment_visible !== false,
    block_words: config.block_words || [],
    city_enabled: config.city_enabled || [],
    test_openids: config.test_openids || [],
    error_scan_last_at: config.error_scan_last_at || 0,
    error_scan_heartbeat_at: config.error_scan_heartbeat_at || 0,
    // 巡检豁免项(批2.1): 空数组 = 用 order-timer 内置默认(admin_probe:no_openid / s4_stale_escalate)
    error_scan_exempt_types: config.error_scan_exempt_types || [],
    audit_prune_last: config.audit_prune_last || null,
    timeouts: {
      s0_timeout_min: config.s0_timeout_min !== undefined ? config.s0_timeout_min : 30,
      s1_timeout_min: config.s1_timeout_min !== undefined ? config.s1_timeout_min : 15,
      // 2026-11-15 选单立项: 选单模式确认后未接单的释放阈值
      select_confirm_timeout_min: config.select_confirm_timeout_min !== undefined ? config.select_confirm_timeout_min : 15,
      interrupt_timeout_h: config.interrupt_timeout_h !== undefined ? config.interrupt_timeout_h : 24,
      eval_window_h: config.eval_window_h !== undefined ? config.eval_window_h : 48,
      default_star: config.default_star !== undefined ? config.default_star : 4,
      milestone_confirm_min: config.milestone_confirm_min !== undefined ? config.milestone_confirm_min : 15
    },
    time_redline: {
      close_min: config.time_redline_close_min !== undefined ? config.time_redline_close_min : 1440,
      open_min: config.time_redline_open_min !== undefined ? config.time_redline_open_min : 360
    },
    limits: {
      publish_distance_max_km: config.publish_distance_max_km !== undefined ? config.publish_distance_max_km : 50,
      take_distance_max_km: config.take_distance_max_km !== undefined ? config.take_distance_max_km : 50,
      youth_limit_fen: config.youth_limit_fen !== undefined ? config.youth_limit_fen : 20000,
      // 2026-12-12 试点限流: 平台日订单闸门回显(否则运营页只显示 schema 默认值, 与实际配置不符)
      daily_order_cap: config.daily_order_cap !== undefined ? config.daily_order_cap : 0
    },
    insurance: {
      coverage_accident_fen: config.insurance_coverage_accident_fen !== undefined ? config.insurance_coverage_accident_fen : 50000000,
      coverage_property_fen: config.insurance_coverage_property_fen !== undefined ? config.insurance_coverage_property_fen : 5000000
    },
    fast_withdraw: {
      per_order_max_fen: config.fast_withdraw_per_order_max_fen !== undefined ? config.fast_withdraw_per_order_max_fen : 20000,
      per_day_max_fen: config.fast_withdraw_per_day_max_fen !== undefined ? config.fast_withdraw_per_day_max_fen : 200000
    },
    security: {
      security_only_template_before_confirm: config.security_only_template_before_confirm !== false
    },
    // 2026-11-05 N-3: 默认值统一由 _shared/config_defaults.js 提供（副本经 sync 同步），不再本文件硬编码
    modify_config: resolveModify(config),
    s2_change: resolveS2Change(config),
    idcard_aes_key_set: !!(config.idcard_aes_key && /^[0-9a-f]{64}$/i.test(config.idcard_aes_key)),
    credits: {
      min_credit_take_order: config.min_credit_take_order !== undefined ? config.min_credit_take_order : 600,
      min_credit_place_order: config.min_credit_place_order !== undefined ? config.min_credit_place_order : 600,
      credit_freeze_line: config.credit_freeze_line !== undefined ? config.credit_freeze_line : 400
    },
    rate_range: {
      rate_min_fen: config.rate_min_fen !== undefined ? config.rate_min_fen : 3000,
      rate_max_fen: config.rate_max_fen !== undefined ? config.rate_max_fen : 10000,
      scene_default_rate_fen: config.scene_default_rate_fen !== undefined ? config.scene_default_rate_fen : 5000
    },
    scene_list: config.scene_list || [],
    system_templates: config.system_templates || [],
    config_schema: CONFIG_SCHEMA,
    partner_daily_take_limit: config.partner_daily_take_limit || 5,
    operations: resolveOperations(config),
    legal: {
      disclaimer_text: config.legal_disclaimer_text || '',
      service_agreement: config.legal_service_agreement || '',
      privacy_policy: config.legal_privacy_policy || '',
      aa_promise: config.legal_aa_promise || '',
      pet_authorization: config.legal_pet_authorization || '',
      scene_disclaimers: config.legal_scene_disclaimers || {}
    },
    // 理由文案回读(2026-11-11): 空数组 = 未配置, 后台页以内置默认填充展示
    // noshow(2026-11-11 补): 原漏回读导致保存后刷新看不到已存项(写库成功但 UI 回退默认)
    reason_labels: {
      extend: config.reason_labels_extend || [],
      modify: config.reason_labels_modify || [],
      noshow: config.reason_labels_noshow || [],
      // S2 变更通道回读(2026-11-11 补): 改地点/改内容 —— 铁律 6 三端同批, 防止"保存成功但 UI 刷新看不到"
      changeLocation: config.reason_labels_change_location || [],
      changeContent: config.reason_labels_change_content || []
    }
  });
}

async function config_history_list(ctx) {
  const { event, pager, col, ok } = ctx;
  const pg = pager(event);
  const q = {};
  if (event.key) q.keys = String(event.key);
  const cnt = await col('config_history').where(q).count().catch(() => ({ total: 0 }));
  const r = await col('config_history').where(q).orderBy('at', 'desc')
    .skip(pg.skip).limit(pg.size).get().catch(() => ({ data: [] }));
  return ok({
    total: cnt.total || 0, page: pg.page, size: pg.size,
    list: (r.data || []).map((x) => ({
      _id: x._id, keys: x.keys || [], before: x.before || {}, after: x.after || {},
      reason: x.reason || '', operator: x.operator || '', at: x.at
    }))
  });
}

async function config_log_list(ctx) {
  const { event, pager, col, ok } = ctx;
  const pg = pager(event);
  const baseQ = { type: 'config_change', is_deleted: false };
  const cnt = await col('platform_event').where(baseQ).count();
  const r = await col('platform_event')
    .where(baseQ).orderBy('created_at', 'desc')
    .skip(pg.skip).limit(pg.size).get();
  return ok({
    total: cnt.total, page: pg.page, size: pg.size,
    list: r.data.map((e) => {
      const p = e.payload || {};
      return {
        _id: e._id,
        created_at: e.created_at,
        openid: e.openid || '',
        reason: p.reason || '',
        before: p.before || {},
        after: p.after || {}
      };
    })
  });
}

module.exports = { config_get, config_history_list, config_log_list };
