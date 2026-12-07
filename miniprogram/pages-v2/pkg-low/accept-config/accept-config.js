// PRD章节: 3.2.2 接单配置 / R9 场景认证校验
// 接 partner-action 云函数: my_profile(拉) + update_config(存)
const CONFIG = require('../../../config/index.js');
const redline = require('../../../utils/redline.js');
const { getScene } = redline;
const { SCENES } = require('../../../config/enums.js');

const { callCloud } = require('../../../utils/cloud.js');

const PA = CONFIG.PARTNER_ACCEPT;
const STORAGE_KEY = 'partner_local_cfg';

Page({
  data: {
    chainBar: null,           // 批3c: 入驻链条(第 x/8 步); 非链内进入为 null
    acceptSwitch: true,       // 2026-11-15 接单开关下沉: 原仅工作台页有此开关, 该页无任何入口属体验断层
    certifiedScenes: [],
    baseExam: { score: 0, passed: false, passLine: 60 },  // 基础科目(耍伴考试)状态
    w1Exam: { score: 0, passed: false, passLine: 80 },   // 提升科目(陪诊考试)状态, 仅就医陪诊场景需要
    homeLocation: null,       // 耍伴日常位置 { name, address, latitude, longitude }
    sceneRates: {},           // { W1: 5000, ... } 分/小时
    sceneRateYuan: {},        // { W1: '50', ... } 输入框展示值(元/小时), 由 sceneRates 派生
    distanceRange: PA.distanceRange,
    bufferOptions: PA.bufferOptions,
    bufferIndex: PA.bufferOptions.indexOf(PA.defaultBufferMin),
    subsidyPercent: CONFIG.WELFARE.partnerSubsidyRate * 100,
    form: {
      scenes: [],
      // 每周接单时段: {enabled, start, end} 为分钟数(0-1440); start > end 表示跨夜槽
      weeklySlots: {
        mon: { enabled: false, start: 540, end: 1080 },
        tue: { enabled: false, start: 540, end: 1080 },
        wed: { enabled: false, start: 540, end: 1080 },
        thu: { enabled: false, start: 540, end: 1080 },
        fri: { enabled: false, start: 540, end: 1080 },
        sat: { enabled: true,  start: 600, end: 1200 },
        sun: { enabled: true,  start: 600, end: 1200 }
      },
      minPrice: PA.defaultMinPrice,
      maxPrice: PA.defaultMaxPrice,
      totalMinPrice: '',   // 一口价客单价下限(元); 空=不限
      totalMaxPrice: '',   // 一口价客单价上限(元); 空=不限
      maxDistance: PA.defaultDistance,
      genderPref: '不限',
      dailyLimit: PA.defaultDailyLimit,   // 只读: 平台统一设定(启动时由云端 config_public 覆盖)
      acceptWelfare: true,
      bufferMin: PA.defaultBufferMin
    },
    // 时段滑动条(半小时索引 0-48)与展示文本, 由 _syncSlots() 从 form.weeklySlots 派生
    slotIdx: {},
    slotText: {},
    slotsPerDay: PA.slotsPerDay,
    rateMinYuan: Math.round(PA.rateMinFen / 100),
    rateMaxYuan: Math.round(PA.rateMaxFen / 100),
    minPricePlaceholder: String(Math.round(PA.rateMinFen / 100)),
    maxPricePlaceholder: String(Math.round(PA.rateMaxFen / 100)),
    weekLabels: [
      { key: 'mon', name: '周一' },
      { key: 'tue', name: '周二' },
      { key: 'wed', name: '周三' },
      { key: 'thu', name: '周四' },
      { key: 'fri', name: '周五' },
      { key: 'sat', name: '周六' },
      { key: 'sun', name: '周日' }
    ],
    genderOptions: ['不限', '男', '女'],
    loading: false,
    loadError: false,
    isRedline: false,
    // 抢单提醒(需求①增强 · 订阅消息): 授权开关态 = my_profile.sub_msgs; 模板配置态 = config_public.sub_msg.demand_grab(仅兜底 CONFIG.SUB_MSG)
    subAuthorized: false,
    subMsgCfg: (CONFIG.SUB_MSG && CONFIG.SUB_MSG.demandGrab)
      ? Object.assign({}, CONFIG.SUB_MSG.demandGrab)
      : { enabled: false, tmplId: '', page: 'pages-v2/demand-detail/demand-detail' },
    // Wave2 止血⑥: 催办提醒(订阅消息) · 耍伴授权接收用户催办的微信提醒
    urgeSubAuthorized: false,
    urgeSubMsgCfg: (CONFIG.SUB_MSG && CONFIG.SUB_MSG.demandUrge)
      ? Object.assign({}, CONFIG.SUB_MSG.demandUrge)
      : { enabled: false, tmplId: '', page: 'pages-v2/order-detail/order-detail' }
  },
  onShareAppMessage() {
    return {
      title: '找个人帮忙',
      path: '/pages-v2/index/index'
    };
  },


  onLoad(query) {
    // 批3c(2026-10-23): 从入驻链进入时展示步骤条(第 5/8 步)
    const chain = require('../../../utils/onboard-chain.js');
    this.setData({ chainBar: chain.barOf('config', (query && query.from) || '') });
    if ((query && query.from) === 'chain') chain.ensureDraft();
    this.fetchData();
  },

  onShow() {
    this.setData({ isRedline: redline.isInRedline() });
  },

  // ── 每周时段: 分钟数 ⇄ 半小时索引 / HH:mm 文本 ──
  fmtHalf(min) {
    const m = Math.max(0, Math.min(1440, Math.round(Number(min) || 0)));
    const h = Math.floor(m / 60);
    const mm = m % 60;
    return (h < 10 ? '0' + h : '' + h) + ':' + (mm < 10 ? '0' + mm : '' + mm);
  },
  // 旧本地缓存格式 'HH:mm-HH:mm' → 结构化 {enabled,start,end}
  parseLegacySlot(raw) {
    if (!raw || typeof raw !== 'object') return null;
    if (typeof raw.start === 'number' && typeof raw.end === 'number') {
      return { enabled: !!raw.enabled, start: raw.start, end: raw.end };
    }
    const m = /^(\d{1,2}):(\d{2})-(\d{1,2}):(\d{2})$/.exec(String(raw.time || ''));
    if (!m) return null;
    return { enabled: !!raw.enabled, start: +m[1] * 60 + +m[2], end: +m[3] * 60 + +m[4] };
  },
  // 从 form.weeklySlots 派生滑动条索引与展示文本
  _syncSlots() {
    const slots = this.data.form.weeklySlots || {};
    const idx = {};
    const txt = {};
    Object.keys(slots).forEach((k) => {
      const s = slots[k] || {};
      const start = Number(s.start) || 0;
      const end = Number(s.end) || 0;
      idx[k] = { start: Math.round(start / 30), end: Math.round(end / 30) };
      txt[k] = { start: this.fmtHalf(start), end: this.fmtHalf(end), cross: end < start };
    });
    this.setData({ slotIdx: idx, slotText: txt });
  },

  async fetchData() {
    this.setData({ loading: true, loadError: false });
    try {
      // 并行拉云端 profile + 动态场景列表 + 考试科目配置(后台可增可改) + 订阅消息模板配置(抢单提醒)
      const [r, sgRes, exRes, cfRes] = await Promise.all([
        callCloud('partner-action', { action: 'my_profile' }),
        callCloud('home-action', { action: 'scene_groups' }).catch(() => ({ ok: false })),
        callCloud('partner-action', { action: 'exam_subjects' }).catch(() => ({ ok: false })),
        callCloud('admin-action', { action: 'config_public' }).catch(() => ({ ok: false }))
      ]);
      if (!r.ok) {
        wx.showToast({ title: r.msg || '加载失败', icon: 'none' });
        this.setData({ loading: false, loadError: true });
        return;
      }
      // 科目配置兜底(与云端 seed 同源)
      const examDefs = (exRes && exRes.ok && exRes.data && exRes.data.list && exRes.data.list.length > 0)
        ? exRes.data.list
        : [
            { code: 'base', title: '耍伴基础考试', desc: '', pass_line: 100, requires: [] },
            { code: 'W1', title: '陪诊提升考试', desc: '', pass_line: 100, requires: ['base'] }
          ];
      const examMeta = (code) => examDefs.find((d) => d.code === code) || null;
      const p = r.data.profile;
      const scenes = p.accept_scenes || [];
      const sceneRates = p.scene_rates || {};
      const examScores = p.exam_scores || {};

      // 抢单提醒(订阅消息): 授权态=my_profile.sub_msgs.demand_grab.authorized; 模板配置态=config_public.sub_msg.demand_grab(缺失走 CONFIG 兜底)
      const subAuthorized = !!(p.sub_msgs && p.sub_msgs.demand_grab && p.sub_msgs.demand_grab.authorized === true);
      const cloudSub = (cfRes && cfRes.ok && cfRes.data && cfRes.data.sub_msg && cfRes.data.sub_msg.demand_grab) || null;
      const subCfgFallback = (CONFIG.SUB_MSG && CONFIG.SUB_MSG.demandGrab) || {};
      const subMsgCfg = {
        enabled: !!(cloudSub && cloudSub.enabled),
        tmplId: (cloudSub && cloudSub.tmpl_id) || subCfgFallback.tmplId || '',
        page: (cloudSub && cloudSub.page) || subCfgFallback.page || 'pages-v2/demand-detail/demand-detail'
      };
      // Wave2 止血⑥: 催办提醒订阅(耍伴侧授权接收用户催办的微信提醒)
      const urgeSubAuthorized = !!(p.sub_msgs && p.sub_msgs.demand_urge && p.sub_msgs.demand_urge.authorized === true);
      const urgeCloudSub = (cfRes && cfRes.ok && cfRes.data && cfRes.data.sub_msg && cfRes.data.sub_msg.demand_urge) || null;
      const urgeSubCfgFallback = (CONFIG.SUB_MSG && CONFIG.SUB_MSG.demandUrge) || {};
      const urgeSubMsgCfg = {
        enabled: !!(urgeCloudSub && urgeCloudSub.enabled),
        tmplId: (urgeCloudSub && urgeCloudSub.tmpl_id) || urgeSubCfgFallback.tmplId || '',
        page: (urgeCloudSub && urgeCloudSub.page) || urgeSubCfgFallback.page || 'pages-v2/order-detail/order-detail'
      };

      // 动态场景列表 (运营后台可增删, home-action scene_groups 为 SSOT)
      const ICON_FB = { W1: '🏥', W2: '📚', W8: '🛠️', W10: '🚄', W11: '💬', W3: '🏋️', W4: '🎡', W7: '🫂', W9: '🐾' };
      const COLOR_FB = { W1: '#E8F1FF', W2: '#EDE8FF', W8: '#FFF3E0', W10: '#E0F5F4', W11: '#FFE9EC', W3: '#E8FFF0', W4: '#FFF0E8', W7: '#FFE8F3', W9: '#E8F5FF' };
      let dynCodes = [];
      if (sgRes.ok && sgRes.data && sgRes.data.scene_groups) {
        dynCodes = sgRes.data.scene_groups.map((g) => g.scene_code);
      }
      // 合并: 动态列表为 SSOT, SCENES 兜底 icon/color (两个去重)
      const sceneDefs = [];
      const seen = {};
      const pushScene = (code, name) => {
        if (seen[code]) return;
        seen[code] = true;
        const hc = getScene(code);
        sceneDefs.push({
          code,
          name: name || (hc ? hc.name : code),
          icon: hc ? hc.icon : (ICON_FB[code] || '📌'),
          color: hc ? hc.color : (COLOR_FB[code] || '#F5F5F5'),
          gb: hc ? hc.gb : false
        });
      };
      dynCodes.forEach((code, i) => pushScene(code, sgRes.data.scene_groups[i].scene_name));
      // 云端列表非空即为 SSOT(已含后台"前端不显示"的过滤结果); 仅在拿不到云端数据时才用 enums 兜底,
      // 否则 SCENES 会把被隐藏的场景重新塞回接单配置
      if (!dynCodes.length) SCENES.forEach((s) => pushScene(s.code, s.name));

      // 前置通过判断(通用): 科目 requires 逐科校验
      const passedOf = (code) => {
        const m = examMeta(code);
        const passLine = m ? m.pass_line : 100;
        return Number(examScores[code] || 0) >= passLine;
      };
      const prereqOk = (code) => {
        const m = examMeta(code);
        return !(m && m.requires && m.requires.some((r) => !passedOf(r)));
      };
      // 场景考试门禁(通用): 场景存在同名科目且未通过(含前置)则该场景接单受限
      const basePassed = passedOf('base');
      const certifiedScenes = sceneDefs.map((s) => {
        const selected = scenes.indexOf(s.code) > -1;
        const hasExam = !!examScores[s.code];
        const examScore = Number(examScores[s.code]) || 0;
        const m = examMeta(s.code);
        const needExam = !!m;      // 场景存在同名科目则需要专项考试
        const examPassed = !m || (prereqOk(s.code) && examScore >= m.pass_line);
        return {
          ...s,
          selected,
          hasExam,
          examScore,
          examPassed,
          examNeeded: needExam
        };
      });
      // 基础科目考试状态(所有接单前置)
      const baseMeta = examMeta('base');
      const baseExamPassed = basePassed;
      const baseExam = {
        score: Number(examScores.base) || 0,
        passed: baseExamPassed,
        passLine: baseMeta ? baseMeta.pass_line : 100,
        title: baseMeta ? baseMeta.title : '基础科目 · 耍伴考试',
        locked: false
      };
      // 陪诊(W1)科目考试状态: 需先过基础
      const w1Meta = examMeta('W1');
      const w1Score = Number(examScores.W1) || 0;
      const w1Exam = {
        score: w1Score,
        passed: baseExamPassed && prereqOk('W1') && w1Score >= (w1Meta ? w1Meta.pass_line : 100),
        passLine: w1Meta ? w1Meta.pass_line : 100,
        title: w1Meta ? w1Meta.title : '陪诊提升考试',
        locked: !prereqOk('W1')   // 前置未通过时锁定陪诊考试入口
      };
      // 同步到全局, 组件 getScene 动态兜底(存完整场景对象)
      try { const app = getApp(); if (app) app.globalData.availableScenes = sceneDefs; } catch (e) {}

      // 为已选场景补默认时薪: 缺失/非法(历史脏数据)统一回落到平台默认时薪
      // (场景时薪由耍伴前端自主设定, 不设平台区间边界; 仅要求正整数分)
      for (const s of scenes) {
        const v = Number(sceneRates[s]);
        if (!v || !Number.isInteger(v) || v < 100) sceneRates[s] = PA.defaultSceneRateFen; // 默认时薪来自 CONFIG, SSOT 可覆盖
      }
      // 输入框展示值(元/小时): 由 sceneRates(分) 派生
      const sceneRateYuan = {};
      Object.keys(sceneRates).forEach((k) => {
        sceneRateYuan[k] = String(Math.round(Number(sceneRates[k]) / 100));
      });

      // 本地缓存仅作离线兜底; 云端 profile 为 SSOT
      let local = {};
      try { local = wx.getStorageSync(STORAGE_KEY) || {}; } catch (e) {}

      // 每周接单时段: 云端 → 本地(兼容旧格式) → 页面默认
      let slots = null;
      const pickSlots = (src) => {
        if (!src || typeof src !== 'object') return null;
        const out = {};
        Object.keys(this.data.form.weeklySlots).forEach((k) => {
          const s = this.parseLegacySlot(src[k]);
          out[k] = s || Object.assign({}, this.data.form.weeklySlots[k]);
        });
        return out;
      };
      slots = pickSlots(p.weekly_slots) || pickSlots(local.weeklySlots) || this.data.form.weeklySlots;

      // 接单价格区间(元/小时): 云端存分; 未设置 → 本地 → 默认
      // 2026-11-15: 支持小数(如 50.5 元/时), 回填不再 Math.round 取整(原写法 5050 分回显成 51)
      const minYuan = (p.accept_rate_min_fen !== null && p.accept_rate_min_fen !== undefined)
        ? String(p.accept_rate_min_fen / 100)
        : (local.minPrice || PA.defaultMinPrice);
      const maxYuan = (p.accept_rate_max_fen !== null && p.accept_rate_max_fen !== undefined)
        ? String(p.accept_rate_max_fen / 100)
        : (local.maxPrice || PA.defaultMaxPrice);

      // 一口价客单价区间(元; null/空=不限)
      const totalMinYuan = (p.accept_total_min_fen !== null && p.accept_total_min_fen !== undefined)
        ? String(Math.round(p.accept_total_min_fen / 100)) : '';
      const totalMaxYuan = (p.accept_total_max_fen !== null && p.accept_total_max_fen !== undefined)
        ? String(Math.round(p.accept_total_max_fen / 100)) : '';

      this.setData({
        certifiedScenes: certifiedScenes,
        baseExam,
        w1Exam,
        homeLocation: p.home_location || null,
        sceneRates: sceneRates,
        sceneRateYuan: sceneRateYuan,
        'form.scenes': scenes,
        'form.weeklySlots': slots,
        'form.minPrice': minYuan,
        'form.maxPrice': maxYuan,
        'form.totalMinPrice': totalMinYuan,
        'form.totalMaxPrice': totalMaxYuan,
        'form.maxDistance': (p.max_distance_km !== null && p.max_distance_km !== undefined)
          ? Number(p.max_distance_km)
          : (local.maxDistance || PA.defaultDistance),
        'form.genderPref': local.genderPref || '不限',
        // 每日上限: 平台统一设定(启动时 config_public 覆盖 PARTNER_ACCEPT.dailyLimit), 耍伴端只读
        'form.dailyLimit': PA.dailyLimit || PA.defaultDailyLimit,
        'form.acceptWelfare': local.acceptWelfare !== false,
        // 2026-11-15 接单开关下沉: 云端为唯一真值(缺字段视为开, 与 partner-action s426 口径一致)
        acceptSwitch: p.accept_switch !== false,
        'form.bufferMin': local.bufferMin || PA.defaultBufferMin,
        bufferIndex: PA.bufferOptions.indexOf(local.bufferMin || PA.defaultBufferMin),
        // 抢单提醒(订阅消息): 授权回显 + 模板配置态
        subAuthorized,
        subMsgCfg,
        // Wave2 止血⑥: 催办提醒(订阅消息) · 耍伴侧授权回显 + 模板配置态
        urgeSubAuthorized,
        urgeSubMsgCfg,
        // 直读 PA(静态默认已含 3000/10000 兜底; 云端把下限配置为 0 是合法的, 不能用 || 覆盖成 30)
        rateMinYuan: Math.round(PA.rateMinFen / 100),
        rateMaxYuan: Math.round(PA.rateMaxFen / 100),
        minPricePlaceholder: String(Math.round(PA.rateMinFen / 100)),
        maxPricePlaceholder: String(Math.round(PA.rateMaxFen / 100)),
        loading: false
      });
      this._syncSlots();
    } catch (e) {
      this.setData({ loading: false, loadError: true });
      wx.showToast({ title: '网络异常', icon: 'none' });
    }
  },

  reload() { this.fetchData(); },

  // 日常位置选点(chooseLocation gcj02, 保存时随 update_config 上传)
  onChooseLocation() {
    wx.chooseLocation({
      success: (res) => {
        this.setData({
          homeLocation: {
            name: res.name || res.address || '所选位置',
            address: res.address || '',
            latitude: res.latitude,
            longitude: res.longitude
          }
        });
      },
      fail: (err) => {
        const msg = (err && err.errMsg) || '';
        if (msg.indexOf('cancel') > -1) return;
        wx.showToast({ title: '选点失败,请检查定位权限', icon: 'none' });
      }
    });
  },

  onSceneToggle(e) {
    const code = e.currentTarget.dataset.code;
    const scenes = this.data.form.scenes.slice();
    const idx = scenes.indexOf(code);
    let selected = false;
    const patch = {};
    if (idx > -1) { scenes.splice(idx, 1); selected = false; }
    else {
      scenes.push(code);
      selected = true;
      // 新勾选场景若无有效时薪, 预填平台默认时薪(用户可在输入框修改; 场景时薪自主设定, 不设平台边界)
      const cur = Number(this.data.sceneRates[code]);
      if (!cur || !Number.isInteger(cur) || cur < 100) {
        patch.sceneRates = Object.assign({}, this.data.sceneRates, { [code]: PA.defaultSceneRateFen });
        patch.sceneRateYuan = Object.assign({}, this.data.sceneRateYuan, { [code]: String(Math.round(PA.defaultSceneRateFen / 100)) });
      }
    }
    // 同步更新 certifiedScenes 里的 selected
    const certifiedScenes = this.data.certifiedScenes.map((s) => {
      if (s.code === code) return { ...s, selected };
      return { ...s, selected: scenes.indexOf(s.code) > -1 };
    });
    patch['form.scenes'] = scenes;
    patch.certifiedScenes = certifiedScenes;
    this.setData(patch);
  },

  // 去考试: base=基础科目(耍伴考试) / W1=提升科目(陪诊考试); 锁定态点击给提示
  goExam(e) {
    const subject = e.currentTarget.dataset.subject || 'base';
    if (subject === 'W1' && this.data.w1Exam.locked) {
      wx.showToast({ title: '需先通过基础考试（满分），方可参加陪诊考试', icon: 'none', duration: 2500 });
      return;
    }
    wx.navigateTo({
      url: `/pages-v2/pkg-low/exam/exam?subject=${subject}`,
      fail: () => wx.showToast({ title: '考试页打开失败', icon: 'none' })
    });
  },

  // 各场景时薪输入(元/小时 → 存分)
  onRateInput(e) {
    const code = e.currentTarget.dataset.code;
    const raw = String(e.detail.value || '').trim();
    const yuan = Number(raw) || 0;
    this.setData({
      [`sceneRateYuan.${code}`]: raw,
      [`sceneRates.${code}`]: Math.round(yuan * 100)
    });
  },

  onWeekToggle(e) {
    const k = e.currentTarget.dataset.key;
    const slots = Object.assign({}, this.data.form.weeklySlots);
    slots[k] = Object.assign({}, slots[k], { enabled: !slots[k].enabled });
    this.setData({ 'form.weeklySlots': slots });
    this._syncSlots();
  },

  // 时段滑动条: 控件值=半小时索引(0-48), 存回分钟数
  onWeekStartChange(e) {
    const k = e.currentTarget.dataset.key;
    const slots = Object.assign({}, this.data.form.weeklySlots);
    slots[k] = Object.assign({}, slots[k], { start: Number(e.detail.value) * 30 });
    this.setData({ 'form.weeklySlots': slots });
    this._syncSlots();
  },
  onWeekEndChange(e) {
    const k = e.currentTarget.dataset.key;
    const slots = Object.assign({}, this.data.form.weeklySlots);
    slots[k] = Object.assign({}, slots[k], { end: Number(e.detail.value) * 30 });
    this.setData({ 'form.weeklySlots': slots });
    this._syncSlots();
  },

  // 2026-11-15: 价格区间支持小数, 保留原始输入字符串(原 Number() 化回绑会吞掉小数点, 50. 输不进去)
  onMinPriceInput(e) {
    this.setData({ 'form.minPrice': String(e.detail.value || '').trim() });
  },

  onMaxPriceInput(e) {
    this.setData({ 'form.maxPrice': String(e.detail.value || '').trim() });
  },

  // 一口价客单价区间(元; 空字符串=不限)
  onTotalMinInput(e) {
    this.setData({ 'form.totalMinPrice': String(e.detail.value || '').trim() });
  },
  onTotalMaxInput(e) {
    this.setData({ 'form.totalMaxPrice': String(e.detail.value || '').trim() });
  },

  onDistanceChange(e) {
    this.setData({ 'form.maxDistance': e.detail.value });
  },

  onGenderTap(e) {
    this.setData({ 'form.genderPref': e.currentTarget.dataset.val });
  },

  onWelfareToggle(e) {
    this.setData({ 'form.acceptWelfare': e.detail.value });
  },

  // 2026-11-15 接单开关下沉: 复用云端 set_switch(唯一写入口), 乐观更新 + 失败回滚
  // 关闭时云端会拦「有进行中订单」(pa_busy_order), 此处据 msg 回弹
  onAcceptSwitch(e) {
    const on = !!e.detail.value;
    const prev = this.data.acceptSwitch;
    this.setData({ acceptSwitch: on });
    callCloud('partner-action', { action: 'set_switch', accept_switch: on }).then((r) => {
      if (!r.ok) {
        this.setData({ acceptSwitch: prev });
        wx.showToast({ title: r.msg || '设置失败', icon: 'none' });
        return;
      }
      // 接单态变化会影响 take-order 门禁缓存, 清掉防 60s 内仍按旧态拦截
      try { require('../../../utils/take-order.js').invalidateTakeReadiness(); } catch (err) { console.warn('invalidateTakeReadiness failed', err); }
      wx.showToast({ title: on ? '已开启接单' : '已暂停接单', icon: 'success' });
    }).catch((err) => {
      this.setData({ acceptSwitch: prev });
      wx.showToast({ title: '网络异常', icon: 'none' });
      console.warn('set_switch failed', err);
    });
  },

  // 订阅消息开关(抢单提醒 demand_grab / 催办提醒 demand_urge): 勾选时先请求模板订阅授权, 再落库 partner_profile.sub_msgs
  // 模板未配置(enabled=false)时开关置灰; 授权被拒/未开通仅置灰, 不阻断站内 system_notice(静默降级)
  async onSubToggle(e) {
    const tmpl = (e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.tmpl) || 'demand_grab';
    const isUrge = tmpl === 'demand_urge';
    const authKey = isUrge ? 'urgeSubAuthorized' : 'subAuthorized';
    const cfgKey = isUrge ? 'urgeSubMsgCfg' : 'subMsgCfg';
    const label = isUrge ? '催办提醒' : '抢单提醒';
    const on = !!e.detail.value;
    const cfg = this.data[cfgKey] || {};
    if (!cfg.enabled) {
      wx.showToast({ title: `暂未开通微信${label}`, icon: 'none' });
      this.setData({ [authKey]: false });
      return;
    }
    if (on) {
      if (!cfg.tmplId) {
        wx.showToast({ title: `暂未开通微信${label}`, icon: 'none' });
        this.setData({ [authKey]: false });
        return;
      }
      let res = {};
      try {
        res = await wx.requestSubscribeMessage({ tmplIds: [cfg.tmplId] });
      } catch (err) {
        res = {};
      }
      if (res[cfg.tmplId] !== 'accept') {
        wx.showToast({ title: '未获得微信订阅授权', icon: 'none' });
        this.setData({ [authKey]: false });
        return;
      }
      // 2026-10-30 实测证实: 一次点击连调 2 次可累积 2 条一次性订阅额度(仅催办提醒 demand_urge)
      // 依据: 开关开启后需求方连催 2 次, order_main.sub_msg_send_logs 两条均 status=ok
      let accepted = 1;   // 2026-11-02 方案A: 上报本次实际 accept 次数, 供服务端计数
      if (isUrge) {
        try {
          const res2 = await wx.requestSubscribeMessage({ tmplIds: [cfg.tmplId] });
          if (res2 && res2[cfg.tmplId] === 'accept') accepted = 2;
        } catch (e2) { console.warn('[sub] second requestSubscribeMessage fail', e2 && e2.message); }
      }
      const r = await callCloud('partner-action', { action: 'sub_authorize', tmpl, authorized: true, count: accepted });
      this.setData({ [authKey]: r.ok ? true : this.data[authKey] });
      wx.showToast({
        title: r.ok ? `已开启${label}` : (r.msg || '操作失败'),
        icon: 'none'
      });
      return;
    }
    const r = await callCloud('partner-action', { action: 'sub_authorize', tmpl, authorized: false, count: 0 });
    this.setData({ [authKey]: r.ok ? false : this.data[authKey] });
    wx.showToast({
      title: r.ok ? `已关闭${label}` : (r.msg || '操作失败'),
      icon: 'none'
    });
  },

  onBufferChange(e) {
    const idx = Number(e.detail.value);
    const val = this.data.bufferOptions[idx];
    if (val) this.setData({ bufferIndex: idx, 'form.bufferMin': val });
  },

  async onSave() {
    const form = this.data.form;
    if (form.scenes.length === 0) {
      wx.showToast({ title: '请至少选择一个接单场景', icon: 'none' });
      return;
    }

    // 校验每个选中场景的时薪(逐场景输入, 元/小时; 场景时薪自主设定, 仅要求 ≥1 元的正整数; 服务端会再校验一次)
    // 注: 平台 rate_min_fen/rate_max_fen 仅约束"接单价格区间"(form.minPrice/maxPrice), 不约束场景时薪
    const rates = this.data.sceneRates;
    for (const s of form.scenes) {
      const v = Number(rates[s]);
      if (!v || !Number.isInteger(v) || v < 100) {
        const nm = ((this.data.certifiedScenes.find((c) => c.code === s) || {}).name) || s;
        wx.showToast({ title: `${nm}时薪须为不低于 1 元的整数(元/小时)`, icon: 'none' });
        return;
      }
    }

    // 只上传已选场景的时薪(后端对未勾选场景的时薪会报 pa_rate_extra)
    const ratesPayload = {};
    for (const s of form.scenes) ratesPayload[s] = Number(rates[s]);

    // 校验接单价格区间(元/小时; 服务端会按平台边界再校验一次)
    const minYuan = Number(form.minPrice) || 0;
    const maxYuan = Number(form.maxPrice) || 0;
    const rateLoYuan = this.data.rateMinYuan;
    const rateHiYuan = this.data.rateMaxYuan;
    if (minYuan < rateLoYuan || minYuan > rateHiYuan || maxYuan < rateLoYuan || maxYuan > rateHiYuan) {
      wx.showToast({ title: `单价区间需在${rateLoYuan}-${rateHiYuan}元/小时之间`, icon: 'none' });
      return;
    }
    if (minYuan > maxYuan) {
      wx.showToast({ title: '最低单价不能高于最高单价', icon: 'none' });
      return;
    }

    // 一口价客单价区间(元; 空=不限; 正整数; 无平台钳制)
    const totalMinRaw = String(form.totalMinPrice || '').trim();
    const totalMaxRaw = String(form.totalMaxPrice || '').trim();
    const totalMinYuan = totalMinRaw === '' ? null : Number(totalMinRaw);
    const totalMaxYuan = totalMaxRaw === '' ? null : Number(totalMaxRaw);
    if (totalMinYuan !== null && (!Number.isInteger(totalMinYuan) || totalMinYuan < 0)) {
      wx.showToast({ title: '最低客单价需为不小于 0 的整数(元)', icon: 'none' });
      return;
    }
    if (totalMaxYuan !== null && (!Number.isInteger(totalMaxYuan) || totalMaxYuan < 0)) {
      wx.showToast({ title: '最高客单价需为不小于 0 的整数(元)', icon: 'none' });
      return;
    }
    if (totalMinYuan !== null && totalMaxYuan !== null && totalMinYuan > totalMaxYuan) {
      wx.showToast({ title: '最低客单价不能高于最高客单价', icon: 'none' });
      return;
    }

    // 校验每周时段(启用日的起止不能相同; start > end 视为跨夜槽, 服务端已支持)
    const slotsPayload = {};
    for (const k of Object.keys(form.weeklySlots)) {
      const s = form.weeklySlots[k];
      slotsPayload[k] = { enabled: !!s.enabled, start: s.start, end: s.end };
      if (s.enabled && s.start === s.end) {
        const name = (this.data.weekLabels.find((w) => w.key === k) || {}).name || k;
        wx.showToast({ title: `${name}的起止时间不能相同`, icon: 'none' });
        return;
      }
    }

    // 保存前二次确认: 汇总本次修改的关键项, 避免误触
    const confirm = await new Promise((resolve) => {
      wx.showModal({
        title: '确认保存配置?',
        content: `场景${form.scenes.length}个 · 单价${minYuan}-${maxYuan}元/时 · 距离${form.maxDistance}km`,
        confirmText: '确认保存',
        cancelText: '再检查',
        success: (r) => resolve(!!r.confirm)
      });
    });
    if (!confirm) return;

    wx.showLoading({ title: '保存中', mask: true });
    try {
      const payload = {
        action: 'update_config',
        accept_scenes: form.scenes,
        scene_rates: ratesPayload,
        weekly_slots: slotsPayload,
        accept_rate_min_fen: Math.round(minYuan * 100),
        accept_rate_max_fen: Math.round(maxYuan * 100),
        accept_total_min_fen: totalMinYuan === null ? null : Math.round(totalMinYuan * 100),
        accept_total_max_fen: totalMaxYuan === null ? null : Math.round(totalMaxYuan * 100),
        max_distance_km: form.maxDistance
      };
      // 日常位置: 云端 my_profile 只回传 {name,address}(不下发 gcj02 坐标), 回传旧值会被
      // 服务端 sanitizeHomeLocation 判为无效; 仅当本次经 chooseLocation 重选(坐标完整)时提交
      const hl = this.data.homeLocation;
      if (hl && isFinite(Number(hl.latitude)) && isFinite(Number(hl.longitude))) {
        payload.home_location = hl;
      }
      const r = await callCloud('partner-action', payload);
      wx.hideLoading();

      if (!r.ok) {
        wx.showToast({ title: r.msg || '保存失败', icon: 'none' });
        return;
      }

      // 资格探针缓存失效: 接单开关/偏好刚变更, 回到接单入口需立即用新值
      try { require('../../../utils/take-order.js').invalidateTakeReadiness(); } catch (_) {}

      // 本地缓存(离线首屏兜底; 云端 profile 为 SSOT)
      try {
        wx.setStorageSync(STORAGE_KEY, {
          weeklySlots: slotsPayload,
          minPrice: minYuan,
          maxPrice: maxYuan,
          maxDistance: form.maxDistance,
          genderPref: form.genderPref,
          acceptWelfare: form.acceptWelfare,
          bufferMin: form.bufferMin
        });
      } catch (e) {}

      wx.showToast({ title: '配置已生效', icon: 'success' });
      // 批3c(2026-10-23): 链内 → 自动进下一步(考试认证); 非链内保持原 navigateBack
      if ((this.data.chainBar || {}).index) {
        setTimeout(() => require('../../../utils/onboard-chain.js').next('config'), 700);
        return;
      }
      setTimeout(() => wx.navigateBack({ fail: () => {} }), 800);
    } catch (e) {
      wx.hideLoading();
      wx.showToast({ title: '网络异常', icon: 'none' });
    }
  },
  onReserve() { require('../../../utils/redline.js').reserveNotice(); }
});
