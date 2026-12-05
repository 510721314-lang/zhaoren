// action_config.js — 从 index.js 物理抽出, 行为逐字不变; 共享符号经 ctx 注入, 禁 require('./index')
// 订阅消息授权状态机(2026-11-02 方案A): 规范源 _shared/sub_msg.js, 修改后跑 sync-sub-msg.ps1
const { authorizePatch, revokePatch, withKey } = require('./sub_msg');

    // 0. 申请成为耍伴 (upsert partner_profile)
    //    审核红线: 仅 admin_config.auto_approve_partner === true 时自动开通;
    //    否则新申请/被拒记录一律 pending_review, 且不授予 partner role, 由管理员 review 放行
async function applyAction(ctx) {
  const { event, openid, clientIp, device, db, col, log, writeAudit, suspendLeftDays, getSceneCodes, getExamBank, sanitizeHomeLocation, getConfig } = ctx;
      const config = await getConfig();
      const autoApprove = config.auto_approve_partner === true;
      const uaCol = col('user_account');
      const ua = await uaCol.where({ openid }).limit(1).get();
      if (!ua.data.length) return { ok: false, code: 'pa_no_user', msg: '请先登录' };
      // 断链②修复(第三批爽约): 停用中拦截「新申请」(前端「成为耍伴」实际走本入口);
      // 到期/缺 suspend_until 视为已恢复按 normal 放行
      const applySuspendDays = suspendLeftDays(ua.data[0]);
      if (applySuspendDays > 0) {
        return { ok: false, code: 'pa_suspended', msg: `账号停用中,${applySuspendDays}天后自动恢复` };
      }

      // 加 partner role(仅审核通过后; pending_review 不授予)
      const curRoles = ua.data[0].roles || [];

      // upsert partner_profile
      // 注意: 早期版本 add 漏写 is_deleted 且重复提交可能产生多条文档,
      // 这里宽查(不带 is_deleted)并治愈该 openid 下全部文档, 避免严格守卫 limit(1) 漏读
      const ppCol = col('partner_profile');
      const now = Date.now();
      const existing = await ppCol.where({ openid }).limit(100).get();
      // 动态拿活跃场景列表(SSOT: admin_config.scene_list)
      const sceneCodes = await getSceneCodes();
      const scenes = Array.isArray(event.accept_scenes) && event.accept_scenes.length
        ? event.accept_scenes
        : (curRoles.includes('partner') && existing.data.length ? existing.data[0].accept_scenes || [] : [sceneCodes[0] || 'W1']);

      // 日常位置(注册时 chooseLocation 选点); 未传/非法则保留旧值, 不强制阻断老客户端
      const homeLocation = sanitizeHomeLocation(event.home_location);

      // 补全场景考核分: 非 W1 场景默认 100, W1(就医陪诊) 强制默认 0 防止架空国标考核
      // W1 开通线口径统一(2026-10-07 P6 小修): 与接单/考试同源 → exam_bank.pass_line(兜底 100)
      const defaultExam = sceneCodes.reduce((a, c) => { a[c] = c === 'W1' ? 0 : 100; return a; }, {});
      const w1Bank = (await getExamBank()).W1 || {};
      const w1PassLine = Number(w1Bank.pass_line) || 100;

      // 若显式传了 W1 分数, 按 exam_bank.pass_line 校验(与 order-create 接单校验同口径)
      if (event.exam_scores && Number(event.exam_scores.W1)) {
        if (Number(event.exam_scores.W1) < w1PassLine) {
          return { ok: false, code: 'pa_w1_exam_failed', msg: `就医陪诊场景需通过国标专项考核(>=${w1PassLine}分)` };
        }
        defaultExam.W1 = Number(event.exam_scores.W1);
      }

      // 已是 approved 的历史档案重走申请时保留资格(只更新场景); 其余一律按自动开关决定
      const wasApproved = existing.data.some(p => p.status === 'approved');
      const finalApproved = wasApproved || autoApprove;
      const finalStatus = finalApproved ? 'approved' : 'pending_review';

      let profileId = '';
      if (existing.data.length) {
        for (const p of existing.data) {
          // 重走申请=重新开通: 补全所有守卫依赖字段(status/is_deleted/accept_switch)
          const patch = {
            accept_scenes: scenes,
            status: p.status === 'approved' ? 'approved' : finalStatus,
            is_deleted: false,
            updated_at: now
          };
          if (p.accept_switch === undefined) patch.accept_switch = true;
          if (p.credit_score === undefined) patch.credit_score = 800;
          if (defaultExam && !p.exam_scores) patch.exam_scores = defaultExam;
          if (homeLocation) patch.home_location = homeLocation;
          profileId = p._id;
          await ppCol.doc(p._id).update({ data: patch });
        }
      } else {
        const doc = {
          openid,
          nick_name: ua.data[0].nick_name || '新耍伴',
          accept_scenes: scenes,
          status: finalStatus,
          accept_switch: true,
          credit_score: 800,
          order_count: 0,
          income_total_fen: 0,
          is_deleted: false,
          created_at: now,
          updated_at: now
        };
        if (defaultExam) doc.exam_scores = defaultExam;
        if (homeLocation) doc.home_location = homeLocation;
        const addRes = await ppCol.add({ data: doc });
        profileId = (addRes && addRes._id) || '';
      }

      // 仅最终审核通过才授予 partner role; 待审核不污染身份分流
      let roles = curRoles;
      if (finalApproved && !curRoles.includes('partner')) {
        roles = [...curRoles, 'partner'];
        await uaCol.doc(ua.data[0]._id).update({ data: { roles, updated_at: now } });
      }

      log.d(`partner apply: ${openid} scenes=${scenes} docs=${existing.data.length} status=${finalStatus}`);
      await writeAudit(db, log, {
        openid, role: 'partner', category: 'account', action: 'partner_apply',
        target_type: 'partner_profile', target_id: profileId,
        detail: { profile_id: profileId, scenes_count: scenes.length, status: finalStatus },
        result: 'ok', client_ip: clientIp, device
      });
      return {
        ok: true,
        data: {
          roles: [...new Set(roles)],
          accept_scenes: scenes,
          status: finalStatus,
          pending_review: !finalApproved
        }
      };
}

    // 0. 入驻草稿初始化(P2-10-a 批3a, 2026-10-23 用户批准): 八步入驻链先落 draft 档案;
    //    partner 角色与 pending_review 仍在 apply 时授予/切换, draft 不参与任何接单判定
    //    幂等: 已有任意状态档案原样返回, 绝不把 approved/pending_review 降级为 draft
