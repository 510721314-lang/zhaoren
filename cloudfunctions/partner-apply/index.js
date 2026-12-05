// @VERIFIED 2026-10-13 已真机验证：耍伴入驻申请+审核中(pending_review)可维护资料+驳回后 profile_submit_at=0 立即重提（依据：project_memory L23-25, L128）
// 对应 PRD 章节：3.10 耍伴工作台 / 5.1 B端后台RBAC / 9.1 信用分扣除与冻结规则
// partner-apply 耍伴入驻 · 身份取自 getWXContext().OPENID
// 1 个 action: apply
const cloud = require('wx-server-sdk');
cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });
const db = cloud.database();
const _ = db.command;
const col = (n) => db.collection(n);
const log = require('./logger');
// D2-3 防漂移抽取: 规范源 _shared/take_rules.js(修改后跑 sync-take-rules.ps1 同步各函数)
const { suspendLeftDays } = require('./take_rules');
// 证书门禁(2026-10-26 S2): 规范源 _shared/cert_state.js(修改后跑 sync-cert-state.ps1 同步各函数)
// cert_gate_enabled=false(默认) 走旧 exam_scores.W1>=80; true 走场景证书 requireCertForApply
const { readCertConfig, requireCertForApply, loadCerts } = require('./cert_state');

// 场景白名单: 从 admin_config.scene_list 动态读取(SSOT), 兜底 5 场景
const SCENE_CODES_FALLBACK = ['W1', 'W2', 'W8', 'W10', 'W11'];
let _sceneCodesCache = null;
async function getSceneCodes() {
  if (_sceneCodesCache) return _sceneCodesCache;
  try {
    const r = await col('admin_config').doc('global').get();
    const cfg = r.data;
    const list = (cfg && Array.isArray(cfg.scene_list) && cfg.scene_list.length > 0)
      ? cfg.scene_list.map((s) => s.code).filter(Boolean)
      : SCENE_CODES_FALLBACK;
    _sceneCodesCache = list;
    return list;
  } catch (e) {
    _sceneCodesCache = SCENE_CODES_FALLBACK;
    return SCENE_CODES_FALLBACK;
  }
}

async function getConfig() {
  try {
    const r = await col('admin_config').doc('global').get();
    if (r.data) return r.data;   // doc().get() 返回单个对象(非数组)
  } catch (e) {}
  return { rate_min_fen: 3000, rate_max_fen: 10000, min_credit_take_order: 600, auto_approve_partner: false };
}

async function getUser(openid) {
  const r = await col('user_account').where({ openid }).limit(1).get();
  return (r.data && r.data[0]) || null;
}

async function getPartnerProfile(openid) {
  const r = await col('partner_profile').where({ openid, is_deleted: false }).limit(1).get();
  return (r.data && r.data[0]) || null;
}

// 当前有考试的科目(code) + 标题, 仅证书门禁开闸时读取; 读失败回退 base/W1
async function getExamMeta() {
  try {
    const r = await col('exam_bank').where({ is_deleted: _.neq(true), enabled: true }).limit(100).get();
    const docs = (r.data || []).filter((d) => d && d.code);
    if (docs.length > 0) {
      const subjects = [];
      const titles = {};
      for (const d of docs) {
        subjects.push(d.code);
        titles[d.code] = d.title || d.code;
      }
      return { subjects, titles };
    }
  } catch (e) { /* 读失败走兜底 */ }
  return { subjects: ['base', 'W1'], titles: {} };
}

async function hasEmergencyContact(openid) {
  const r = await col('emergency_contact').where({ openid, is_deleted: false }).limit(1).get();
  return r.data && r.data.length > 0;
}

