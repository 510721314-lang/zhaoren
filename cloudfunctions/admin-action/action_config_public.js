// admin-action · 公开配置 config_public（免鉴权，从 index.js 物理抽出，行为逐字不变）
// 共享符号通过 ctx 注入，禁止反向 require('./index')。
const { resolveModify, resolveS2Change } = require('./config_defaults');

function config_public(ctx) {
  const { config } = ctx;
  const cfgRaw = config || {};
  const nsInt = (v, def) => (v === undefined || v === null || v === '' ? def : Number(v));
  // P3-58(2026-12-09): 履约阈值仅接受 >0 的有限数, 非法/缺失回退默认(fail-closed, 防 0 值绕过距离校验)
  const posInt = (v, def) => { const n = Number(v); return Number.isFinite(n) && n > 0 ? n : def; };
  // 轮询秒数钳制(2026-12-20): 5~600 的有限整数, 非法/缺失回退 def(fail-closed, 防 0/negative setInterval 异常)
  const clampPollSec = (v, def) => { const n = Math.round(Number(v)); return Number.isFinite(n) && n >= 5 && n <= 600 ? n : def; };
  // 2026-11-05 N-3: 改期/S2 规则默认值统一由 _shared/config_defaults.js 提供（副本经 sync 同步）
  const subGrab = (cfgRaw.sub_msg_templates && cfgRaw.sub_msg_templates.demand_grab) || {};
  const demandGrab = subGrab.tmpl_id ? {
    enabled: true,
    tmpl_id: subGrab.tmpl_id,
    page: subGrab.page || 'pages-v2/demand-detail/demand-detail',
    miniprogram_state: subGrab.miniprogram_state || 'formal',
    fields: subGrab.fields || null
  } : { enabled: false };
  const subUrge = (cfgRaw.sub_msg_templates && cfgRaw.sub_msg_templates.demand_urge) || {};
  const demandUrge = subUrge.tmpl_id ? {
    enabled: true,
    tmpl_id: subUrge.tmpl_id,
    page: subUrge.page || 'pages-v2/order-detail/order-detail',
    miniprogram_state: subUrge.miniprogram_state || 'formal',
    fields: subUrge.fields || null
  } : { enabled: false };
  const subComm = (cfgRaw.sub_msg_templates && cfgRaw.sub_msg_templates.confirm_comm) || {};
  const confirmComm = subComm.tmpl_id ? {
    enabled: true,
    tmpl_id: subComm.tmpl_id,
    page: subComm.page || 'pages-v2/chat/chat',
    miniprogram_state: subComm.miniprogram_state || 'formal',
    fields: subComm.fields || null
  } : { enabled: false };
  // 方案E(2026-11-14): 支付提醒模板下发, 耍伴端 chat 页同批拉取并请求授权
  const subPaid = (cfgRaw.sub_msg_templates && cfgRaw.sub_msg_templates.paid) || {};
  const paidTmpl = subPaid.tmpl_id ? {
    enabled: true,
    tmpl_id: subPaid.tmpl_id,
    page: subPaid.page || 'pages-v2/order-detail/order-detail',
    miniprogram_state: subPaid.miniprogram_state || 'formal',
    fields: subPaid.fields || null
  } : { enabled: false };
  return { ok: true, data: {
    version: cfgRaw.version,
    timeouts: {
      s0_timeout_min: cfgRaw.s0_timeout_min,
      s1_timeout_min: cfgRaw.s1_timeout_min,
      interrupt_timeout_h: cfgRaw.interrupt_timeout_h,
      // 2026-12-06(T-27.7): S2.6/S3.6 超时分钟数下发，供前端 timeoutText 云化（默认值与 config_schema def 对齐）
      start_apply_timeout_min: cfgRaw.start_apply_timeout_min !== undefined ? cfgRaw.start_apply_timeout_min : 15,
      finish_confirm_timeout_min: cfgRaw.finish_confirm_timeout_min !== undefined ? cfgRaw.finish_confirm_timeout_min : 30,
      // 2026-11-10 修复: S4 裁定期(天)单独下发; 前端原把 interrupt_timeout_h(小时) 当日渲染成「24天」
      partial_judge_days: cfgRaw.partial_judge_days !== undefined ? cfgRaw.partial_judge_days : 7,
      eval_window_h: cfgRaw.eval_window_h,
      default_star: cfgRaw.default_star,
      // 加时确认窗口(批3.4 补齐; 2026-10-13 改分钟制默认 20): 0 = 跟随改期确认窗口(与 order-timer/order-action 同一口径)
      extend_confirm_min: cfgRaw.extend_confirm_min !== undefined ? cfgRaw.extend_confirm_min : 20
    },
    credits: { credit_freeze_line: cfgRaw.credit_freeze_line },
    rate_range: { rate_min_fen: cfgRaw.rate_min_fen, rate_max_fen: cfgRaw.rate_max_fen },
    scene_default_rate_fen: cfgRaw.scene_default_rate_fen,
    time_redline: {
      open_min: cfgRaw.time_redline_open_min !== undefined ? cfgRaw.time_redline_open_min : 360,
      close_min: cfgRaw.time_redline_close_min !== undefined ? cfgRaw.time_redline_close_min : 1440
    },
    limits: {
      publish_distance_max_km: cfgRaw.publish_distance_max_km,
      take_distance_max_km: cfgRaw.take_distance_max_km,
      youth_limit_fen: cfgRaw.youth_limit_fen
    },
    insurance: {
      // 2026-11-10 修复: 运营页落库为顶层键(schema f), 原读嵌套 insurance.* 恒 undefined
      coverage_accident_fen: cfgRaw.insurance_coverage_accident_fen !== undefined ? cfgRaw.insurance_coverage_accident_fen : 50000000,
      coverage_property_fen: cfgRaw.insurance_coverage_property_fen !== undefined ? cfgRaw.insurance_coverage_property_fen : 5000000
    },
    fast_withdraw: {
      per_order_max_fen: cfgRaw.fast_withdraw_per_order_max_fen !== undefined ? cfgRaw.fast_withdraw_per_order_max_fen : 20000,
      per_day_max_fen: cfgRaw.fast_withdraw_per_day_max_fen !== undefined ? cfgRaw.fast_withdraw_per_day_max_fen : 200000
    },
    modify_config: resolveModify(cfgRaw),
    s2_change: (() => {
      const s = resolveS2Change(cfgRaw);
      return {
        enabled: s.enabled, b_min_hours: s.bMinHours, a_min_hours: s.aMinHours,
        a_confirm_min: s.aConfirmMin, b_confirm_min: s.bConfirmMin,
        per_field_max: s.perFieldMax, total_max: s.totalMax
      };
    })(),
    switches: {
      switch_access: cfgRaw.switch_access !== false,
      switch_blog: cfgRaw.switch_blog !== false,
      switch_im: cfgRaw.switch_im !== false
    },
    partner_accept: {
      daily_take_limit: cfgRaw.partner_daily_take_limit || 5
    },
    realname: {
      face_mode: cfgRaw.realname_face_mode || 'mock'
    },
    legal_public: {
      service_agreement: cfgRaw.legal_service_agreement || '',
      aa_promise: cfgRaw.legal_aa_promise || '',
      pet_authorization: cfgRaw.legal_pet_authorization || '',
      // 批1a(2026-10-25): 补齐隐私政策/通用免责 + 各文档生效版本号。
      // 版本号由 legal_doc_publish 双写维护(admin_config.legal_versions)，旧客户端忽略未知字段，行为不变。
      privacy_policy: cfgRaw.legal_privacy_policy || '',
      disclaimer_text: cfgRaw.legal_disclaimer_text || '',
      versions: cfgRaw.legal_versions || {}
    },
    partner_profile: {
      skills_max: cfgRaw.p_skills_max !== undefined ? cfgRaw.p_skills_max : 10,
      skills_len: cfgRaw.p_skills_len !== undefined ? cfgRaw.p_skills_len : 12,
      highlights_max: cfgRaw.p_highlights_max !== undefined ? cfgRaw.p_highlights_max : 3,
      highlight_len: cfgRaw.p_highlight_len !== undefined ? cfgRaw.p_highlight_len : 30,
      media_title_max: cfgRaw.p_media_title_max !== undefined ? cfgRaw.p_media_title_max : 20,
      media_len: cfgRaw.p_media_len !== undefined ? cfgRaw.p_media_len : 20,
      media_photo_max: cfgRaw.p_media_photo_max !== undefined ? cfgRaw.p_media_photo_max : 6,
      media_photo_size_mb: cfgRaw.p_media_photo_size_mb !== undefined ? cfgRaw.p_media_photo_size_mb : 3,
      bio_len: cfgRaw.p_bio_len !== undefined ? cfgRaw.p_bio_len : 200
    },
    message: {
      page_size: cfgRaw.msg_page_size !== undefined ? cfgRaw.msg_page_size : 15
    },
    publish: {
      content_options_max: cfgRaw.publish_content_options_max !== undefined ? cfgRaw.publish_content_options_max : 3,
      // 场景卡服务项展示上限(批3.2): 发布页/场景卡最多展示几项(展示层), 与勾选上限 content_options_max 不同
      scene_option_display_max: cfgRaw.scene_option_display_max !== undefined ? cfgRaw.scene_option_display_max : 3,
      welfare_hourly_rate_fen: cfgRaw.welfare_hourly_rate_fen !== undefined ? cfgRaw.welfare_hourly_rate_fen : 3000,
      fixed_price_min_fen: cfgRaw.fixed_price_min_fen,
      fixed_price_max_fen: cfgRaw.fixed_price_max_fen,
      welfare_fixed_price_fen: cfgRaw.welfare_fixed_price_fen,
      good_review_min_stars: cfgRaw.order_good_review_min_stars !== undefined ? cfgRaw.order_good_review_min_stars : 4,
      reason_max_len: cfgRaw.order_reason_max_len !== undefined ? cfgRaw.order_reason_max_len : 200,
      title_max_len: cfgRaw.publish_title_max_len !== undefined ? cfgRaw.publish_title_max_len : 20,
      desc_max_len: cfgRaw.publish_desc_max_len !== undefined ? cfgRaw.publish_desc_max_len : 200,
      share_title_max: cfgRaw.share_title_max !== undefined ? cfgRaw.share_title_max : 30
    },
    no_show: {
      report_window_h: nsInt(cfgRaw.no_show_report_window_h, 48),
      defense_window_h: nsInt(cfgRaw.no_show_defense_window_h, 48),
      score_deduct: nsInt(cfgRaw.no_show_score_deduct, 20),
      suspend_threshold: nsInt(cfgRaw.no_show_suspend_threshold, 3),
      suspend_days: nsInt(cfgRaw.no_show_suspend_days, 7),
      count_window_days: nsInt(cfgRaw.no_show_count_window_days, 180),
      evidence_max: nsInt(cfgRaw.no_show_evidence_max, 3),
      reason_min_len: nsInt(cfgRaw.no_show_reason_min_len, 10),
      max_per_order: nsInt(cfgRaw.no_show_max_per_order, 1)
    },
    paging: {
      order_page_size: cfgRaw.order_page_size !== undefined ? cfgRaw.order_page_size : 20,
      index_nearby: cfgRaw.page_index_nearby !== undefined ? cfgRaw.page_index_nearby : 10,
      index_square: cfgRaw.page_index_square !== undefined ? cfgRaw.page_index_square : 20,
      square_limit: cfgRaw.page_square_limit !== undefined ? cfgRaw.page_square_limit : 50,
      nearby_limit: cfgRaw.page_nearby_limit !== undefined ? cfgRaw.page_nearby_limit : 20,
      wallet_withdraw: cfgRaw.page_wallet_withdraw !== undefined ? cfgRaw.page_wallet_withdraw : 20,
      notice_limit: cfgRaw.page_notice_limit !== undefined ? cfgRaw.page_notice_limit : 50
    },
    workbench: {
      income_show: cfgRaw.workbench_income_show !== undefined ? cfgRaw.workbench_income_show : 5
    },
    payment: {
      tip_enabled: cfgRaw.env === 'dev' || cfgRaw.mock_payment_enabled === true
    },
    // P3-58(2026-12-09): 履约定位阈值下发(客户端 bootstrap 映射到 CONFIG.FULFILL; 服务端同键读取)
    fulfill: {
      distance_max_m: posInt(cfgRaw.fulfill_distance_max_m, 200),
      accuracy_max_m: posInt(cfgRaw.fulfill_accuracy_max_m, 50)
    },
    // 轮询档位(2026-12-20): 客户端 8 处 setInterval 周期(秒) → bootstrap 映射 CONFIG.POLL;
    // 只接受 5~600 的有限整数, 非法/缺键回退当前线上档(fail-closed); setInterval 创建时读取, 改后重启生效
    poll: {
      chat: clampPollSec(cfgRaw.poll_chat, 5),
      chat_notice_fast: clampPollSec(cfgRaw.poll_chat_notice_fast, 10),
      chat_notice_slow: clampPollSec(cfgRaw.poll_chat_notice_slow, 120),
      order_detail: clampPollSec(cfgRaw.poll_order_detail, 10),
      demand_detail: clampPollSec(cfgRaw.poll_demand_detail, 10),
      notices: clampPollSec(cfgRaw.poll_notices, 10),
      kefu: clampPollSec(cfgRaw.poll_kefu, 20),
      nearby: clampPollSec(cfgRaw.poll_nearby, 60)
    },
    // 安全定位刷新秒数(阶段2①, 2026-12-20): 同链路下发 → CONFIG.SAFETY.locationRefreshSec
    safety: {
      location_refresh_sec: clampPollSec(cfgRaw.safety_location_refresh_sec, 15)
    },
    // P3-73 阶段2(2026-12-22): 聊天页 watch 实时化总闸 → bootstrap 映射 CONFIG.WATCH;
    // enabled 仅 0/1(缺键/非法一律 0=fail-closed 纯轮询现状); fallback 同 poll 钳制 5~600
    watch: {
      enabled: Number(cfgRaw.watch_enabled) === 1 ? 1 : 0,
      fallback_poll_sec: clampPollSec(cfgRaw.watch_fallback_poll_sec, 60),
      // P3-73 阶段3(2026-12-27): 点级开关键(信号式) — 缺键/非法一律 0=fail-closed 纯轮询现状
      notices_enabled: Number(cfgRaw.watch_notices_enabled) === 1 ? 1 : 0,
      demand_enabled: Number(cfgRaw.watch_demand_enabled) === 1 ? 1 : 0,
      // P3-73 阶段3 3e(2026-12-27): 客服消息 watch(信号式) — 缺键/非法一律 0=fail-closed
      kefu_enabled: Number(cfgRaw.watch_kefu_enabled) === 1 ? 1 : 0
    },
    sub_msg: {
      demand_grab: demandGrab,
      demand_urge: demandUrge,
      confirm_comm: confirmComm,
      paid: paidTmpl
    },
    urge: {
      remind_after_h: nsInt(cfgRaw.remind_after_h, 1),
      escalate_after_h: nsInt(cfgRaw.escalate_after_h, 4),
      max_count: nsInt(cfgRaw.urge_max_count, 2)
    },
    // 评价激励(D, 2026-10-14): 双方分别配置; 缺省 0=不发(fail-closed)
    eval_reward: {
      user_fen: nsInt(cfgRaw.eval_reward_user_fen, 0),
      user_credit: nsInt(cfgRaw.eval_reward_user_credit, 0),
      partner_fen: nsInt(cfgRaw.eval_reward_partner_fen, 0),
      partner_credit: nsInt(cfgRaw.eval_reward_partner_credit, 0)
    },
    // 理由文案(2026-11-11): 加时/改期 picker 选项可后台增删改(评审修订 2026-11-11); key 限服务端 REASON_TYPES 白名单(含 location_change「地点变动」, 服务端加时/改期通道本就接受), 按配置数组原样下发(支持子集); 缺省回退内置默认(不含地点)
    reason_labels: {
      extend: normalizeReasonLabels(cfgRaw.reason_labels_extend, 'extend', [
        { k: 'time_conflict', t: '时间冲突' }, { k: 'content_adjust', t: '内容调整' }, { k: 'other', t: '其他' }
      ]),
      modify: normalizeReasonLabels(cfgRaw.reason_labels_modify, 'modify', [
        { k: 'time_conflict', t: '时间冲突' }, { k: 'other', t: '其他' }
      ]),
      // 爽约通道(2026-11-11): 中文字符串数组(服务端 reason_type 原文入库, 无 {k,t}), 每项 ≤20 字(对齐 action_dispute.js slice(0,20)); 缺省回退内置默认
      noshow: normalizeNoShowReasons(cfgRaw.reason_labels_noshow, [
        '未出现', '迟到超30分钟', '中途离开', '其他'
      ]),
      // S2 变更通道(2026-11-11 补): 改地点/改内容理由(chat 页 ActionSheet itemList, 上限 6 项由前端 slice 兜底)
      changeLocation: normalizeReasonLabels(cfgRaw.reason_labels_change_location, 'changeLocation', [
        { k: 'location_change', t: '地点变动' }, { k: 'time_conflict', t: '时间冲突' }, { k: 'other', t: '其他' }
      ]),
      changeContent: normalizeReasonLabels(cfgRaw.reason_labels_change_content, 'changeContent', [
        { k: 'content_adjust', t: '内容调整' }, { k: 'time_conflict', t: '时间冲突' }, { k: 'other', t: '其他' }
      ])
    }
  } };
}