async function initDraftAction(ctx) {
  const { openid, clientIp, device, db, col, log, writeAudit, suspendLeftDays } = ctx;
      const ua = await col('user_account').where({ openid }).limit(1).get().catch(() => ({ data: [] }));
      const u = (ua.data && ua.data[0]) || null;
      if (!u) return { ok: false, code: 'pa_no_user', msg: '请先登录' };
      const applySuspendDays = suspendLeftDays(u);
      if (applySuspendDays > 0) {
        return { ok: false, code: 'pa_suspended', msg: `账号停用中,${applySuspendDays}天后自动恢复` };
      }

      const ppCol = col('partner_profile');
      // 宽查(不带 is_deleted, 与 apply 同口径): 早期文档可能漏写 is_deleted
      const existing = await ppCol.where({ openid }).limit(100).get().catch(() => ({ data: [] }));
      if (existing.data && existing.data.length) {
        const rank = (s) => (s === 'approved' ? 0 : s === 'pending_review' ? 1 : s === 'draft' ? 2 : 3);
        const best = existing.data.slice().sort((a, b) => rank(a.status) - rank(b.status))[0];
        return { ok: true, data: { existed: true, profile_id: best._id, status: best.status } };
      }

      const now = Date.now();
      const addR = await ppCol.add({ data: {
        openid,
        nick_name: u.nick_name || '新耍伴',
        accept_scenes: [],
        status: 'draft',
        accept_switch: true,
        credit_score: 800,
        order_count: 0,
        income_total_fen: 0,
        is_deleted: false,
        created_at: now,
        updated_at: now
      } });
      log.d(`partner draft init: ${openid} id=${addR._id}`);
      await writeAudit(db, log, {
        openid, role: 'user', category: 'account', action: 'partner_draft_init',
        target_type: 'partner_profile', target_id: addR._id,
        detail: { profile_id: addR._id, status: 'draft' },
        result: 'ok', client_ip: clientIp, device
      });
      return { ok: true, data: { existed: false, profile_id: addR._id, status: 'draft' } };
}

    // 1. 接单开关切换
