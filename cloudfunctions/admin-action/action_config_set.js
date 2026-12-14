// admin-action · 配置写入 config_set（从 index.js 物理抽出，行为逐字不变）
// CONFIG_SCHEMA 校验 + 事务更新 + config_history 快照；共享符号通过 ctx 注入，禁止反向 require('./index')。

// 数组内相邻移动(排序类操作共用, 2026-10-13 场景/服务项排序需求)
function moveInArray(arr, idx, direction) {
  const to = direction === 'up' ? idx - 1 : idx + 1;
  if (to < 0 || to >= arr.length) return false;
  const tmp = arr[idx]; arr[idx] = arr[to]; arr[to] = tmp;
  return true;
}

async function config_set(ctx) {
  const { event, now, config, fail, openid, logEvent, CONFIG_SCHEMA, col, db, _, operatorAccount, log, ok, invalidateConfigCache } = ctx;
  const patch = { updated_at: now };
  const before = {};
  const touch = (k, v) => { before[k] = config[k]; patch[k] = v; };

  for (const s of CONFIG_SCHEMA) {
    if (s.t === 'bool' && event[s.f] !== undefined) touch(s.f, !!event[s.f]);
  }
  for (const s of CONFIG_SCHEMA) {
    if (s.t !== 'enum' || event[s.f] === undefined) continue;
    const v = String(event[s.f]);
    if (!Array.isArray(s.opts) || s.opts.indexOf(v) < 0) {
      return fail('config_bad_' + s.f, `${s.f} 仅支持: ${(s.opts || []).join(' / ')}`);
    }
    touch(s.f, v);
  }
  if (event.security_only_template_before_confirm !== undefined) {
    touch('security_only_template_before_confirm', !!event.security_only_template_before_confirm);
  }
  if (event.env !== undefined) {
    const envVal = String(event.env);
    if (envVal !== 'dev' && envVal !== 'prod') return fail('config_bad_env', 'env 仅支持 dev 或 prod');
    if (envVal === 'dev') {
      if ((config.env || 'prod') !== 'dev' && event.confirm !== 'SWITCH_DEV') {
        return fail('config_need_confirm', '切到 dev 将开放 mock 身份门控, 须传 confirm=SWITCH_DEV');
      }
      // 批4.1: dev 必须带有效期(dev_hours 1-24) 或显式回滚开关 dev_bypass=true(旧无过期逻辑)
      const bypass = event.dev_bypass === true;
      let devUntil = 0;
      if (!bypass) {
        const h = parseInt(event.dev_hours, 10);
        if (!Number.isInteger(h) || h < 1 || h > 24) {
          return fail('config_bad_dev_hours', '切 dev 须带 dev_hours(1-24 小时), 或传 dev_bypass=true 启用回滚开关');
        }
        devUntil = now + h * 3600 * 1000;
      }
      touch('env', 'dev');
      touch('dev_until', devUntil);
      touch('dev_bypass', bypass);
      // 2026-11-10 修复(安全): 同刻写 force_expire_at, 使 init-db 的过期自毁检查生效;
      // 原只写 dev_until, 唯一自动回滚认 force_expire_at → dev 过期后 mock 实名/打赏入口长期敞开
      touch('force_expire_at', bypass ? 0 : devUntil);
    } else {
      // 回 prod: 清掉有效期与回滚开关, 避免残留
      touch('env', 'prod');
      touch('dev_until', 0);
      touch('dev_bypass', false);
      touch('force_expire_at', 0);
    }
  }

  if (event.admin_web_key !== undefined) {
    const newKey = String(event.admin_web_key).trim();
    if (!/^AWK-[a-f0-9]{64}$/.test(newKey)) return fail('config_bad_key', 'admin_web_key 格式不符 AWK-+64位hex');
    if (!event.reason) return fail('config_need_reason', '轮换 admin_web_key 需填 reason');
    touch('admin_web_key', newKey);
    logEvent('P2', 'config_rotate_web_key', openid, { reason: event.reason });
  }

  let words = (config.block_words || []).slice();
  let wordsTouched = false;
  if (Array.isArray(event.block_words_add)) {
    event.block_words_add.map((w) => String(w).trim()).filter(Boolean).forEach((w) => {
      if (words.indexOf(w) < 0) { words.push(w); wordsTouched = true; }
    });
  }
  if (Array.isArray(event.block_words_remove)) {
    const rm = event.block_words_remove.map((w) => String(w).trim());
    const next = words.filter((w) => rm.indexOf(w) < 0);
    if (next.length !== words.length) wordsTouched = true;
    words = next;
  }
  if (wordsTouched) { before.block_words = config.block_words || []; patch.block_words = words; }

  let testOids = (config.test_openids || []).slice();
  let testTouched = false;
  if (Array.isArray(event.test_openids_add)) {
    event.test_openids_add.map((w) => String(w).trim()).filter(Boolean).forEach((w) => {
      if (testOids.indexOf(w) < 0) { testOids.push(w); testTouched = true; }
    });
  }
  if (Array.isArray(event.test_openids_remove)) {
    const rm = event.test_openids_remove.map((w) => String(w).trim());
    const next = testOids.filter((w) => rm.indexOf(w) < 0);
    if (next.length !== testOids.length) testTouched = true;
    testOids = next;
  }
  if (testTouched) { before.test_openids = config.test_openids || []; patch.test_openids = testOids; }

  let cities = (config.city_enabled || []).slice();
  let citiesTouched = false;
  if (Array.isArray(event.city_add)) {
    event.city_add.map((c) => String(c).trim()).filter(Boolean).forEach((c) => {
      if (cities.indexOf(c) < 0) { cities.push(c); citiesTouched = true; }
    });
  }
  if (Array.isArray(event.city_remove)) {
    const rm = event.city_remove.map((c) => String(c).trim());
    const next = cities.filter((c) => rm.indexOf(c) < 0);
    if (next.length !== cities.length) citiesTouched = true;
    cities = next;
  }
  if (citiesTouched) { before.city_enabled = config.city_enabled || []; patch.city_enabled = cities; }

  // 巡检豁免项(批2.1): 全量替换; 元素 "type" 或 "type:reason"(reason 精确匹配 platform_event.payload.reason)。
  // 空数组 = 恢复 order-timer 内置默认; 供运维抑制「机器噪声/业务兜底」类 P0/P1 播报。
  if (event.error_scan_exempt_types !== undefined) {
    if (!Array.isArray(event.error_scan_exempt_types)) {
      return fail('config_bad_scan_exempt', 'error_scan_exempt_types 须为数组');
    }
    const cleaned = event.error_scan_exempt_types.map((x) => String(x).trim()).filter(Boolean);
    if (cleaned.length > 50) return fail('config_bad_scan_exempt', '巡检豁免项过多(>50)');
    for (const it of cleaned) {
      if (it.length > 60 || !/^[a-z0-9_]+(:[a-z0-9_]+)?$/.test(it)) {
        return fail('config_bad_scan_exempt', `巡检豁免项格式不符(type 或 type:reason): ${it}`);
      }
    }
    before.error_scan_exempt_types = config.error_scan_exempt_types || [];
    patch.error_scan_exempt_types = cleaned;
  }

  const intFields = CONFIG_SCHEMA
    .filter((s) => s.t === 'int')
    .map((s) => [s.f, s.min, s.max]);
  for (const [f, lo, hi] of intFields) {
    if (event[f] !== undefined) {
      const v = parseInt(event[f], 10);
      if (!Number.isInteger(v) || v < lo || v > hi) return fail('config_bad_' + f, `${f} 须为 ${lo}-${hi} 的整数`);
      touch(f, v);
    }
  }
  if (patch.rate_min_fen !== undefined || patch.rate_max_fen !== undefined) {
    const minF = patch.rate_min_fen !== undefined ? patch.rate_min_fen : (config.rate_min_fen || 3000);
    const maxF = patch.rate_max_fen !== undefined ? patch.rate_max_fen : (config.rate_max_fen || 10000);
    if (minF >= maxF) return fail('config_bad_rate_range', '最低时薪必须小于最高时薪');
  }
  if (patch.fixed_price_min_fen !== undefined || patch.fixed_price_max_fen !== undefined) {
    const fmin = patch.fixed_price_min_fen !== undefined ? patch.fixed_price_min_fen : config.fixed_price_min_fen;
    const fmax = patch.fixed_price_max_fen !== undefined ? patch.fixed_price_max_fen : config.fixed_price_max_fen;
    if (fmin !== undefined && fmax !== undefined && fmin > fmax) return fail('config_bad_fixed_range', '一口价下限必须不高于上限');
  }

  if (patch.time_redline_close_min !== undefined || patch.time_redline_open_min !== undefined) {
    const parseCur = (v, d) => { const n = parseInt(v, 10); return Number.isInteger(n) ? n : d; };
    const closeR = patch.time_redline_close_min !== undefined
      ? patch.time_redline_close_min
      : parseCur(config.time_redline_close_min, 1440);
    const openR = patch.time_redline_open_min !== undefined
      ? patch.time_redline_open_min
      : parseCur(config.time_redline_open_min, 360);
    if (closeR > 0 && openR >= closeR) {
      return fail('config_bad_time_redline', '接单开放须早于接单截止；截止设 0 表示全天开放');
    }
  }

  if (event.modify_config !== undefined) {
    if (typeof event.modify_config !== 'object' || Array.isArray(event.modify_config) || event.modify_config === null) {
      return fail('config_bad_modify_config', 'modify_config 须为对象');
    }
    const mcRanges = [
      ['minLeadHours', 0, 72], ['maxTimes', 0, 10],
      ['maxSpanH', 1, 720], ['confirmMinutes', 1, 1440],
      // 2026-11-05: S2 已支付待履约「地点/内容」变更规则(后台可调)
      ['s2ChangeEnabled', 0, 1], ['s2ChangeBMinHours', 1, 24], ['s2ChangeAMinHours', 1, 72],
      ['s2ChangeAConfirmMin', 1, 1440], ['s2ChangeBConfirmMin', 1, 1440],
      ['s2ChangePerFieldMax', 0, 5], ['s2ChangeTotalMax', 0, 10]
    ];
    const nextMC = Object.assign(
      {
        minLeadHours: 4, maxTimes: 2, maxSpanH: 72, confirmMinutes: 10,
        // 2026-11-05: S2 变更默认值(与 order-action/action_change_s2.js s2Cfg 兜底一致)
        s2ChangeEnabled: 1, s2ChangeBMinHours: 1, s2ChangeAMinHours: 2,
        s2ChangeAConfirmMin: 120, s2ChangeBConfirmMin: 15,
        s2ChangePerFieldMax: 1, s2ChangeTotalMax: 2
      },
      config.modify_config || {}
    );
    for (const [k, lo, hi] of mcRanges) {
      if (event.modify_config[k] !== undefined) {
        const v = parseInt(event.modify_config[k], 10);
        if (!Number.isInteger(v) || v < lo || v > hi) {
          return fail('config_bad_modify_' + k, `modify_config.${k} 须为 ${lo}-${hi} 的整数`);
        }
        nextMC[k] = v;
      }
    }
    before.modify_config = config.modify_config || {};
    patch.modify_config = nextMC;
  }

  if (event.sub_msg_templates !== undefined) {
    if (typeof event.sub_msg_templates !== 'object' || Array.isArray(event.sub_msg_templates) || event.sub_msg_templates === null) {
      return fail('config_bad_sub_msg', 'sub_msg_templates 须为对象');
    }
    const TMPL_WHITELIST = ['demand_grab', 'demand_urge', 'confirm_comm', 'paid'];   // confirm_comm: 订单沟通提醒(2026-10-17); paid: 支付提醒(方案E 2026-11-14)
    before.sub_msg_templates = config.sub_msg_templates || {};
    const merged = Object.assign({}, before.sub_msg_templates);
    for (const tk of TMPL_WHITELIST) {
      const cur = (before.sub_msg_templates || {})[tk] || {};
      const next = Object.assign({}, cur, event.sub_msg_templates[tk] || {});
      if (next.tmpl_id !== undefined && next.tmpl_id !== '' && !/^[A-Za-z0-9_-]{1,80}$/.test(String(next.tmpl_id))) {
        return fail('config_bad_sub_tmpl', `订阅模板(${tk})ID格式不符(字母数字下划线短横线, ≤80字)`);
      }
      merged[tk] = next;
    }
    patch.sub_msg_templates = merged;
  }

  // 批 6.1: 订阅消息 HTTPS 通道凭据 sub_msg_https = { appid, secret }(opt-in)
  // 仅当 appid + secret 齐全时 order-timer 才走 HTTPS, 否则回退云调用; null 可清空
  if (event.sub_msg_https !== undefined) {
    if (event.sub_msg_https === null) { patch.sub_msg_https = null; }
    else {
      if (typeof event.sub_msg_https !== 'object' || Array.isArray(event.sub_msg_https)) {
        return fail('config_bad_sub_https', 'sub_msg_https 须为对象');
      }
      const v = event.sub_msg_https;
      if (v.appid !== undefined && !/^wx[0-9a-f]{16}$/.test(String(v.appid))) {
        return fail('config_bad_sub_https', 'appid 格式不符(须 wx + 16 位)');
      }
      if (v.secret !== undefined && (typeof v.secret !== 'string' || v.secret.length > 64)) {
        return fail('config_bad_sub_https', 'secret 须为字符串且 ≤64 字');
      }
      patch.sub_msg_https = Object.assign({}, config.sub_msg_https || {}, v);
    }
  }

  // 深拷贝 options 与 hidden_options: 后续原地改动不能污染 before 审计快照
  let scenes = (config.scene_list || []).map((s) => Object.assign({}, s, {
    options: (s.options || []).slice(),
    hidden_options: (s.hidden_options || []).slice()
  }));
  let scenesTouched = false;
  const sceneOpt = event.scene_option_add || event.scene_option_remove;
  if (sceneOpt) {
    const isAdd = !!event.scene_option_add;
    const req = isAdd ? event.scene_option_add : event.scene_option_remove;
    const sc = scenes.find((s) => s.code === req.scene);
    if (!sc) return fail('config_scene_not_found', '场景不存在: ' + req.scene);
    const opt = String(req.option || '').trim();
    if (!opt || opt.length > 10) return fail('config_bad_option', '服务项名称须为 1-10 字');
    if (isAdd) {
      if ((sc.options || []).length >= 8) return fail('config_too_many_options', '单场景服务项最多 8 个');
      if (sc.options.indexOf(opt) < 0) { sc.options.push(opt); scenesTouched = true; }
    } else {
      const next = sc.options.filter((x) => x !== opt);
      if (next.length !== sc.options.length) { sc.options = next; scenesTouched = true; }
      // 服务项被删除 → 同步清掉它的隐藏标记, 避免 hidden_options 残留
      sc.hidden_options = (sc.hidden_options || []).filter((x) => x !== opt);
    }
  }

  // 场景「前端显示 / 不显示」: deny 语义 —— 仅隐藏时写 visible:false, 恢复时删除字段(缺省即可见)
  if (event.scene_visibility_set) {
    const req = event.scene_visibility_set;
    const sc = scenes.find((s) => s.code === String(req.scene || '').trim().toUpperCase());
    if (!sc) return fail('config_scene_not_found', '场景不存在: ' + req.scene);
    if (typeof req.visible !== 'boolean') return fail('config_bad_scene_visible', 'visible 须为布尔值');
    if (req.visible === false) sc.visible = false; else delete sc.visible;
    scenesTouched = true;
  }

  // 服务项「前端显示 / 不显示」: 隐藏项文本记入 hidden_options
  if (event.scene_option_visibility_set) {
    const req = event.scene_option_visibility_set;
    const sc = scenes.find((s) => s.code === String(req.scene || '').trim().toUpperCase());
    if (!sc) return fail('config_scene_not_found', '场景不存在: ' + req.scene);
    const opt = String(req.option || '').trim();
    if ((sc.options || []).indexOf(opt) < 0) return fail('config_option_not_found', '服务项不存在: ' + opt);
    if (typeof req.visible !== 'boolean') return fail('config_bad_option_visible', 'visible 须为布尔值');
    const hidden = (sc.hidden_options || []).filter((x) => x !== opt);
    if (req.visible === false) hidden.push(opt);
    sc.hidden_options = hidden;
    scenesTouched = true;
  }

  // 场景排序(2026-10-13 需求): 前端显示顺序 = scene_list 数组顺序 — 上移/下移相邻交换。
  // 首页「前 5 进主宫格 / 其余进更多场景折叠区」, 广场 chips / 发布页 / 接单配置同源跟随(均读数组序)。
  if (event.scene_reorder) {
    const req = event.scene_reorder;
    const sc = scenes.find((s) => s.code === String(req.scene || '').trim().toUpperCase());
    if (!sc) return fail('config_scene_not_found', '场景不存在: ' + req.scene);
    if (req.direction !== 'up' && req.direction !== 'down') return fail('config_bad_direction', 'direction 仅支持 up/down');
    if (!moveInArray(scenes, scenes.indexOf(sc), req.direction)) return fail('config_reorder_noop', '已在该方向边界, 无法移动');
    scenesTouched = true;
  }

  // 服务项(子场景)排序(同上): 顺序 = options 数组顺序(发布页服务内容选择窗/前端展示同源)
  if (event.scene_option_reorder) {
    const req = event.scene_option_reorder;
    const sc = scenes.find((s) => s.code === String(req.scene || '').trim().toUpperCase());
    if (!sc) return fail('config_scene_not_found', '场景不存在: ' + req.scene);
    const opt = String(req.option || '').trim();
    const oi = (sc.options || []).indexOf(opt);
    if (oi < 0) return fail('config_option_not_found', '服务项不存在: ' + opt);
    if (req.direction !== 'up' && req.direction !== 'down') return fail('config_bad_direction', 'direction 仅支持 up/down');
    if (!moveInArray(sc.options, oi, req.direction)) return fail('config_reorder_noop', '已在该方向边界, 无法移动');
    scenesTouched = true;
  }

  if (scenesTouched) { before.scene_list = config.scene_list || []; patch.scene_list = scenes; }

  if (event.scene_add) {
    const req = event.scene_add;
    const code = String(req.code || '').trim().toUpperCase();
    const name = String(req.name || '').trim();
    if (!code || !/^W\d{1,3}$/.test(code)) return fail('config_bad_scene_code', '场景编码须为 W + 1-3 位数字(如 W12)');
    if (!name || name.length > 12) return fail('config_bad_scene_name', '场景名称须为 1-12 字');
    if (scenes.find((s) => s.code === code)) return fail('config_scene_exists', '场景编码已存在: ' + code);
    const newScene = {
      code, name,
      options: (req.options || []).map((o) => String(o).trim()).filter(Boolean).slice(0, 8),
      disclaimer_type: String(req.disclaimer_type || 'general_disclaimer').trim(),
      builtin: false,
      visible: true,
      hidden_options: [],
      created_at: now
    };
    scenes.push(newScene);
    before.scene_list = config.scene_list || [];
    patch.scene_list = scenes;
    scenesTouched = true;
  }

  if (event.scene_delete) {
    const code = String(event.scene_delete || '').trim().toUpperCase();
    const idx = scenes.findIndex((s) => s.code === code);
    if (idx < 0) return fail('config_scene_not_found', '场景不存在: ' + code);
    if (scenes[idx].builtin) return fail('config_scene_builtin', `内置场景 ${code} 不可删除, 仅可修改服务项`);
    if (scenes[idx].options && scenes[idx].options.length > 0) {
      return fail('config_scene_has_options', `场景 ${code} 还有服务项, 请先清空服务项再删除`);
    }
    scenes.splice(idx, 1);
    before.scene_list = config.scene_list || [];
    patch.scene_list = scenes;
    scenesTouched = true;
  }

  if (event.scene_migrate_builtin) {
    let touched = 0;
    before.scene_list = config.scene_list || [];
    scenes.forEach((s) => { if (s.builtin !== true) { s.builtin = true; touched++; } });
    if (touched > 0) {
      patch.scene_list = scenes;
      scenesTouched = true;
      logEvent('P2', 'scene_migrate_builtin', openid, { count: touched });
    }
  }

  let templates = (config.system_templates || []).slice();
  let tplTouched = false;
  if (event.template_add) {
    const text = String(event.template_add).trim();
    if (!text || text.length > 30) return fail('config_bad_template', '模板文案须为 1-30 字');
    const maxNum = templates.reduce((m, t) => {
      const n = parseInt(String(t.id || '').replace(/^T/, ''), 10);
      return Number.isInteger(n) && n > m ? n : m;
    }, 0);
    templates.push({ id: 'T' + (maxNum + 1), text });
    tplTouched = true;
  }
  if (event.template_remove) {
    const id = String(event.template_remove).trim();
    const next = templates.filter((t) => t.id !== id);
    if (next.length !== templates.length) { templates = next; tplTouched = true; }
  }
  if (tplTouched) { before.system_templates = config.system_templates || []; patch.system_templates = templates; }

  const legalFields = [
    ['legal_disclaimer_text', 0, 8000],
    ['legal_service_agreement', 0, 20000],
    ['legal_privacy_policy', 0, 20000],
    ['legal_aa_promise', 0, 8000],
    ['legal_pet_authorization', 0, 8000]
  ];
  for (const [f, lo, hi] of legalFields) {
    if (event[f] !== undefined) {
      const v = String(event[f]);
      if (v.length < lo || v.length > hi) return fail('config_bad_' + f, `${f} 长度须为 ${lo}-${hi}`);
      touch(f, v);
    }
  }
  if (event.legal_scene_disclaimers !== undefined) {
    if (typeof event.legal_scene_disclaimers !== 'object' || Array.isArray(event.legal_scene_disclaimers)) {
      return fail('config_bad_scene_disclaimers', 'legal_scene_disclaimers 须为 {scene_code: text} 对象');
    }
    const next = {};
    for (const [code, text] of Object.entries(event.legal_scene_disclaimers)) {
      const t = String(text || '');
      if (t.length > 4000) return fail('config_bad_scene_disclaimer_' + code, `${code} 免责声明不得超过 4000 字`);
      if (t) next[code] = t;
    }
    before.legal_scene_disclaimers = config.legal_scene_disclaimers || {};
    patch.legal_scene_disclaimers = next;
  }
  // 理由文案特例(2026-11-11): reason_labels_extend/modify 为 [{k,t}] 数组; key 限内置白名单, 文案 2-10 字; 复用 config_history 留痕
  // 2026-11-11 评审修订: 选项可后台增删(数组按提交内容整体覆盖, 子集合法), 两通道放开 location_change(服务端加时/改期 normalizeReasonType 本就接受); 非空校验保留(至少 1 项, UI 侧同步禁用删光)
  const _REASON_LABEL_KEYS = {
    reason_labels_extend: ['time_conflict', 'location_change', 'content_adjust', 'other'],
    reason_labels_modify: ['time_conflict', 'location_change', 'other'],
    // S2 变更通道(2026-11-11 补): 改地点/改内容理由, 服务端 action_change_s2.js:123 走同一 normalizeReasonType(方案A 已放行自由文案)
    reason_labels_change_location: ['location_change', 'time_conflict', 'other'],
    reason_labels_change_content: ['content_adjust', 'time_conflict', 'other']
  };
  for (const f of Object.keys(_REASON_LABEL_KEYS)) {
    if (event[f] === undefined) continue;
    if (!Array.isArray(event[f]) || !event[f].length) return fail('config_bad_' + f, `${f} 须为非空 [{k,t}] 数组`);
    const seen = new Set();
    const next = [];
    for (const it of event[f]) {
      if (!it || typeof it !== 'object') return fail('config_bad_' + f, `${f} 元素须为 {k,t} 对象`);
      const k = String(it.k || '');
      const t = String(it.t || '').trim();
      // 2026-11-11 方案A: 白名单 key 或自由文案(k===t, 2-10 字)均放行, 支持管理者自主输入理由
      const isFreeText = (k === t && t.length >= 2 && t.length <= 10);
      if (_REASON_LABEL_KEYS[f].indexOf(k) < 0 && !isFreeText) return fail('config_bad_' + f + '_key', `${f} 不允许的 key: ${k || '(空)'}`);
      if (t.length < 2 || t.length > 10) return fail('config_bad_' + f + '_len', `${f} 的「${k}」文案长度须为 2-10 字`);
      if (seen.has(k)) return fail('config_bad_' + f + '_dup', `${f} 存在重复 key: ${k}`);
      seen.add(k);
      next.push({ k, t });
    }
    before[f] = config[f] || [];
    patch[f] = next;
  }
  // 爽约理由特例(2026-11-11): reason_labels_noshow 为中文字符串数组(服务端 reason_type 原文入库, 不用 {k,t}); 每项 2-20 字(对齐 action_dispute.js slice(0,20)), 非空去重; 复用 config_history 留痕
  if (event.reason_labels_noshow !== undefined) {
    if (!Array.isArray(event.reason_labels_noshow) || !event.reason_labels_noshow.length) return fail('config_bad_reason_labels_noshow', 'reason_labels_noshow 须为非空字符串数组');
    const seenNs = new Set();
    const nextNs = [];
    for (const it of event.reason_labels_noshow) {
      const s = String(it || '').trim();
      if (!s) return fail('config_bad_reason_labels_noshow', 'reason_labels_noshow 不允许空项');
      if (s.length < 2 || s.length > 20) return fail('config_bad_reason_labels_noshow_len', 'reason_labels_noshow 文案长度须为 2-20 字');
      if (seenNs.has(s)) return fail('config_bad_reason_labels_noshow_dup', `reason_labels_noshow 存在重复项: ${s}`);
      seenNs.add(s);
      nextNs.push(s);
    }
    before.reason_labels_noshow = config.reason_labels_noshow || [];
    patch.reason_labels_noshow = nextNs;
  }

  const changed = Object.keys(patch).filter((k) => k !== 'updated_at');
  if (!changed.length) return fail('config_no_change', '没有需要修改的字段');
  await col('admin_config').where({ _id: 'global' }).update({ data: patch });
  // 2026-12-14: 写成功即失效 admin-action 进程内配置缓存(否则后台立即回读拿到写前快照 → 开关弹回)
  if (typeof invalidateConfigCache === 'function') invalidateConfigCache();
  const reason = event.reason !== undefined ? String(event.reason).trim().slice(0, 100) : '';
  // 审计日志同样须掩码敏感字段(含嵌套 secret), 避免明文落入 platform_event
  const _SENSITIVE_RE = /key|secret|token/i;
  const _deepMask = (v) => {
    if (v && typeof v === 'object' && !Array.isArray(v)) {
      const o = {}; for (const [kk, vv] of Object.entries(v)) o[kk] = _SENSITIVE_RE.test(kk) ? '***' : _deepMask(vv); return o;
    }
    if (Array.isArray(v)) return v.map(_deepMask);
    return v;
  };
  const eventPayload = { before: _deepMask(before), after: _deepMask(patch) };
  if (reason) eventPayload.reason = reason;
  await logEvent('P2', 'config_change', openid, eventPayload);
  try {
    await db.createCollection('config_history').catch(() => {});
    const snapshot = { keys: changed, before: {}, after: {}, reason, operator: operatorAccount || openid || '', at: now };
    changed.forEach((k) => {
      snapshot.before[k] = _SENSITIVE_RE.test(k) ? '***' : _deepMask(before[k]);
      snapshot.after[k] = _SENSITIVE_RE.test(k) ? '***' : _deepMask(patch[k]);
    });
    await col('config_history').add({ data: { ...snapshot, created_at: now, updated_at: now, is_deleted: false } });
    const cnt = await col('config_history').where({ is_deleted: _.neq(true) }).count();
    if ((cnt.total || 0) > 100) {
      const extra = await col('config_history').where({ is_deleted: _.neq(true) }).orderBy('created_at', 'asc').limit((cnt.total || 0) - 100).get();
      await Promise.allSettled((extra.data || []).map((d) => col('config_history').doc(d._id).remove()));
    }
  } catch (e) { log.d(`config_history write fail: ${e.message}`); }
  return ok({ updated: changed });
}

module.exports = { config_set };