exports.main = async (event, context) => {
  const wxCtx = cloud.getWXContext();
    const { resolveOpenid } = require('./openid');
  const openid = await resolveOpenid(cloud, event);
  if (!openid) return { ok: false, code: 'apply_no_openid', msg: '未获取到登录身份' };

  const { action } = event;
  log.d(`partner-apply action=${action} openid=${openid}`);

  if (action === 'debug_profile') {
    const r = await col('partner_profile').where({ openid, is_deleted: false }).limit(1).get();
    const profile = (r.data && r.data[0]) || null;   // where().get() 返回数组
    return { ok: true, data: { openid, profile } };
  }

  if (action !== 'apply') return { ok: false, code: 'apply_unknown_action', msg: '未知动作' };

  const { accept_scenes, scene_rates } = event;

  // ── 校验场景:非空 + 白名单(动态从 admin_config.scene_list 读取) ──
  if (!Array.isArray(accept_scenes) || accept_scenes.length === 0) {
    return { ok: false, code: 'apply_scenes_empty', msg: '请至少选择一个接单场景' };
  }
  const sceneCodes = await getSceneCodes();
  for (const s of accept_scenes) {
    if (sceneCodes.indexOf(s) < 0) {
      return { ok: false, code: 'apply_scene_invalid', msg: `场景 ${s} 不在白名单` };
    }
  }

  // ── 预取配置 + 服务端档案(P0, 2026-10-26): 考试分数只认服务端 partner_profile.exam_scores ──
  // 客户端 event.exam_scores 一律忽略, 防止伪造分数/重提交时清空档案分数(R10)
  const config = await getConfig();
  const profile = await getPartnerProfile(openid);
  const certCfg = readCertConfig(config);

  // ── W1 就医陪诊专项考核 / 场景证书门禁 ──
  // 门禁关(默认): 逐字保留旧口径 exam_scores.W1 >= 80
  // 门禁开: 按场景证书校验(apply 只校场景证书; 证书发放已按 pass_line=100 把住 80→100)
  if (certCfg.enabled) {
    const meta = await getExamMeta();
    const certs = await loadCerts(col, openid);
    const gate = requireCertForApply(profile, accept_scenes, {
      certs, examSubjects: meta.subjects, titles: meta.titles
    });
    if (gate.locked) return { ok: false, code: gate.code, msg: gate.msg };
  } else if (accept_scenes.indexOf('W1') >= 0) {
    const score = Number(profile && profile.exam_scores && profile.exam_scores.W1);
    if (!score || score < 80) {
      return { ok: false, code: 'apply_w1_exam_failed', msg: '就医陪诊场景需通过国标专项考核(>=80分)' };
    }
  }

  // ── 校验每个场景的时薪 ──
  // scene_rates: { W1: 5000, W2: 3000, ... } 分单位
  if (!scene_rates || typeof scene_rates !== 'object') {
    return { ok: false, code: 'apply_rates_empty', msg: '请为每个场景设置时薪' };
  }
  const rateMin = config.rate_min_fen || 3000;
  const rateMax = config.rate_max_fen || 10000;
  // scene_rates 的 keys 必须与 accept_scenes 一一对应
  const rateKeys = Object.keys(scene_rates);
  for (const s of accept_scenes) {
    if (rateKeys.indexOf(s) < 0) {
      return { ok: false, code: 'apply_rate_missing', msg: `请为场景 ${s} 设置时薪` };
    }
    const r = Number(scene_rates[s]);
    if (!r || r < rateMin || r > rateMax) {
      return { ok: false, code: 'apply_rate_range', msg: `场景 ${s} 时薪需在 30-100 元/小时之间` };
    }
  }
  // 不允许多余的 key
  for (const k of rateKeys) {
    if (accept_scenes.indexOf(k) < 0) {
      return { ok: false, code: 'apply_rate_extra', msg: `场景 ${k} 未勾选但设置了时薪` };
    }
  }

  // ── 取用户 ──
  const user = await getUser(openid);
  if (!user) return { ok: false, code: 'apply_no_user', msg: '用户不存在,请先登录' };
  if (!user.is_realname_done) {
    return { ok: false, code: 'apply_not_realname', msg: '请先完成实名认证' };
  }
  const hasEC = await hasEmergencyContact(openid);
  if (!hasEC) {
    return { ok: false, code: 'apply_no_emergency', msg: '请先填写紧急联系人' };
  }
  // 0 是合法触底分, 不得被 || 800 当成缺省回退
  if ((user.user_credit_score == null ? 800 : Number(user.user_credit_score)) < (config.min_credit_take_order || 600)) {
    return { ok: false, code: 'apply_credit_low', msg: '信用分低于接单门槛,暂不能成为耍伴' };
  }
  if (user.status === 'frozen') {
    return { ok: false, code: 'apply_frozen', msg: '账号已被冻结,不可申请' };
  }
  if (user.status === 'banned') {
    return { ok: false, code: 'apply_banned', msg: '账号已封禁,请联系客服' };
  }
  if (user.status === 'closed') {
    return { ok: false, code: 'apply_closed', msg: '账号已注销' };
  }
  // 断链②修复(第三批爽约): 停用中拦截「新申请」; 到期/缺 suspend_until 视为已恢复按 normal 放行
  const suspendDays = suspendLeftDays(user);
  if (suspendDays > 0) {
    return { ok: false, code: 'apply_suspended', msg: `账号停用中,${suspendDays}天后自动恢复` };
  }

  // ── upsert partner_profile ──
  const now = Date.now();
  // 审核红线: 仅 auto_approve_partner === true 自动通过; prod 环境强制禁用自动通过(防运营误开跳过审核, 缺省按 prod); 已 approved 的档案重提交保留资格
  const isProd = String(config.env || 'prod') === 'prod';
  let status = (config.auto_approve_partner === true && !isProd) ? 'approved' : 'pending_review';
  const profileData = {
    openid,
    nickname: user.nickname || '微信用户',
    avatar: user.avatar || '',
    accept_scenes,
    scene_rates,
    exam_scores: {},
    city: ['成都'],
    accept_switch: true,
    status,
    applied_at: now,
    updated_at: now,
    is_deleted: false
  };

  try {
    if (profile) {
      // 已审核通过的耍伴保留 approved; 其余状态按自动开关决定
      if (profile.status === 'approved') status = 'approved';
      // 已是耍伴:仅更新可改字段; exam_scores 只由考试判分写回, 此处绝不覆盖/清空(R10)
      await col('partner_profile').doc(profile._id).update({ data: {
        accept_scenes, scene_rates, city: ['成都'], status,
        updated_at: now
      }});
      log.d(`partner profile updated: ${openid}`);
    } else {
      await col('partner_profile').add({ data: profileData });
      log.d(`partner profile created: ${openid}`);
    }

    // 仅审核通过才给用户 roles 增加 partner(pending_review 不授予, 防身份分流越权)
    if (status === 'approved') {
      const roles = Array.isArray(user.roles) ? user.roles.slice() : ['user'];
      if (roles.indexOf('partner') < 0) roles.push('partner');
      await col('user_account').where({ openid }).update({ data: { roles, updated_at: now } });
    }

    // pending 时写 platform_event(P2)
    if (status === 'pending_review') {
      await col('platform_event').add({ data: {
        level: 'P2', type: 'partner_review', openid,
        payload: { accept_scenes, scene_rates },
        created_at: now, updated_at: now, is_deleted: false
      }});
      log.d(`partner review event created: ${openid}`);
    }

    return {
      ok: true,
      data: {
        openid, status,
        accept_scenes, scene_rates, city: ['成都'],
        auto_approved: status === 'approved'
      }
    };
  } catch (e) {
    log.d(`partner apply fail: ${e.message}`);
    return { ok: false, code: 'apply_db_fail', msg: '申请提交失败' };
  }
};