async function setSwitchAction(ctx) {
  const { event, openid, clientIp, device, db, col, log, writeAudit, getProfile, hasBusyOrder } = ctx;
      const profile = await getProfile(openid);
      if (!profile) return { ok: false, code: 'pa_no_profile', msg: '你还不是耍伴' };
      // 批3a: draft(八步入驻链草稿)允许预配置接单开关; pending_review 维持原拒绝口径(不放宽)
      if (profile.status !== 'approved' && profile.status !== 'draft') {
        return { ok: false, code: 'pa_not_approved', msg: '耍伴资料未审核通过' };
      }

      // 关闭时检查进行中订单
      const newSwitch = event.accept_switch === false || event.accept_switch === 'false' ? false : true;
      if (!newSwitch) {
        const busy = await hasBusyOrder(openid);
        if (busy) return { ok: false, code: 'pa_busy_order', msg: '有进行中订单,不可关闭接单' };
      }

      await col('partner_profile').doc(profile._id).update({ data: {
        accept_switch: newSwitch, updated_at: Date.now()
      }});
      log.d(`partner switch -> ${newSwitch}: ${openid}`);
      await writeAudit(db, log, {
        openid, role: 'partner', category: 'business', action: 'partner_switch',
        target_type: 'partner_profile', target_id: profile._id,
        detail: { accept_switch: newSwitch },
        result: 'ok', client_ip: clientIp, device
      });
      return { ok: true, data: { accept_switch: newSwitch } };
}

    // 2. 修改时薪与场景