// reason_labels_* 校验: 必须是 [{k,t}] 数组; 白名单 key 项或自由文案项(k===t, 2-10 字, 评审 B4-① 修订)放行, 其余剔除, 全非法回退默认
// 2026-11-11 评审修订: 两通道放开 location_change(加时/改期服务端 normalizeReasonType 均只查全量 REASON_TYPES, 本就接受), 选项可后台增删
const REASON_LABEL_KEYS = {
  extend: ['time_conflict', 'location_change', 'content_adjust', 'other'],
  modify: ['time_conflict', 'location_change', 'other'],
  // S2 变更通道(2026-11-11 补): 与 action_config_set.js _REASON_LABEL_KEYS 同源
  changeLocation: ['location_change', 'time_conflict', 'other'],
  changeContent: ['content_adjust', 'time_conflict', 'other']
};
function normalizeReasonLabels(raw, kind, def) {
  if (!Array.isArray(raw) || !raw.length) return def;
  const allowed = REASON_LABEL_KEYS[kind] || [];
  const out = [];
  for (const it of raw) {
    if (!it || typeof it !== 'object') continue;
    const k = String(it.k || '');
    const t = String(it.t || '').trim();
    if (!k || !t) continue;
    // 2026-11-11 方案A: 白名单 key 或自由文案(k===t, 2-10 字)均放行; 自由文案提交时 reason_type 即文案
    const isFreeText = (k === t && t.length >= 2 && t.length <= 10);
    if (allowed.indexOf(k) < 0 && !isFreeText) continue;
    out.push({ k, t: t.slice(0, 20) });
  }
  return out.length ? out : def;
}

// 爽约理由(2026-11-11): 中文字符串数组, 服务端 reason_type 原文入库(不校验白名单); 非空字符串≤20字保留(去重), 全非法回退默认(fail-closed)
function normalizeNoShowReasons(raw, def) {
  if (!Array.isArray(raw) || !raw.length) return def;
  const out = [];
  for (const it of raw) {
    const s = String(it || '').trim();
    if (!s || s.length > 20 || out.indexOf(s) >= 0) continue;
    out.push(s);
  }
  return out.length ? out : def;
}

module.exports = { config_public };