async function updateConfigAction(ctx) {
  const { event, openid, clientIp, device, db, _, col, log, writeAudit, getSceneCodes, sanitizeHomeLocation, sanitizeWeeklySlots, getConfig, getProfile } = ctx;
      const profile = await getProfile(openid);
      if (!profile) return { ok: false, code: 'pa_no_profile', msg: '你还不是耍伴' };
      // 批3a: draft 允许预配置时薪/场景/时段; pending_review 维持原拒绝口径(不放宽)
      if (profile.status !== 'approved' && profile.status !== 'draft') {
        return { ok: false, code: 'pa_not_approved', msg: '耍伴资料未审核通过' };
      }

      const config = await getConfig();
      const update = { updated_at: Date.now() };
      // 0 是合法下限(不能用 || 兜底, 否则 admin 配置 0 会被误当成缺省 3000)
      const _rmn = Number(config.rate_min_fen);
      const _rmx = Number(config.rate_max_fen);
      const rateMin = Number.isFinite(_rmn) ? _rmn : 3000;
      const rateMax = Number.isFinite(_rmx) ? _rmx : 10000;
      // 场景时薪硬上限(分/小时): 仅防溢出与脏数据, 不构成业务边界 —— 场景时薪由耍伴前端自主设定(产品拍板 2026-09-23)
      const RATE_FEN_HARD_MAX = 9999900; // = 99999 元/时

      // 日常位置更新: 显式 null 清除, 传对象则校验后覆盖
      if (event.home_location !== undefined) {
        if (event.home_location === null) {
          update.home_location = _.remove();
        } else {
          const hl = sanitizeHomeLocation(event.home_location);
          if (!hl) return { ok: false, code: 'pa_bad_location', msg: '日常位置无效' };
          update.home_location = hl;
        }
      }

      // 最大接单距离(公里, 3-50): 广场展示过滤 + 接单校验取 min(本值, 平台上限 take_distance_max_km)
      if (event.max_distance_km !== undefined) {
        const md = parseInt(event.max_distance_km, 10);
        if (!Number.isInteger(md) || md < 3 || md > 50) {
          return { ok: false, code: 'pa_bad_max_distance', msg: '最大接单距离须为 3-50 公里的整数' };
        }
        update.max_distance_km = md;
      }

      // 场景校验
      let newScenes = profile.accept_scenes || [];
      if (Array.isArray(event.accept_scenes)) {
        if (event.accept_scenes.length === 0) {
          return { ok: false, code: 'pa_scenes_empty', msg: '请至少选择一个接单场景' };
        }
        const sceneCodes = await getSceneCodes();
        for (const s of event.accept_scenes) {
          if (sceneCodes.indexOf(s) < 0) {
            return { ok: false, code: 'pa_scene_invalid', msg: `场景 ${s} 不在白名单` };
          }
        }
        newScenes = event.accept_scenes;
        update.accept_scenes = newScenes;
      }

      // 各场景时薪(scene_rates: { W1: 5000, ... } 分单位)
      // 耍伴端逐场景输入(元/小时); 传入值非法时回落「原有效值 → 平台默认时薪」, 不硬拒(防脏数据/旧客户端)
      const sceneDefaultRate = config.scene_default_rate_fen || 5000;
      const oldRates = profile.scene_rates || {};
      if (event.scene_rates && typeof event.scene_rates === 'object') {
        const rateKeys = Object.keys(event.scene_rates);
        // 不允许多余 key
        for (const k of rateKeys) {
          if (newScenes.indexOf(k) < 0) {
            return { ok: false, code: 'pa_rate_extra', msg: `场景 ${k} 未勾选但设置了时薪` };
          }
        }
        // 为每个选中场景确定时薪: 传入值合法则用, 否则回退原值, 再否则平台默认
        // (场景时薪自主设定: 仅要求正整数分, 不按平台 rateMin/rateMax 卡边界)
        const mergedRates = {};
        for (const s of newScenes) {
          let r = rateKeys.indexOf(s) >= 0 ? Number(event.scene_rates[s]) : NaN;
          if (!r || !Number.isInteger(r) || r < 100 || r > RATE_FEN_HARD_MAX) {
            const old = Number(oldRates[s]);
            r = (old && Number.isInteger(old) && old >= 100 && old <= RATE_FEN_HARD_MAX) ? old : sceneDefaultRate;
          }
          mergedRates[s] = r;
        }
        update.scene_rates = mergedRates;
      } else if (update.accept_scenes) {
        // 只改场景未带时薪: 为新场景补默认时薪, 已有场景保留原值
        const mergedRates = {};
        for (const s of newScenes) {
          const old = Number(oldRates[s]);
          mergedRates[s] = (old && Number.isInteger(old) && old >= 100 && old <= RATE_FEN_HARD_MAX) ? old : sceneDefaultRate;
        }
        update.scene_rates = mergedRates;
      }

      // 每周接单时段(结构化分钟数; 服务端 order-create 按"服务时间必须落在启用时段内"校验)
      if (event.weekly_slots !== undefined) {
        if (event.weekly_slots === null) {
          update.weekly_slots = _.remove();
        } else {
          const slots = sanitizeWeeklySlots(event.weekly_slots);
          if (!slots) {
            return { ok: false, code: 'pa_bad_slots', msg: '接单时段格式不正确(每天需 0-1440 的整数分钟, 起止不能相同)' };
          }
          update.weekly_slots = slots;
        }
      }

      // 接单价格区间(分/小时; null=清除=不限); 边界复用上方 rateMin/rateMax(0 合法)
      const priceLo = rateMin;
      const priceHi = rateMax;
      const hasMin = event.accept_rate_min_fen !== undefined;
      const hasMax = event.accept_rate_max_fen !== undefined;
      if (hasMin || hasMax) {
        const norm = (v) => (v === null ? null : Number(v));
        const curMin = profile.accept_rate_min_fen === undefined ? null : profile.accept_rate_min_fen;
        const curMax = profile.accept_rate_max_fen === undefined ? null : profile.accept_rate_max_fen;
        const nextMin = hasMin ? norm(event.accept_rate_min_fen) : curMin;
        const nextMax = hasMax ? norm(event.accept_rate_max_fen) : curMax;
        if (nextMin !== null && (!Number.isInteger(nextMin) || nextMin < priceLo || nextMin > priceHi)) {
          return { ok: false, code: 'pa_price_min_range', msg: `最低单价需在 ${priceLo / 100}-${priceHi / 100} 元/小时之间` };
        }
        if (nextMax !== null && (!Number.isInteger(nextMax) || nextMax < priceLo || nextMax > priceHi)) {
          return { ok: false, code: 'pa_price_max_range', msg: `最高单价需在 ${priceLo / 100}-${priceHi / 100} 元/小时之间` };
        }
        if (nextMin !== null && nextMax !== null && nextMin > nextMax) {
          return { ok: false, code: 'pa_price_cross', msg: '最低单价不能高于最高单价' };
        }
        if (hasMin) update.accept_rate_min_fen = nextMin === null ? _.remove() : nextMin;
        if (hasMax) update.accept_rate_max_fen = nextMax === null ? _.remove() : nextMax;
      }

      // 一口价接单区间(客单价, 分; null=不限; 无平台钳制, 宁松勿错)
      const hasTMi = event.accept_total_min_fen !== undefined;
      const hasTMa = event.accept_total_max_fen !== undefined;
      if (hasTMi || hasTMa) {
        const normT = (v) => (v === null ? null : Number(v));
        const curTMi = profile.accept_total_min_fen === undefined ? null : profile.accept_total_min_fen;
        const curTMa = profile.accept_total_max_fen === undefined ? null : profile.accept_total_max_fen;
        const nextTMi = hasTMi ? normT(event.accept_total_min_fen) : curTMi;
        const nextTMa = hasTMa ? normT(event.accept_total_max_fen) : curTMa;
        if (nextTMi !== null && (!Number.isInteger(nextTMi) || nextTMi < 0)) {
          return { ok: false, code: 'pa_total_min_bad', msg: '最低客单价需为不小于 0 的整数(分)' };
        }
        if (nextTMa !== null && (!Number.isInteger(nextTMa) || nextTMa < 0)) {
          return { ok: false, code: 'pa_total_max_bad', msg: '最高客单价需为不小于 0 的整数(分)' };
        }
        if (nextTMi !== null && nextTMa !== null && nextTMi > nextTMa) {
          return { ok: false, code: 'pa_total_cross', msg: '最低客单价不能高于最高客单价' };
        }
        if (hasTMi) update.accept_total_min_fen = nextTMi === null ? _.remove() : nextTMi;
        if (hasTMa) update.accept_total_max_fen = nextTMa === null ? _.remove() : nextTMa;
      }

      await col('partner_profile').doc(profile._id).update({ data: update });
      log.d(`partner config updated: ${openid}`);
      const updated = Object.keys(update).filter(k => k !== 'updated_at');
      await writeAudit(db, log, {
        openid, role: 'partner', category: 'business', action: 'partner_config_update',
        target_type: 'partner_profile', target_id: profile._id,
        detail: { updated },
        result: 'ok', client_ip: clientIp, device
      });
      return { ok: true, data: { updated } };
}

    // 3.5 抢单提醒订阅授权(需求①增强): tmpl=demand_grab, authorized=bool
    // 将授权结果存 partner_profile.sub_msgs, 供 order-timer 抢单通知时判断是否额外发订阅消息(静默降级: 未授权仅站内)
async function subAuthorizeAction(ctx) {
  const { event, openid, clientIp, device, db, col, log, writeAudit, getProfile } = ctx;
      // 授权模板白名单: demand_grab(抢单提醒) / demand_urge(催办提醒, Wave2 止血⑥) / confirm_comm(订单沟通提醒, 2026-10-17) / paid(支付提醒, 方案E 2026-11-14)
      const tmpl = String(event.tmpl || 'demand_grab');
      if (['demand_grab', 'demand_urge', 'confirm_comm', 'paid'].indexOf(tmpl) < 0) return { ok: false, code: 'pa_sub_tmpl_bad', msg: '不支持的订阅模板' };
      const profile = await getProfile(openid);
      if (!profile) return { ok: false, code: 'pa_no_profile', msg: '你还不是耍伴' };
      // 2026-11-02 方案A: 一次性订阅按“条”计数。客户端上报本次实际 accept 次数(1/2), 缺省 1。
      // 存量为布尔模型时 stateOf 按 granted_count=1 兼容; 关闭开关则清零。
      const now = Date.now();
      const prev = profile.sub_msgs && profile.sub_msgs[tmpl];
      const on = !!event.authorized;
      const count = on ? Math.max(1, Math.min(2, Number(event.count) || 1)) : 0;
      const next = on ? authorizePatch(prev, count, now) : revokePatch(prev, now);
      const sub_msgs = withKey(profile.sub_msgs, tmpl, next);
      // T-7.16: 点路径合并只写本模板 key, 避免整对象覆盖抹掉并发中的其他模板状态; 返回值仍回传完整 sub_msgs
      await col('partner_profile').doc(profile._id).update({ data: { ['sub_msgs.' + tmpl]: next, updated_at: now } });
      await writeAudit(db, log, {
        openid, role: 'partner', category: 'business', action: 'partner_sub_authorize',
        target_type: 'partner_profile', target_id: profile._id,
        detail: { tmpl, authorized: on, count }, result: 'ok', client_ip: clientIp, device
      });
      return { ok: true, data: { sub_msgs } };
}

    // 3.9 接单资格探针(只读, 2026-10-21 接单引导链): 前端统一守卫一次拿全「还差哪些手续」
    // 判据与服务端 order-create/action_take.js 同源(base/场景考试线取 exam_bank, 信用线取 admin_config)
    // 仅读不写; 前端缓存 60s, 申请/考试/开关/实名成功后主动失效
async function takeReadinessAction(ctx) {
  const { event, openid, col, getProfile, getExamBank, getConfig } = ctx;
      const scene = String(event.scene || '');
      const ua = await col('user_account').where({ openid }).limit(1).get().catch(() => ({ data: [] }));
      const u = (ua.data && ua.data[0]) || null;
      if (!u) return { ok: false, code: 'pa_no_user', msg: '请先登录' };

      const profile = await getProfile(openid);
      // 批3b(2026-10-23): EC(紧急联系人)存在性——仅接单链前置, 申请不因缺 EC 被拒(C-3.26)
      const ecR = await col('emergency_contact').where({ openid, is_deleted: false }).limit(1).get().catch(() => ({ data: [] }));
      const hasEc = !!(ecR.data && ecR.data.length);
      const bank = await getExamBank();
      const cfg = await getConfig();
      const scores = (profile && profile.exam_scores) || {};
      // 信用分与服务端 order-create/action_take.js:60 同源: 取 user_account.partner_credit_score
      // 0 是合法触底分, 不得被 || 800 当成缺省回退
      const credit = Number(u.partner_credit_score == null ? 800 : u.partner_credit_score);
      const minCredit = Number(cfg.min_credit_take_order || 600);

      const realnameDone = !!u.is_realname_done;
      const isPartner = (u.roles || []).indexOf('partner') >= 0;
      const status = profile ? String(profile.status || '') : '';
      const approved = status === 'approved';
      const baseMeta = bank.base;
      const baseLine = Number((baseMeta && baseMeta.pass_line) || 100);
      const basePassed = !baseMeta || Number(scores.base || 0) >= baseLine;
      const sceneMeta = scene ? bank[scene] : null;
      const sceneReqMissing = [];
      if (sceneMeta) {
        for (const r of (sceneMeta.requires || [])) {
          const rLine = Number((bank[r] && bank[r].pass_line) || 100);
          if (Number(scores[r] || 0) < rLine) sceneReqMissing.push(r);
        }
      }
      const scenePassed = !sceneMeta || (sceneReqMissing.length === 0 && Number(scores[scene] || 0) >= Number(sceneMeta.pass_line || 100));
      const switchOn = !profile || profile.accept_switch !== false;
      const creditLow = !!profile && credit > 0 && credit < minCredit;

      // 还差什么(按办理先后): realname → apply/review_pending/reapply → role → base_exam → scene_exam → switch_off
      const missing = [];
      if (!realnameDone) missing.push('realname');
      if (!profile) missing.push('apply');
      else if (status === 'pending_review') missing.push('review_pending');
      else if (status === 'rejected') missing.push('reapply');
      else if (!approved) missing.push('apply');
      if (approved && !isPartner) missing.push('role');
      if (approved && !hasEc) missing.push('ec');   // 批3b: 接单前需填紧急联系人(申请不拦)
      if (approved && !basePassed) missing.push('base_exam');
      if (approved && !scenePassed) missing.push('scene_exam');
      if (approved && !switchOn) missing.push('switch_off');
      if (creditLow) missing.push('credit_low');

      return {
        ok: true,
        data: {
          realname_done: realnameDone,
          is_partner: isPartner,
          has_profile: !!profile,
          profile_status: status,
          review_note: (profile && profile.review_note) || '',
          applied_at: (profile && profile.applied_at) || (profile && profile.created_at) || 0,
          accept_switch: switchOn,
          has_ec: hasEc,   // 批3b: 紧急联系人是否已填(接单链前置)
          base_passed: basePassed, base_score: Number(scores.base || 0), base_pass_line: baseLine,
          scene, scene_passed: scenePassed, scene_requires_missing: sceneReqMissing,
          credit_low: creditLow, credit_score: credit, min_credit: minCredit,
          can_take: missing.length === 0,
          missing
        }
      };
}

    // 3. 我的耍伴资料与接单统计
async function myProfileAction(ctx) {
  const { event, openid, clientIp, device, _, col, getProfile } = ctx;
      const profile = await getProfile(openid);
      if (!profile) return { ok: false, code: 'pa_no_profile', msg: '你还不是耍伴' };

      // 统计:总单数、完成单数、好评率(占位)
      let totalOrders = 0, completedOrders = 0, goodRate = 0;
      try {
        const tr = await col('order_main').where({
          partner_openid: openid, is_deleted: false
        }).count();
        totalOrders = tr.total || 0;
        const cr = await col('order_main').where({
          partner_openid: openid, status: _.in(['S5', 'S8', 'S9', 'S10']), is_deleted: false
        }).count();
        completedOrders = cr.total || 0;
        // 好评率: evaluation 表 star>=4 占比
        const er = await col('evaluation').where({ partner_openid: openid, is_deleted: false }).count();
        const ec = await col('evaluation').where({ partner_openid: openid, star: _.gte(4), is_deleted: false }).count();
        if (er.total > 0) goodRate = Math.round((ec.total / er.total) * 100);
      } catch (e) {}

      return {
        ok: true,
        data: {
          profile: {
            _id: profile._id, openid: profile.openid,
            nickname: profile.nickname, avatar: profile.avatar,
            accept_scenes: profile.accept_scenes || [],
            scene_rates: profile.scene_rates || {},
            weekly_slots: profile.weekly_slots || null,
            accept_rate_min_fen: profile.accept_rate_min_fen === undefined ? null : profile.accept_rate_min_fen,
            accept_rate_max_fen: profile.accept_rate_max_fen === undefined ? null : profile.accept_rate_max_fen,
            accept_total_min_fen: profile.accept_total_min_fen === undefined ? null : profile.accept_total_min_fen,
            accept_total_max_fen: profile.accept_total_max_fen === undefined ? null : profile.accept_total_max_fen,
            max_distance_km: profile.max_distance_km === undefined ? null : profile.max_distance_km,
            exam_scores: profile.exam_scores || {},
            city: profile.city, accept_switch: profile.accept_switch,
            home_location: profile.home_location ? {
              name: profile.home_location.name || '',
              address: profile.home_location.address || ''
            } : null,
            sub_msgs: profile.sub_msgs || {},
            status: profile.status, applied_at: profile.applied_at,
            // 资料维护回显: 展示快照 + 审核状态(编辑页用)
            bio: (profile.profile_audited_snapshot && profile.profile_audited_snapshot.bio) || '',
            skills: (profile.profile_audited_snapshot && profile.profile_audited_snapshot.skills) || [],
            service_highlights: (profile.profile_audited_snapshot && profile.profile_audited_snapshot.highlights) || [],
            profile_audit_status: profile.profile_audit_status || '',
            profile_reject_reason: profile.profile_reject_reason || '',
            // 本次待审核内容 + 审核历史(耍伴端"审核中"区展示)
            bio_pending: profile.bio_pending || '',
            skills_pending: profile.skills_pending || [],
            highlights_pending: profile.highlights_pending || [],
            // 资质证书 / 荣誉 其他: 已审展示快照 + 待审
            qualifications: (profile.profile_audited_snapshot && profile.profile_audited_snapshot.qualifications) || { titles: [], photos: [] },
            honors: (profile.profile_audited_snapshot && profile.profile_audited_snapshot.honors) || { titles: [], photos: [] },
            qualifications_pending: profile.qualifications_pending || { titles: [], photos: [] },
            honors_pending: profile.honors_pending || { titles: [], photos: [] },
            audit_history: (profile.profile_audit_history || []).slice().sort((a, b) => (b.at || 0) - (a.at || 0))
          },
          stats: {
            total_orders: totalOrders,
            completed_orders: completedOrders,
            good_rate: goodRate
          }
        }
      };
}

module.exports = {
  init_draft: initDraftAction,
  apply: applyAction,
  set_switch: setSwitchAction,
  update_config: updateConfigAction,
  sub_authorize: subAuthorizeAction,
  take_readiness: takeReadinessAction,
  my_profile: myProfileAction,
};
