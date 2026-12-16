// @VERIFIED 2026-10-13 已真机验证：需求发布 + 代发校验(关系/手机/座机) + 联系手机号脱敏 138****5678（依据：project_memory L31-34, L155-156）
// @VERIFIED 2026-10-16 需求点名变更：代发联系电话取消座机仅留 11 位手机号(随 1.6.7 后版本真机复验 #77)；其余发布/代发校验逻辑未动
// PRD章节: 3.3 需求发布 / 3.3.1 场景与撮合 / 3.5.1-V15 AA费用 / 1.5 公益 / R1时间红线 / R9场景白名单
const redline = require('../../utils/redline.js');
const { getScene } = redline;
const CONFIG = require('../../config/index.js');
const { SCENES, MATCH_MODE, PUBLISH_TYPE, CREDIT_LEVEL, AA_ESTIMATE_LABEL } = require('../../config/enums.js');

// 智能派单门槛 = L3 优质等级下限（PRD 3.1.2）
const L3_MIN = (CREDIT_LEVEL.find((l) => l.level === 'L3') || {}).min || 900;

// 2026-12-16 适老化 P0(用户批准): 一键模板 + 描述快捷标签 — 纯前端辅助, 不参与校验/不入提交结构
const QUICK_TEMPLATES = {
  W1: { title: '医院陪诊', tags: ['陪同挂号', '取药', '陪检查'], duration: 3 },
  W2: { title: '学习陪伴', tags: ['自习陪伴', '作业辅导'], duration: 2 },
  W3: { title: '线上陪伴', tags: ['线上聊天', '视频陪伴'], duration: 1 },
  W4: { title: '游玩陪伴', tags: ['景区游览', '拍照留念'], duration: 4 },
  W7: { title: '情绪陪伴', tags: ['陪伴散步', '倾听聊天'], duration: 2 },
  W8: { title: '生活协助', tags: ['采买陪同', '排队代办'], duration: 2 },
  W9: { title: '宠物陪伴', tags: ['遛狗', '喂食照料'], duration: 1 },
  W10: { title: '出行陪伴', tags: ['逛街同行', '取送物品'], duration: 3 },
  W11: { title: '上门协助', tags: ['简单维修', '安装协助'], duration: 2 },
  W12: { title: '老人居家陪伴', tags: ['居家聊天', '简单家务'], duration: 3 }
};
function tagsOf(code) {
  const t = (QUICK_TEMPLATES[code] && QUICK_TEMPLATES[code].tags) || [];
  return t.map((x) => ({ t: x, on: false }));
}

const { callCloud } = require('../../utils/cloud.js');

// 拆分阶段1 C3(2026-10-15): 发布校验/工具纯函数(detectSensitive/haversineKm/pad2/fmtDist/isMobilePhone/
// defaultDisclaimer/buildDraftData/validatePublish)外移 utils/publish-validate.js; 页面 4 个 this.xxx 方法留薄代理,
// 顶层 4 工具同名解构导入(8 处既有调用零改); 2026-10-16 阶段2: reverseGeocode→utils/geo-wx.js, 定位四法→utils/publish-locate.js(页面留薄代理)
// 2026-10-16 需求变更: 电话校验取消座机仅留手机号, isPhoneOrLandline→isMobilePhone
const {
  detectSensitive, haversineKm, pad2, fmtDist,
  isMobilePhone, defaultDisclaimer, buildDraftData, validatePublish
} = require('../../utils/publish-validate.js');
// 拆分阶段2(文件2, 2026-10-16): 定位四法外移 utils/publish-locate.js(经用户书面批准逐字搬迁); 页面留同名薄代理
const { onLocationPick, locatePublish, offerManualPick, onRelocatePublish } = require('../../utils/publish-locate.js');
// 拆分阶段3 B(2026-10-16): 草稿组 7 法外移 utils/draft-store.js(经用户书面批准逐字搬迁); 页面留同名薄代理, wxml/onLoad 调用点零改
const { fmtTime, saveDraftCloud, openDraftBox, closeDraftBox, restoreDraft, startAutoSave, saveDraft } = require('../../utils/draft-store.js');

// 2026-10-16 阶段2(文件2): reverseGeocode 已迁 utils/geo-wx.js(与文件1 addrOf 共置, 逐字搬迁)

// P2-7(批1, 2026-10-23 用户批准): 访客发布中断表单快照——登录/实名回来或冷启动回发布页时回填; TTL 24h
const PUBLISH_SNAPSHOT_KEY = 'publish_snapshot';
const PUBLISH_SNAPSHOT_TTL = 24 * 3600 * 1000;

Page({
  data: {
    statusBarHeight: 20,
    scenes: SCENES,
    matchModes: MATCH_MODE,
    publishTypes: PUBLISH_TYPE,
    durationOptions: CONFIG.DURATION_OPTIONS,
    // 档位值取 CONFIG.AA_OPTIONS，展示文案取 enums AA_ESTIMATE_LABEL（PRD 3.5.1 SSOT）
    aaOptions: CONFIG.AA_OPTIONS.map((v) => ({ value: v, label: AA_ESTIMATE_LABEL[v] })),
    user: {},  // peek_login 异步填充
    banners: [],  // 发布页顶部 Banner（后台可配；空数组时 WXML 整块不渲染）

    // 表单
    form: {
      project_attr: 'commercial',  // B2
      pricing_type: 'hourly',       // B2+ 计价: hourly 时薪 / fixed 一口价(公益恒 fixed)
      fixed_price: '',              // B2+ 一口价(元; pricing_type=fixed 且商业时必填)
      scene_code: '',               // B3
      content_options: [],          // B3.1 服务内容(子服务项)勾选, 至少 1 项最多 3 项
      title: '',                    // B4
      description: '',             // B4
      service_date: '',            // B5
      service_time: '',            // B5
      duration_hours: 3,           // B5
      duration_custom: '',
      location_name: '',           // B5
      service_address: '',         // B5 手工输入履约地址(必填, 与地图选点 location 分离; 详情页展示)
      latitude: 0,                 // B5 wx.chooseLocation 回填
      longitude: 0,                // B5
      headcount: 1,                // B6
      budget: '',                  // B6
      aa_estimate: '',             // B7
      aa_custom: '',               // B7 自定义
      gender_pref: '不限',        // B8
      match_mode: 'broadcast'      // B9
    },
    // 需求② 代他人发布
    publishType: 'self',          // self=自己发布 / proxy=代他人发布
    proxyName: '',                // 被代发人姓名
    proxyRelation: '',            // 与我的关系(选项值; 选「其他」时配合 proxyRelationNote)
    proxyRelationNote: '',        // 关系补充说明(仅「其他」, ≤20 字)
    relationOptions: ['父母', '子女', '配偶', '长辈', '兄弟姐妹', '亲友', '邻居', '同事', '其他'],
    proxyPhone: '',               // 被代发人电话(仅手机号; 服务端真号受限存储, 输出脱敏)
    // 发布者联系手机号(所有需求必填; 二期接真实验证/虚拟号)
    contactPhone: '',             // 手动输入的手机号(custom)
    useAccountPhone: true,        // 默认「使用账户手机号」(账户未绑号时自动关闭)
    accountPhoneMasked: '',       // 账户已绑手机号(脱敏, 仅展示)
    // 代发授权手写签字(强制留存, 复用 W9 签字范式; kind=proxy_authorization)
    proxyAuthChecked: false,
    proxyText: '',
    proxyAuthSignFileId: '',      // 签字图 cloud fileID(发布时上报服务端复算 SHA-256)
    titleCount: 0,
    descCount: 0,
    // 2026-12-16 适老化 P0: 描述快捷标签 [{t,on}] 与最近履约地址(本地 storage, ≤3)
    descTags: [],
    recentAddresses: [],

    // B3 免责声明(选场景时 wx.showModal 签署后置 true; 草稿恢复场景 onPublish 会补弹)
    disclaimerChecked: false,
    // B3.2 W9 宠物照料授权书(电子确认; PRD R9: 无凭证视为未授权, 不得履约)
    // 里程碑4·文件2阶段4b(2026-10-17): 两套授权弹层的 visible/fromCheck/submitting 已移入 components/auth-sign-sheet 内部 data;
    //   此处仅保留业务态(勾选态/文案/签字图 fileID), 命名不变(onPublish/validatePublish/草稿回填零改)
    petAuthChecked: false,
    petAuthText: '',
    petAuthSignFileId: '',          // 签名图 cloud fileID(发布时上报服务端复算 SHA-256 留证)
    // B3.1 服务内容选择窗(免责声明通过后自动弹出)
    optionSheetVisible: false,
    optionList: [],  // [{ name, checked }] 当前场景的服务项 + 勾选态
    // B9 智能派单
    smartLocked: true,  // mock用户非L3且非会员 → 置灰
    // B10 自动保存
    autoSaveText: '',
    autoSaveSec: CONFIG.DRAFT.autoSaveSec,
    // B1 草稿箱
    draftBoxVisible: false,
    draftList: [],
    draftCount: 0,
    // 发布地址: 进入发布页即自动高精度定位, 只读不可手改(图3)
    publishLocation: null,   // {latitude, longitude, name, updatedAt:'HH:mm'}
    locating: false,
    // 两地址距离(km): 发布地址 ↔ 履约地址, 实时计算
    distanceKm: 0,
    distanceText: '',
    // 定向邀约(从耍伴详情"咨询/邀TA"进入): 锁定 direct 模式, 仅该耍伴可见可接
    directInvite: false,
    invitePartnerName: '',
    // 发布中
    publishing: false,
    // 编辑模式(修改需求): 标题与底部按钮随之切换
    isEditMode: false,
    navTitle: '发布需求',
    today: '',
    dateMax: '',
    isRedline: false,
    distanceMaxKm: CONFIG.PUBLISH.distanceMaxKm,
    // C 可运营参数（供 WXML 绑定）
    redlineOpen: CONFIG.TIME_REDLINE.open,
    redlineClose: redline.PICKER_CLOSE,
    titleMax: CONFIG.TITLE_MAX,
    descMax: Number(CONFIG.DESC_MAX) || 200,
    contentOptionsMax: Number(CONFIG.PUBLISH.contentOptionsMax) || 3,
    draftExpireDays: CONFIG.DRAFT.expireDays,
    budgetPlaceholder: `${CONFIG.BUDGET_RANGE[0]}-${CONFIG.BUDGET_RANGE[1]}`,
    welfareText: `公益规则：每月${CONFIG.WELFARE.monthlyQuota}单额度 · 每人每月限${CONFIG.WELFARE.perUserQuota}单 · 耍伴按标准单价${CONFIG.WELFARE.partnerSubsidyRate * 100}%获得平台补贴`
  },

  onShow() {
    this.setData({ isRedline: redline.isInRedline() });
    // 2026-12-16 适老化: 回显最近履约地址(本地, 最多 3 条; 不涉及新隐私权限)
    if (!(this.data.recentAddresses || []).length) {
      const recent = wx.getStorageSync('recent_service_addr') || [];
      if (recent.length) this.setData({ recentAddresses: recent });
    }
    this.fetchScenes();  // 动态拉场景列表(运营后台可增删, 硬编码 SCENES 仅兜底 icon/color)
    if (!this._saveTimer) this.startAutoSave();  // P2-2-FIX: 切回前台重启草稿自动保存，守卫防 onLoad+首次 onShow 双开
  },

  async fetchScenes() {
    try {
      const r = await callCloud('home-action', { action: 'scene_groups' });
      if (r.ok && r.data && r.data.scene_groups) {
        const ICON_FB = { W1: '🏥', W2: '📚', W8: '🛠️', W10: '🚄', W11: '💬', W3: '🏋️', W4: '🎡', W7: '🫂', W9: '🐾' };
        const COLOR_FB = { W1: '#E8F1FF', W2: '#EDE8FF', W8: '#FFF3E0', W10: '#E0F5F4', W11: '#FFE9EC', W3: '#E8FFF0', W4: '#FFF0E8', W7: '#FFE8F3', W9: '#E8F5FF' };
        const scenes = r.data.scene_groups.map((g) => {
          const hc = getScene(g.scene_code);
          const hard = hc && hc.disclaimer;
          // 展示上限(批3.2): 与云端 scene_option_display_max 同源(bootstrap 覆盖 CONFIG.PUBLISH), 收敛 1..8
          const optMax = Math.min(8, Math.max(1, Number(CONFIG.PUBLISH.sceneOptionDisplayMax) || 3));
          // 场景专属免责声明: 云端 legal_scene_disclaimers(SSOT, 后台可改) 优先 → 硬编码 enums 兜底
          // ⚠️ 必须挂到场景对象上, 否则 setScene 会落到 _defaultDisclaimer 通用文案(所有场景同一段)
          const cloudText = g.scene_disclaimer_text || '';
          const disclaimer = cloudText
            ? { title: (hard && hard.title) || '免责声明', content: cloudText }
            : (hard || null);
          return {
            code: g.scene_code,
            name: g.scene_name,
            icon: hc ? hc.icon : (ICON_FB[g.scene_code] || '📌'),
            color: hc ? hc.color : (COLOR_FB[g.scene_code] || '#F5F5F5'),
            // 云端 scene_options 存在(含空数组)即以云端为准: 服务项被后台全部隐藏时不得回落硬编码选项
            options: Array.isArray(g.scene_options)
              ? g.scene_options.slice(0, optMax)
              : (hc ? (hc.options || []).slice(0, optMax) : []),
            gb: hc ? hc.gb : false,
            disclaimer_type: g.scene_disclaimer_type || (hc && hc.disclaimer_type) || 'general_disclaimer',
            disclaimer
          };
        });
        this.setData({ scenes });
        // 同步到全局, redline.js R9 白名单校验 + 组件 getScene 动态兜底(存完整场景对象)
        const app = getApp();
        if (app) app.globalData.availableScenes = scenes;
        // 场景预选中: onLoad 里拿到的 sceneCode 等这里 scenes 数据就绪后再触发
        if (this.__pendingSceneCode) {
          const code = this.__pendingSceneCode;
          this.__pendingSceneCode = null;  // 只触发一次
          setTimeout(() => this.setScene({ code }), 50);  // 微延迟等 setData 渲染
        }
      }
    } catch (e) { /* 网络异常保留硬编码兜底 */ }
  },
  onShareAppMessage() {
    return {
      title: '找个人帮忙',
      path: '/pages-v2/index/index'
    };
  },

  // 拉取发布页顶部 Banner（后台可配；无配置/失败时保持空数组，整块不渲染，不影响发布页）
  fetchPublishBanners() {
    callCloud('home-action', { action: 'publish_banner_list' })
      .then((r) => {
        const list = (r && r.ok && r.data && Array.isArray(r.data.list)) ? r.data.list : [];
        this.setData({ banners: list });
      })
      .catch(() => {
        // banner 拉取失败静默兜底：保持空数组，banner 区不渲染，不阻断发布页
      });
  },

  // 点击 Banner：跳后台配置的小程序内部路径（tabBar 页用 switchTab，其余 navigateTo；均带 fail 兜底）
  onBannerTap(e) {
    const link = ((e.currentTarget || {}).dataset || {}).link;
    if (!link || typeof link !== 'string' || link.charAt(0) !== '/') {
      wx.showToast({ title: '链接未配置', icon: 'none' });
      return;
    }
    const TAB_PATHS = ['/pages-v2/index/index', '/pages-v2/square/square', '/pages-v2/service/service', '/pages-v2/message/message', '/pages-v2/profile/profile'];
    const tabBase = TAB_PATHS.find((p) => link === p || link.indexOf(p + '?') === 0);
    if (tabBase) {
      wx.switchTab({ url: tabBase, fail: () => wx.showToast({ title: '跳转失败', icon: 'none' }) });
    } else {
      wx.navigateTo({ url: link, fail: () => wx.showToast({ title: '跳转失败', icon: 'none' }) });
    }
  },

  onLoad(options) {
    // 平台总开关: 核心交易维护中 → 入口即提示并自动返回
    const { switchOn } = require('../../utils/bootstrap.js');
    if (!switchOn('access')) {
      wx.showModal({
        title: '功能维护中',
        content: '发布需求功能正在维护，请稍后再试。',
        showCancel: false,
        confirmText: '知道了',
        complete: () => {
          wx.navigateBack({ fail: () => wx.switchTab({ url: '/pages-v2/square/square', fail: () => {} }) });
        }
      });
      return;
    }
    try {
      const info = wx.getWindowInfo ? wx.getWindowInfo() : wx.getSystemInfoSync();
      this.setData({ statusBarHeight: info.statusBarHeight || 20 });
    } catch (e) {}

    this.fetchPublishBanners();

    // 编辑模式: 从需求详情携带 mode=edit & demand_id 进来
    if (options.mode === 'edit' && options.demand_id) {
      this.__editMode = true;
      this.__editDemandId = options.demand_id;
      wx.setNavigationBarTitle({ title: '修改需求' });
      this.setData({ isEditMode: true, navTitle: '修改需求' });
      // 拉需求详情回填表单
      callCloud('demand-publish', { action: 'detail', demand_id: options.demand_id })
        .then((r) => {
          if (!r.ok || !r.data) {
            wx.showToast({ title: '需求不存在', icon: 'none' });
            setTimeout(() => wx.navigateBack(), 1200);
            return;
          }
          const d = r.data;
          // 代发关系回填: 存量值与选项匹配则直选; 自由文本归「其他」并塞进补充说明(≤20)
          const _st = d.service_target || {};
          const _relRaw = String(_st.relation || '');
          const _relMatched = this.data.relationOptions.indexOf(_relRaw) >= 0;
          const _relValue = _relMatched ? _relRaw : (_relRaw ? '其他' : '');
          const _relNote = _relMatched ? '' : String(_st.relation_note || _relRaw || '').slice(0, 20);
          // 编辑模式静默回填: 不走 setScene(会弹免责声明+清空服务项+弹选择窗), 
          // 需求已发布过一次即已签署声明; 直接写 form 字段, 场景卡按 code 自动高亮, 服务项直接回填
          const dt = new Date(d.service_date + 'T' + (d.service_time || '00:00'));
          const pad = (n) => n < 10 ? '0' + n : '' + n;
          const h = dt.getHours(), m = dt.getMinutes();
          // 时长预设映射 + date/time 回填
          const durationPresets = [1, 2, 3, 4, 6, 8];
          // P3-53(2026-11-17): 原死三元两分支同值——非预设时长须回填 0 才渲染自定义输入框(wxml:91 按 ===0 渲染)
          const dur = durationPresets.includes(d.duration_hours) ? d.duration_hours : 0;
          this.setData({
            'form.scene_code': d.scene_code || '',
            'form.content_options': Array.isArray(d.content_options) ? d.content_options : [],
            'form.project_attr': d.project_attr || 'commercial',
            'form.pricing_type': d.pricing_type === 'fixed' ? 'fixed' : 'hourly',  // 一口价需求编辑回填(否则价格行整块错位)
            'form.fixed_price': d.fixed_price_fen ? (Number(d.fixed_price_fen) / 100).toFixed(2) : '',  // 2026-11-15 M5: 回填补零两位小数（运行时夹具均 hourly 未触发，同构已实证）
            'form.title': d.title || '',
            'form.description': d.description || '',
            'form.service_date': d.service_date,
            'form.service_time': pad(h) + ':' + pad(m),
            'form.duration_hours': dur,
            'form.duration_custom': d.duration_hours,
            'form.headcount': d.headcount || 1,
            'form.budget': d.budget ? Number(d.budget).toFixed(2) : '',  // 2026-11-15 M5: 回填补零两位小数 // @VERIFIED 2026-11-15 已模拟器自动化验证：编辑回填 19.9→"19.90"、199→"199.00"
            'form.aa_estimate': d.aa_estimate || '0-50',
            'form.match_mode': d.match_mode || 'broadcast',
            'form.gender_pref': d.gender_pref || '不限',
            // 需求②代他人发布: 编辑回填发布类型 + 被代发人信息(服务端仅向本人返回; 代发信息发布后锁定, 编辑保存不改动)
            publishType: d.publish_type === 'proxy' ? 'proxy' : 'self',
            proxyName: _st.name || '',
            proxyRelation: _relValue,
            proxyRelationNote: _relNote,
            proxyPhone: _st.phone || _st.phone_mask || '',
            proxyAuthChecked: d.publish_type === 'proxy',
            contactPhone: d.contact_phone_masked || '',   // 编辑暂不支持修改联系手机号(展示脱敏值)
            useAccountPhone: false,
            // 履约地点
            'form.location_name': (d.location && d.location.name) || '',
            'form.service_address': d.service_address || '',
            'form.latitude': (d.location && d.location.latitude) || 0,
            'form.longitude': (d.location && d.location.longitude) || 0,
            titleCount: (d.title || '').length,
            descCount: (d.description || '').length,
            // 已发布需求视为已签署场景声明(编辑提交时不再重复弹)
            disclaimerChecked: true,
            // W9 宠物照料授权: 已确认过的需求编辑时回填勾选
            petAuthChecked: !!d.pet_auth_signed,
            // 已发布需求不能改发布地址(只读留痕)
            publishLocation: d.publish_location ? {
              latitude: d.publish_location.latitude,
              longitude: d.publish_location.longitude,
              name: d.publish_location.name || '原发布位置',
              updatedAt: ''
            } : null
          });
          // P3-47(2026-11-17 口径 A1): 编辑定向邀约回填邀约对象, 否则提交被「定向邀约缺少指定耍伴」误拦
          if (d.match_mode === 'direct' && d.target_openid && !this.invitePartnerOpenid) {
            this.invitePartnerOpenid = d.target_openid;
            this._fetchInvitePartner(d.target_openid);
          }
        })
        .catch(() => {
          wx.showToast({ title: '加载需求失败', icon: 'none' });
          setTimeout(() => wx.navigateBack(), 1200);
        });
    }

    // 场景预选中: 存到 pending 等 fetchScenes 完成后再调 setScene
    // (onLoad 执行时 this.data.scenes 还是老数据, 直接 setScene 会 find 不到 → 不聚焦)
    if (options.sceneCode) {
      this.__pendingSceneCode = options.sceneCode;
    }
    // P2-7: 发布引导中断恢复(仅在 intent.kind=publish 且快照 ≤24h 时回填; 编辑模式跳过)
    if (!this.__editMode) this._restorePublishSnapshot();
    // 定向邀约: 从耍伴详情"咨询/邀TA"携带 invitePartnerOpenid 进入
    if (options.invitePartnerOpenid) {
      this.invitePartnerOpenid = options.invitePartnerOpenid;
      this.setData({
        directInvite: true,
        invitePartnerName: options.invitePartnerName ? decodeURIComponent(options.invitePartnerName) : '',
        'form.match_mode': 'direct'
      });
      this._fetchInvitePartner(this.invitePartnerOpenid);
    }
    // 进入页面立即获取发布地址(真实GPS, 只读留痕) — 编辑模式跳过(原发布地址不可变)
    if (!this.__editMode) {
      this._locatePublish(false);
    }
    // 拉用户信息 (peek_login) 替代 CURRENT_USER
    callCloud('user-login', { action: 'peek_login' }).then((r) => {
      if (r.ok && r.data && r.data.found && r.data.user) {
        const u = r.data.user;
        this.setData({
          user: u,
          smartLocked: (u.partner_credit_score || 0) < L3_MIN,
          // 联系手机号: 账户已绑号(脱敏展示) → 默认勾选「使用账户手机号」
          accountPhoneMasked: u.phone || '',
          useAccountPhone: !!u.phone
        });
      }
    }).catch(() => {});
    // B5 日期范围
    const now = new Date();
    const todayStr = this.fmtDate(now);
    const max = new Date(now.getTime() + CONFIG.DATE_RANGE_DAYS * 86400000);
    this.setData({ today: todayStr, dateMax: this.fmtDate(max) });
    this.startAutoSave();
    this._loadPetAuthText();
    // 草稿数量角标(静默拉取,失败不打扰) — 编辑模式不需要草稿
    if (!this.__editMode) {
      callCloud('demand-publish', { action: 'list_drafts' }).then((r) => {
        if (r.ok && r.data) this.setData({ draftCount: (r.data.list || []).length });
      }).catch(() => {});
    }
  },

  onHide() {
    // P2-2-FIX: 切后台/被 navigateTo 覆盖时触发 onHide（不触发 onUnload），停掉草稿自动保存定时器，避免持续云调用+内存泄漏
    if (this._saveTimer) { clearInterval(this._saveTimer); this._saveTimer = null; }
  },

  onUnload() {
    if (this._saveTimer) clearInterval(this._saveTimer);
    if (this.__locateTimer) clearTimeout(this.__locateTimer);
    this.__locateSeq = (this.__locateSeq || 0) + 1;   // 作废离开页面后的迟到定位回调
  },

  noop() {},

  fmtDate(d) {
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
  },

  // ── B1 草稿箱 ──
  // 拆分阶段3 B(2026-10-16): 草稿组 7 法外移 utils/draft-store.js(经用户书面批准逐字搬迁); 薄代理保调用点零改
  fmtTime(ts) {
    return fmtTime(ts);
  },
  // 表单 → 草稿存储结构(拆分阶段1 C3·B4: 纯映射外移 utils/publish-validate.js buildDraftData; 此薄代理保 this._buildDraftData() 调用点零改)
  _buildDraftData() {
    return buildDraftData(this.data.form);
  },
  // P2-7(批1): 提交前存本地快照(白名单字段与云端草稿同源 buildDraftData; 不含 openid, 访客可用)
  _savePublishSnapshot() {
    if (this.__editMode) return;
    try {
      wx.setStorageSync(PUBLISH_SNAPSHOT_KEY, { ts: Date.now(), data: buildDraftData(this.data.form) });
    } catch (e) {}
  },
  // P2-7(批1): 发布成功/消费后清快照; 同步清 publish intent, 防重复回填
  _clearPublishSnapshot() {
    try { wx.removeStorageSync(PUBLISH_SNAPSHOT_KEY); } catch (e) {}
    try {
      const bs = require('../../utils/bootstrap.js');
      const it = bs.getOnboardIntent();
      if (it && it.kind === 'publish') bs.clearOnboardIntent();
    } catch (e) {}
  },
  // P2-7(批1): onLoad 回填——仅 intent.kind=publish 且快照 ≤24h; 回填后立即清标记
  _restorePublishSnapshot() {
    try {
      const bs = require('../../utils/bootstrap.js');
      const it = bs.getOnboardIntent();
      const snap = wx.getStorageSync(PUBLISH_SNAPSHOT_KEY);
      if (!it || it.kind !== 'publish') {
        if (snap) wx.removeStorageSync(PUBLISH_SNAPSHOT_KEY);  // 非发布引导中断的残留直接清
        return false;
      }
      bs.clearOnboardIntent();  // intent 已消费, 防二次回填/二次跳转
      if (!snap || !snap.data) return false;
      if (Date.now() - (Number(snap.ts) || 0) > PUBLISH_SNAPSHOT_TTL) {
        wx.removeStorageSync(PUBLISH_SNAPSHOT_KEY);
        return false;
      }
      const d = snap.data;
      // P3-61(2026-11-17): 快照 duration_hours 存合并值, 回填须还原预设/自定义两态(对齐编辑回填口径)
      const _dp = [1, 2, 3, 4, 6, 8];
      const _dur = _dp.includes(d.duration_hours) ? d.duration_hours : (d.duration_hours ? 0 : 3);
      const _durC = _dp.includes(d.duration_hours) ? '' : (d.duration_hours ? String(d.duration_hours) : '');
      // 与 restoreDraft 同一套 20 条叶子路径(草稿/快照结构同源, 保证回填一致)
      // 同源维护: 字段与 utils/draft-store.js#restoreDraft 的 20 条路径保持一致——改一处必须改两处
      this.setData({
        'form.project_attr': d.project_attr || 'commercial',
        'form.pricing_type': d.pricing_type === 'fixed' ? 'fixed' : 'hourly',
        'form.fixed_price': d.fixed_price != null ? String(d.fixed_price) : '',
        'form.scene_code': d.scene_code || '',
        'form.content_options': Array.isArray(d.content_options) ? d.content_options : [],
        'form.title': d.title || '',
        'form.description': d.description || '',
        'form.service_date': d.service_date || '',
        'form.service_time': d.service_time || '',
        'form.duration_hours': _dur,
        'form.duration_custom': _durC,
        'form.location_name': d.location ? (d.location.name || '') : '',
        'form.service_address': d.service_address || '',
        'form.latitude': (d.location && d.location.latitude) || 0,
        'form.longitude': (d.location && d.location.longitude) || 0,
        'form.headcount': d.headcount || 1,
        'form.budget': d.budget ? Number(d.budget).toFixed(2) : '',  // 2026-11-15 M5: 回填补零两位小数(与 :253 同构, 静态确认)
        'form.aa_estimate': d.aa_estimate || '',
        'form.aa_custom': '',
        'form.gender_pref': d.gender_pref || '不限',
        // 2026-11-15 修复: 快照不保存邀请对象, 定向模式回填后必然发不出去 → 降级广场广播
        'form.match_mode': (d.match_mode === 'direct' && !this.invitePartnerOpenid) ? 'broadcast' : (d.match_mode || 'broadcast'),
        titleCount: (d.title || '').length,
        descCount: (d.description || '').length
      });
      wx.removeStorageSync(PUBLISH_SNAPSHOT_KEY);
      wx.showToast({ title: '已恢复上次填写', icon: 'none' });
      return true;
    } catch (e) { return false; }
  },
  // 云端保存草稿(手动存草稿与自动保存共用; draft_id 存在则更新)
  // 拆分阶段3 B(2026-10-16): 外移 utils/draft-store.js saveDraftCloud(经用户书面批准逐字搬迁)
  _saveDraftCloud(silent) {
    return saveDraftCloud(this, silent);
  },
  openDraftBox() {
    // 拆分阶段3 B(2026-10-16): 外移 utils/draft-store.js(经用户书面批准逐字搬迁); wxml bindtap 调用点不变
    return openDraftBox(this);
  },
  closeDraftBox() {
    // 拆分阶段3 B(2026-10-16): 外移 utils/draft-store.js(经用户书面批准逐字搬迁)
    return closeDraftBox(this);
  },
  restoreDraft(e) {
    // 拆分阶段3 B(2026-10-16): 外移 utils/draft-store.js(经用户书面批准逐字搬迁); 20 条叶子路径在模块内逐字保留
    const boxWasOpen = this.data.draftBoxVisible;   // 恢复成功会关弹层, 据此判定是否真的回填了
    const r = restoreDraft(this, e);
    // 2026-11-15 修复: 草稿不保存邀请对象, 存的是定向模式则回退广场广播, 否则恢复后发不出去
    if (boxWasOpen && !this.data.draftBoxVisible && !this.invitePartnerOpenid && this.data.form.match_mode === 'direct') {
      this.setData({ 'form.match_mode': 'broadcast' });
    }
    // 2026-10-18: 草稿不经服务端字数校验(save_draft 不查长度), 旧草稿可能存于历史上限(500)下
    // → 恢复后按当前标题/描述各自上限夹紧, 否则用户恢复草稿提交仍会被服务端拒
    this._clampText();
    return r;
  },

  // ── B2 项目属性 ──
  setAttr(e) {
    const attr = e.currentTarget.dataset.attr;
    const form = Object.assign({}, this.data.form);
    form.project_attr = attr;
    if (attr === 'public_welfare') {
      form.pricing_type = 'fixed';   // 公益归入一口价(价格由后台 welfare_fixed_price_fen 决定)
      form.budget = '';
    } else if (form.pricing_type === 'fixed' && !form.fixed_price) {
      form.pricing_type = 'hourly';  // 切回商业且未填一口价 → 回时薪, 避免空价提交
    }
    this.setData({ form });
  },

  // ── B2+ 计价方式切换(时薪 / 一口价); 公益锁 fixed 不可切 ──
  setPricing(e) {
    const pt = e.currentTarget.dataset.pt;
    if (pt !== 'hourly' && pt !== 'fixed') return;
    const form = Object.assign({}, this.data.form);
    if (form.project_attr === 'public_welfare') return;
    form.pricing_type = pt;
    this.setData({ form });
  },

  // ── B3 场景选择 ──
  // W9 宠物照料授权书全文(云端 admin_config.legal_pet_authorization; 与留证 hash 同源)
  _loadPetAuthText() {
    callCloud('admin-action', { action: 'config_public' }).then((r) => {
      const lp = (r && r.data && r.data.legal_public) || {};
      this.setData({ petAuthText: lp.pet_authorization || CONFIG.LEGAL_FALLBACK.petAuthorization });
    }).catch(() => {
      this.setData({ petAuthText: CONFIG.LEGAL_FALLBACK.petAuthorization });
    });
  },
  // 点击《宠物照料授权书》标题: 仅查看(取消不改变已签状态); 弹层已迁 components/auth-sign-sheet(阶段4b)
  openPetAuthSheet() {
    if (!this.data.petAuthText) this._loadPetAuthText();
    this.selectComponent('#pet-auth').openDoc({ fromCheck: false });
  },
  // 勾选 → 弹出授权书电子文件; 需「本人签字确认」后才生效(勾选态留页面, 弹层在组件内)
  onPetAuthChange(e) {
    const on = (e.detail.value || []).length > 0;
    if (!on) { this.setData({ petAuthChecked: false }); return; }   // 直接取消勾选(无弹窗)
    this.setData({ petAuthChecked: true });
    if (!this.data.petAuthText) this._loadPetAuthText();
    this.selectComponent('#pet-auth').openDoc({ fromCheck: true });
  },
  // 完成签署(组件上抛临时路径): 上传云存储 → 返回发布界面并置已签(签名图随发布上报服务端复算 SHA-256 留证; uploadFile 留页面 §5.5)
  onPetSignConfirm(e) {
    const tempFilePath = e && e.detail && e.detail.tempFilePath;
    if (!tempFilePath) return;
    const sigSheet = this.selectComponent('#pet-auth');
    const prevFileId = this.data.petAuthSignFileId;
    const rand = Math.random().toString(36).slice(2, 8);
    const cloudPath = 'sign_evidence/pet_auth_' + Date.now() + '_' + rand + '.png';
    wx.cloud.uploadFile({
      cloudPath,
      filePath: tempFilePath,
      success: (up) => {
        // 换签时清掉上一张签名图, 避免孤儿文件
        if (prevFileId && prevFileId !== up.fileID) {
          try { wx.cloud.deleteFile({ fileList: [prevFileId] }); } catch (err) {}
        }
        if (sigSheet) sigSheet.finishSign();
        this.setData({ petAuthChecked: true, petAuthSignFileId: up.fileID });
        wx.showToast({ title: '已签字确认', icon: 'success' });
      },
      fail: () => {
        if (sigSheet) sigSheet.failSign();
        wx.showToast({ title: '签名上传失败,请重试', icon: 'none' });
      }
    });
  },

  // ── 需求② 代他人发布: 发布类型切换 ──
  setPublishType(e) {
    const pt = e.currentTarget ? e.currentTarget.dataset.pt : e;
    if (pt !== 'self' && pt !== 'proxy') return;
    this.setData({ publishType: pt });
  },
  onProxyNameInput(e) { this.setData({ proxyName: (e.detail.value || '').slice(0, 20) }); },
  // 关系选项化: 点选 chips; 选「其他」时展示补充说明输入框(≤20 字)
  setProxyRelation(e) {
    const v = (e.currentTarget && e.currentTarget.dataset.rel) || '';
    if (!v) return;
    this.setData({ proxyRelation: v });
  },
  onProxyRelationNoteInput(e) { this.setData({ proxyRelationNote: (e.detail.value || '').slice(0, 20) }); },
  onProxyPhoneInput(e) { this.setData({ proxyPhone: (e.detail.value || '').slice(0, 20) }); },
  // 发布者联系手机号(所有需求必填)
  onContactPhoneInput(e) { this.setData({ contactPhone: (e.detail.value || '').replace(/\D/g, '').slice(0, 11) }); },
  onUseAccountPhoneChange(e) {
    const on = (e.detail.value || []).length > 0;
    this.setData({ useAccountPhone: on });
  },
  // 电话格式(拆分阶段1 C3·B2 薄代理; 2026-10-16 取消座机改名 _isMobilePhone; 当前页面零调用, 保留垫片)
  _isMobilePhone(s) {
    return isMobilePhone(s);
  },
  // 委托授权书全文(本项目无后台该键, 用本地固定文案; 与后端留证 doc 文本语义一致)
  _loadProxyAuthText() {
    this.setData({
      proxyText: '找人帮忙 委托授权书（电子确认）\n'
        + '一、本人自愿授权代操作人代为发布平台需求；\n'
        + '二、被代发人信息以本授权书所填为准，代操作人应如实录入服务信息；\n'
        + '三、本人知悉：订单的支付、确认、评价等操作由代操作人账号完成，但服务受益人/需求方为被代发人；\n'
        + '四、本人同意：本确认及手写签字将作为平台内「委托授权」凭证留存，用于履约与纠纷举证。'
    });
  },
  // 点击《委托授权书》标题: 仅查看(取消不改变已签状态); 弹层已迁 components/auth-sign-sheet(阶段4b)
  openProxySheet() {
    if (!this.data.proxyText) this._loadProxyAuthText();
    this.selectComponent('#proxy-auth').openDoc({ fromCheck: false });
  },
  // 勾选 → 弹出委托授权书电子文件; 需手写签字确认后才生效(勾选态留页面, 弹层在组件内)
  onProxyAuthChange(e) {
    const on = (e.detail.value || []).length > 0;
    if (!on) { this.setData({ proxyAuthChecked: false }); return; }
    this.setData({ proxyAuthChecked: true });
    if (!this.data.proxyText) this._loadProxyAuthText();
    this.selectComponent('#proxy-auth').openDoc({ fromCheck: true });
  },
  // 完成代发授权签字(组件上抛临时路径): 传云存储 sign_evidence/proxy_auth_*.png → 置已签; uploadFile 留页面(§5.5)
  onProxySignConfirm(e) {
    const tempFilePath = e && e.detail && e.detail.tempFilePath;
    if (!tempFilePath) return;
    const sigSheet = this.selectComponent('#proxy-auth');
    const prevFileId = this.data.proxyAuthSignFileId;
    const rand = Math.random().toString(36).slice(2, 8);
    const cloudPath = 'sign_evidence/proxy_auth_' + Date.now() + '_' + rand + '.png';
    wx.cloud.uploadFile({
      cloudPath,
      filePath: tempFilePath,
      success: (up) => {
        if (prevFileId && prevFileId !== up.fileID) {
          try { wx.cloud.deleteFile({ fileList: [prevFileId] }); } catch (err) {}
        }
        if (sigSheet) sigSheet.finishSign();
        this.setData({ proxyAuthChecked: true, proxyAuthSignFileId: up.fileID });
        wx.showToast({ title: '已签字确认', icon: 'success' });
      },
      fail: () => {
        if (sigSheet) sigSheet.failSign();
        wx.showToast({ title: '签名上传失败,请重试', icon: 'none' });
      }
    });
  },
  // 弹层取消回退(组件上抛): 由勾选进入的取消 → 勾选回到未签署(阶段4b)
  onAuthCheckChange(e) {
    if (!(e && e.detail && e.detail.on === false)) return;
    if (e.detail.kind === 'proxy') this.setData({ proxyAuthChecked: false });
    else this.setData({ petAuthChecked: false });
  },

  setScene(e) {
    // 里程碑4·文件2阶段4a(2026-10-17): 兼容 components/scene-picker 的 triggerEvent('scene')(e.detail.code) / 页面内 data-code / 直接调用 setScene({code})
    const code = (e && e.detail && e.detail.code) || (e.currentTarget ? e.currentTarget.dataset.code : (e && e.code)) || '';
    // 优先从动态场景列表找, SCENES 兜底（编辑模式回填时可能还没拉动态列表）
    let scene = (this.data.scenes || []).find((s) => s.code === code) || getScene(code);
    if (!scene) return;
    const form = Object.assign({}, this.data.form);
    form.scene_code = code;
    // 每个场景都有对应免责声明 → wx.showModal 弹场景专属文案
    // 动态场景无完整 disclaimer.title/content 时用 disclaimer_type 通用文案兜底
    const disclaimerScene = scene.disclaimer ? scene : { disclaimer: this._defaultDisclaimer(scene) };
    this._showSceneDisclaimer(disclaimerScene,
      () => {
        // 换场景 → 清空旧场景的服务项选择, 并弹出服务内容选择窗
        form.content_options = [];
        this.setData({ form, disclaimerChecked: true, descTags: tagsOf(code) });
        this._openOptionSheet(scene);
      },
      () => {
        // 不同意 → 取消场景选择
        form.scene_code = '';
        this.setData({ form, disclaimerChecked: false });
        wx.showToast({ title: '请同意免责声明后继续', icon: 'none' });
      }
    );
  },

  // ── B3.1 服务内容(子服务项)选择窗 ──
  // 点击场景卡 → 免责声明通过后自动弹出; 至少 1 项, 最多 3 项(与服务端 demand-publish 校验一致)
  _openOptionSheet(scene) {
    const opts = (scene && scene.options) || [];
    if (!opts.length) {
      // 场景未配服务项(理论上不会发生, 服务端要求 content_options 非空): 不弹窗, 发布时会提示
      this.setData({ optionSheetVisible: false, optionList: [] });
      // 空选项兜底(2026-11-01): 后台把该场景子项全隐藏时, 避免点「修改 ›」后静默无反应
      wx.showToast({ title: '该场景暂未配置服务项', icon: 'none' });
      return;
    }
    const chosen = this.data.form.content_options || [];
    this.setData({
      optionList: opts.map((name) => ({ name, checked: chosen.indexOf(name) >= 0 })),
      optionSheetVisible: true
    });
  },
  // 已选服务内容区点击 → 重新打开选择窗
  openOptionSheet() {
    const f = this.data.form;
    const scene = (this.data.scenes || []).find((s) => s.code === f.scene_code) || getScene(f.scene_code);
    this._openOptionSheet(scene);
  },
  closeOptionSheet() {
    this.setData({ optionSheetVisible: false });
  },
  toggleOption(e) {
    const name = e.currentTarget.dataset.name;
    const list = (this.data.optionList || []).map((o) => Object.assign({}, o));
    const idx = list.findIndex((o) => o.name === name);
    if (idx < 0) return;
    const maxOpts = Number(CONFIG.PUBLISH.contentOptionsMax) || 3;
    if (!list[idx].checked && list.filter((o) => o.checked).length >= maxOpts) {
      wx.showToast({ title: `最多选择 ${maxOpts} 项`, icon: 'none' });
      return;
    }
    list[idx].checked = !list[idx].checked;
    this.setData({ optionList: list });
  },
  confirmOptions() {
    const chosen = (this.data.optionList || []).filter((o) => o.checked).map((o) => o.name);
    if (!chosen.length) {
      wx.showToast({ title: '请至少选择 1 项服务内容', icon: 'none' });
      return;
    }
    this.setData({ 'form.content_options': chosen, optionSheetVisible: false });
  },
  // 默认免责声明(拆分阶段1 C3·B3: 纯函数外移 utils/publish-validate.js; 此薄代理保 this._defaultDisclaimer() 两处调用点零改)
  _defaultDisclaimer(scene) {
    return defaultDisclaimer(scene);
  },
  // 场景免责声明统一弹窗（wx.showModal 真机稳定；onAgree/onReject 回调）
  _showSceneDisclaimer(scene, onAgree, onReject) {
    const d = scene && scene.disclaimer;
    if (!d) {
      // 无免责声明的场景直接视为通过（理论上一期 5 个场景都有）
      if (onAgree) onAgree();
      return;
    }
    wx.showModal({
      title: d.title,
      content: d.content,
      confirmText: '同意',
      cancelText: '不同意',
      success: (r) => {
        if (r.confirm) { if (onAgree) onAgree(); }
        else if (onReject) onReject();
      }
    });
  },
  // ── B4 标题/描述 ──
  // 字数口径(2026-10-18): 标题、描述各自后台可配(publish_title_max_len / publish_desc_max_len);
  // 服务端 demand-publish 同口径分别强约束, 前端在输入层各自卡死
  // 按各自上限夹紧 title/description(输入层已卡, 本方法供草稿恢复等程序化回填使用, 并同步上限显示)
  _clampText() {
    const f = this.data.form || {};
    const title = String(f.title || '').slice(0, Number(CONFIG.TITLE_MAX) || 20);
    const desc = String(f.description || '').slice(0, Number(CONFIG.DESC_MAX) || 200);
    this.setData({
      'form.title': title, titleCount: title.length,
      'form.description': desc, descCount: desc.length,
      titleMax: Number(CONFIG.TITLE_MAX) || 20, descMax: Number(CONFIG.DESC_MAX) || 200
    });
  },
  onTitleInput(e) {
    let v = (e.detail.value || '').slice(0, Number(CONFIG.TITLE_MAX) || 20);
    this.setData({ 'form.title': v, titleCount: v.length });
  },
  onDescInput(e) {
    let v = (e.detail.value || '').slice(0, Number(CONFIG.DESC_MAX) || 200);
    this.setData({ 'form.description': v, descCount: v.length });
  },

  // ── 2026-12-16 适老化 P0(用户批准): 一键模板 / 描述标签 / 自动标题 / 常用地址 ──
  // 均为纯前端辅助: 只写入既有表单字段, 不改校验规则、不改提交结构
  applyQuickTemplate() {
    const f = this.data.form;
    const tpl = QUICK_TEMPLATES[f.scene_code];
    if (!tpl) { wx.showToast({ title: '该场景暂无模板', icon: 'none' }); return; }
    const titleMax = Number(CONFIG.TITLE_MAX) || 20;
    const descMax = Number(CONFIG.DESC_MAX) || 200;
    const title = tpl.title.slice(0, titleMax);
    const desc = tpl.tags.join('，').slice(0, descMax);
    this.setData({
      'form.title': title,
      'form.description': desc,
      'form.duration_hours': tpl.duration,
      'form.duration_custom': '',
      titleCount: title.length,
      descCount: desc.length,
      descTags: tpl.tags.map((x) => ({ t: x, on: true }))
    });
    wx.showToast({ title: '已套用模板，请补日期和地址', icon: 'none' });
  },
  toggleDescTag(e) {
    const i = Number(e.currentTarget.dataset.i);
    const tags = (this.data.descTags || []).map((x) => Object.assign({}, x));
    if (!tags[i]) return;
    tags[i].on = !tags[i].on;
    const descMax = Number(CONFIG.DESC_MAX) || 200;
    const desc = tags.filter((x) => x.on).map((x) => x.t).join('，').slice(0, descMax);
    this.setData({ descTags: tags, 'form.description': desc, descCount: desc.length });
  },
  autoTitle() {
    const f = this.data.form;
    const scene = (this.data.scenes || []).find((s) => s.code === f.scene_code) || getScene(f.scene_code);
    const name = (scene && scene.name) || '生活协助';
    const date = f.service_date ? f.service_date.slice(5).replace('-', '/') : '';
    const place = (f.location_name || '').slice(0, 8);
    const raw = [name, [date, f.service_time].filter(Boolean).join(' '), place].filter(Boolean).join('｜');
    const title = raw.slice(0, Number(CONFIG.TITLE_MAX) || 20);
    this.setData({ 'form.title': title, titleCount: title.length });
  },
  useRecentAddress(e) {
    const i = Number(e.currentTarget.dataset.i);
    const a = (this.data.recentAddresses || [])[i];
    if (!a) return;
    this.setData({
      'form.location_name': a.name || '',
      'form.service_address': a.address || '',
      'form.latitude': a.latitude || 0,
      'form.longitude': a.longitude || 0
    });
    wx.showToast({ title: '已填入常用地址', icon: 'none' });
  },
  // 发布成功后记住本次履约地址(最多 3 条), 供下次一键填入
  _saveRecentAddress(f, pubLoc) {
    try {
      const item = {
        name: (f && f.location_name) || (pubLoc && pubLoc.name) || '',
        address: (f && f.service_address) || '',
        latitude: (f && f.latitude) || (pubLoc && pubLoc.latitude) || 0,
        longitude: (f && f.longitude) || (pubLoc && pubLoc.longitude) || 0
      };
      if (!item.address) return;
      let list = wx.getStorageSync('recent_service_addr') || [];
      list = [item].concat(list.filter((x) => x && x.address !== item.address)).slice(0, 3);
      wx.setStorageSync('recent_service_addr', list);
      this.setData({ recentAddresses: list });
    } catch (err) { console.warn('publish: save recent addr fail', err); }
  },

  // ── B5 日期/时间/时长/地点 ──
  onDateChange(e) {
    this.setData({ 'form.service_date': e.detail.value });
  },
  onTimeChange(e) {
    const time = e.detail.value;
    // R1 校验：可服务区间以 CONFIG.TIME_REDLINE 为准
    if (!redline.isServiceTimeAllowed(time)) {
      wx.showToast({ title: `须满足时间红线${redline.DISPLAY_CLOSE}-${CONFIG.TIME_REDLINE.open}`, icon: 'none' });
      return;
    }
    this.setData({ 'form.service_time': time });
  },
  setDuration(e) {
    const val = Number(e.currentTarget.dataset.val);
    this.setData({ 'form.duration_hours': val, 'form.duration_custom': '' });
  },
  onDurationCustomInput(e) {
    const v = e.detail.value;
    this.setData({ 'form.duration_custom': v, 'form.duration_hours': 0 });
  },
  onLocationInput(e) {
    this.setData({ 'form.location_name': e.detail.value });
  },
  onServiceAddressInput(e) {
    this.setData({ 'form.service_address': e.detail.value });
  },
  onLocationPick() {
    // 拆分阶段2(文件2, 2026-10-16): 手动选点外移 utils/publish-locate.js(经用户书面批准逐字搬迁); wxml bindtap 调用点不变
    return onLocationPick(this);
  },

  // ── B6 人数/预算 ──
  decHeadcount() {
    if (this.data.form.headcount > CONFIG.HEADCOUNT[0]) {
      this.setData({ 'form.headcount': this.data.form.headcount - 1 });
    }
  },
  incHeadcount() {
    if (this.data.form.headcount < CONFIG.HEADCOUNT[1]) {
      this.setData({ 'form.headcount': this.data.form.headcount + 1 });
    }
  },
  onBudgetInput(e) {
    this.setData({ 'form.budget': e.detail.value });
  },

  // ── B2+ 一口价输入 ──
  onFixedPriceInput(e) {
    this.setData({ 'form.fixed_price': e.detail.value });
  },

  // ── B7 AA费用 ──
  setAA(e) {
    const val = e.currentTarget.dataset.val;
    this.setData({ 'form.aa_estimate': val, 'form.aa_custom': '' });
  },
  onAACustomInput(e) {
    this.setData({ 'form.aa_custom': e.detail.value });
  },

  // ── B8 性别偏好 ──
  setGender(e) {
    this.setData({ 'form.gender_pref': e.currentTarget.dataset.val });
  },

  // ── B9 撮合模式 ──
  setMatchMode(e) {
    const code = e.currentTarget.dataset.code;
    // 从耍伴详情定向进入时锁定 direct, 不允许切换为其他模式
    if (this.invitePartnerOpenid) {
      wx.showToast({ title: '当前为定向邀约，仅该耍伴可接单', icon: 'none' });
      return;
    }
    if (code === 'smart' && this.data.smartLocked) {
      wx.showToast({ title: '智能派单为高信用耍伴专属', icon: 'none' });
      return;
    }
    // 2026-11-15 修复: 本页无选人控件, 手动选「定向邀约」会拿不到邀请对象,
    // 提交时必被「定向邀约缺少指定耍伴」拦下且只能切广播 → 此处只提示正确入口, 不切换模式
    if (code === 'direct' && !this.invitePartnerOpenid) {
      wx.showModal({
        title: '定向邀约说明',
        content: '定向邀约需先到耍伴主页点「邀TA帮忙」进入发布页，本页无法指定耍伴。',
        confirmText: '知道了',
        showCancel: false
      });
      return;
    }
    this.setData({ 'form.match_mode': code });
  },

  // 定向邀约: 拉取受邀耍伴昵称用于横幅展示
  _fetchInvitePartner(openid) {
    callCloud('partner-action', { action: 'detail', partner_openid: openid }).then((r) => {
      if (r.ok && r.data && r.data.partner) {
        const p = r.data.partner;
        this.setData({ invitePartnerName: p.nickname || p.real_name || '指定耍伴' });
      }
    }).catch(() => {});
  },

  // ── 发布地址: 自动记录当前位置(网络定位), 用户不可手改, 仅可点击重新定位 ──
  _locatePublish(showToast) {
    // 拆分阶段2(文件2, 2026-10-16): 自动定位外移 utils/publish-locate.js(经用户书面批准逐字搬迁); 薄代理保 this._locatePublish() 调用点不变
    return locatePublish(this, showToast);
  },
  // 手动选点兜底弹窗(errMsg 附加展示, 便于现场定位根因)
  _offerManualPick(msg) {
    // 拆分阶段2(文件2, 2026-10-16): 外移 utils/publish-locate.js(经用户书面批准逐字搬迁)
    return offerManualPick(this, msg);
  },
  onRelocatePublish() {
    // 拆分阶段2(文件2, 2026-10-16): 外移 utils/publish-locate.js(经用户书面批准逐字搬迁); wxml bindtap 调用点不变
    return onRelocatePublish(this);
  },

  // ── B10 自动保存(云端 upsert 草稿; 静默失败不打扰用户) ──
  // 拆分阶段3 B(2026-10-16): 外移 utils/draft-store.js(经用户书面批准逐字搬迁); onLoad this.startAutoSave() 调用点不变
  startAutoSave() {
    return startAutoSave(this);
  },
  saveDraft() {
    // 拆分阶段3 B(2026-10-16): 外移 utils/draft-store.js(经用户书面批准逐字搬迁); wxml bindtap 调用点不变
    return saveDraft(this);
  },

  // ── B11 发布 ──
  onPublish() {
    if (this.data.publishing || this.__publishLock) return;
    this.__publishLock = true; // P2-01(2026-12-03): 发布在途锁, 防连点弹双窗(publishing 在 confirmPublish 才置位)
    const f = this.data.form;
    // 当前场景未签免责声明（如草稿恢复）→ 强制补弹场景专属免责声明
    const curScene = (this.data.scenes || []).find((s) => s.code === f.scene_code) || getScene(f.scene_code);
    if (curScene && !this.data.disclaimerChecked) {
      const disclaimer = curScene.disclaimer || this._defaultDisclaimer(curScene);
      this._showSceneDisclaimer({ disclaimer },
        () => {
          this.setData({ disclaimerChecked: true });
          this._continuePublish();
        },
        () => {
          this.__publishLock = false;
          wx.showToast({ title: '请同意免责声明后继续', icon: 'none' });
        }
      );
      return;
    }
    this._continuePublish();
  },
  // 实际执行 validate + AA 承诺书 wx.showModal(替代 bottom-sheet)
  _continuePublish() {
    const f = this.data.form;
    const errs = this.validatePublish(f);
    if (errs.length > 0) {
      this.__publishLock = false;
      wx.showToast({ title: errs[0], icon: 'none' });
      return;
    }
    const est = f.aa_estimate === 'custom' ? f.aa_custom : f.aa_estimate;
    wx.showModal({
      title: 'AA费用确认',
      content: `当前预估：${est}元\nAA（可能产生的额外费用）由双方线下自行协商结算，平台不代收、不担保、不仲裁：\n1. AA指交通费、餐费、门票等第三方费用，不含服务费；\n2. 平台不参与定价与结算；\n3. 因AA产生的纠纷，平台不承担调解、仲裁、赔偿责任。`,
      confirmText: this.__editMode ? '确认修改' : '确认发布',
      cancelText: this.__editMode ? '暂不修改' : '暂不发布',
      fail: () => wx.showToast({ title: '弹窗调用失败', icon: 'none' }),
      success: (res) => {
        if (!res.confirm) { this.__publishLock = false; return; }
        this.confirmPublish();
      }
    });
  },

  // 发布前校验(拆分阶段1 C3·B5: 校验主体外移 utils/publish-validate.js validatePublish(f, ctx);
  // 此薄代理按旧读取路径从 this.data 打包 12 个字段, 唯一调用点 this.validatePublish(f) 零改; data.user 默认 {} 故 .age 安全)
  validatePublish(f) {
    return validatePublish(f, {
      petAuthChecked: this.data.petAuthChecked,
      isEditMode: this.data.isEditMode,
      useAccountPhone: this.data.useAccountPhone,
      contactPhone: this.data.contactPhone,
      accountPhoneMasked: this.data.accountPhoneMasked,
      publishType: this.data.publishType,
      proxyName: this.data.proxyName,
      proxyRelation: this.data.proxyRelation,
      proxyRelationNote: this.data.proxyRelationNote,
      proxyPhone: this.data.proxyPhone,
      proxyAuthChecked: this.data.proxyAuthChecked,
      userAge: this.data.user.age
    });
  },

  // 用户在 AA wx.showModal 确认后执行实际发布
  confirmPublish() {
    const { requireRealname, guardSwitch } = require('../../utils/bootstrap.js');
    if (!requireRealname('发布需求')) { this.__publishLock = false; return; }
    if (!guardSwitch('access')) { this.__publishLock = false; return; }
    const f = this.data.form;
    const durationH = f.duration_hours || Number(f.duration_custom) || 0;

    // 1. 发布地址必须为真实GPS(进入页面已自动定位); 未定位则 offer 手动选点
    let pub = this.data.publishLocation;
    if (!pub) {
      // getLocation 不可用时 offer chooseLocation 手动选点
      wx.showModal({
        title: '定位不可用',
        content: '无法自动获取发布地址, 是否在地图上手动选点?',
        confirmText: '手动选点',
        cancelText: '取消',
        success: (r) => {
          if (!r.confirm) { this.__publishLock = false; return; }
          wx.chooseLocation({
            success: (loc) => {
              pub = { latitude: loc.latitude, longitude: loc.longitude, name: loc.name || '手动选点', address: loc.address || '' };
              this.setData({ publishLocation: pub });
              this.__publishLock = false; this.setData({ publishing: true }); this._doPublish(f, durationH, pub); // 2026-12-06: 补 publishing, 与主路径一致防连点
            },
            fail: () => { this.__publishLock = false; wx.showToast({ title: '未选择位置,无法发布', icon: 'none' }); }
          });
        }
      });
      return;
    }

    // 2. 定向邀约校验: select 模式必须指定耍伴
    if (f.match_mode === 'direct' && !this.invitePartnerOpenid) {
      wx.showModal({
        title: '定向邀约缺少指定耍伴',
        content: '定向邀约模式需要指定一个已审核通过的耍伴, 或切换到广场广播模式。',
        confirmText: '切换广播',
        cancelText: '取消',
        success: (r) => {
          if (r.confirm) this.setData({ 'form.match_mode': 'broadcast' });
        }
      });
      this.__publishLock = false;
      return;
    }

    // 3. 前置距离校验: 发布位置 ↔ 履约地(有地图选点坐标时) ≤ 后台阈值, 服务端为最终准
    if (Number(f.latitude) && Number(f.longitude)) {
      const distKm = haversineKm(pub.latitude, pub.longitude, Number(f.latitude), Number(f.longitude));
      if (distKm > CONFIG.PUBLISH.distanceMaxKm) {
        wx.showModal({
          title: '距离超出允许范围',
          content: `你当前位置距履约地点约 ${Math.round(distKm)} 公里，超过 ${CONFIG.PUBLISH.distanceMaxKm} 公里。请确认履约地点，或到达当地后再发布。`,
          showCancel: false,
          confirmText: '知道了'
        });
        this.__publishLock = false;
        return;
      }
    }

    this.__publishLock = false; // 进入实际发布, 由 publishing 接管防连点
    this.setData({ publishing: true });
    this._doPublish(f, durationH, pub);
  },

  _doPublish(f, durationH, pubLoc) {
    // 幂等键: 弱网重试复用同一 id, 后端据其查重避免重复建需求
    // 草稿发布固定用草稿 _id; 无草稿用页面级缓存 uuid; 成功后置空供下一单复用新 id, 失败保留供重试
    if (!this._clientRequestId) {
      this._clientRequestId = this.__draftId || `${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
    }
    // 服务内容: 用户在选择窗勾选(≥1 项, ≤3 项); 服务端 demand-publish 还会按场景 options 再校验一次
    const contentOptions = (f.content_options || []).slice(0, Number(CONFIG.PUBLISH.contentOptionsMax) || 3);

    // 服务开始时间 → 时间戳(本地时区组时间, 兼容 iOS; iOS 不支持 new Date('YYYY-MM-DDTHH:mm:ss'))
    const dateParts = String(f.service_date).split('-');
    const timeParts = String(f.service_time).split(':');
    const startTs = new Date(
      Number(dateParts[0]), Number(dateParts[1]) - 1, Number(dateParts[2]),
      Number(timeParts[0]), Number(timeParts[1]) || 0, 0
    ).getTime();

    // 计价分支(与云端 demand-publish 同口径): 公益→fixed+后台价; 商业 fixed→fixed_price_fen; hourly→rate_fen
    const isWelfarePub = f.project_attr === 'public_welfare';
    const pricingType = isWelfarePub ? 'fixed' : (f.pricing_type === 'fixed' ? 'fixed' : 'hourly');
    let rateFen = null;
    let fixedPriceFen = null;
    if (!isWelfarePub && pricingType === 'fixed') {
      fixedPriceFen = Math.round(Number(f.fixed_price) * 100);
    } else if (!isWelfarePub) {
      rateFen = Math.round(Number(f.budget) * 100);
    }
    // 公益单价格由后台 welfare_fixed_price_fen 决定, 前端不传价(传 project_attr 让云端落库)

    // 履约地点坐标（如果用户选了点就有，否则兜底 0,0）
    const location = {
      name: f.location_name,
      address: f.location_name,
      latitude: f.latitude || 0,
      longitude: f.longitude || 0,
      city: '成都'
    };

    const params = {
      action: this.__editMode ? 'update' : 'publish',
      ...(this.__editMode ? { demand_id: this.__editDemandId } : {}),
      scene: f.scene_code,
      content_options: contentOptions,
      start_time: startTs,
      duration_h: durationH,
      location,
      service_address: f.service_address,
      // 发布地址: 新建时传真实GPS, 编辑模式传原发布地址(只读留痕不可改)
      publish_location: this.__editMode ? null : pubLoc,
      remark: `${f.title}｜${f.description}`,
      // 2026-10-18: 新增分别上报(服务端按 title/description 分别校验并拼回 remark 落库); remark 保留以兼容旧服务端
      title: f.title,
      description: f.description,
      pricing_type: pricingType,
      project_attr: f.project_attr,
      rate_fen: rateFen,
      fixed_price_fen: fixedPriceFen,
      aa_tier: f.aa_estimate,
      aa_promise_checked: true,
      disclaimer_signed: this.data.disclaimerChecked,
      match_mode: f.match_mode,
      // 人数/性别偏好此前漏发, 导致编辑"人数"等修改不生效
      headcount: f.headcount || 1,
      gender_pref: f.gender_pref || '不限',
      // W9 宠物照料授权电子确认(服务端 W9 场景强制校验; 签字图随需求上报留证)
      pet_auth_checked: this.data.petAuthChecked,
      pet_auth_signature_file_id: this.data.petAuthSignFileId || '',
      // 需求② 代他人发布: 发布类型 + 被代发人 + 手写签字授权(fileID 随需求上报服务端复算 SHA-256)
      publish_type: this.data.publishType || 'self',
      service_target: this.data.publishType === 'proxy' ? {
        name: this.data.proxyName,
        relation: this.data.proxyRelation,
        relation_note: this.data.proxyRelation === '其他' ? this.data.proxyRelationNote : '',
        phone: this.data.proxyPhone
      } : null,
      contact_phone_source: this.data.useAccountPhone ? 'account' : 'custom',
      contact_phone: this.data.useAccountPhone ? '' : this.data.contactPhone,
      proxy_authorized: this.data.publishType === 'proxy',
      proxy_signature_file_id: this.data.publishType === 'proxy' ? (this.data.proxyAuthSignFileId || '') : '',
      target_openid: this.invitePartnerOpenid || '',
      draft_id: this.__draftId || '',
      client_request_id: this._clientRequestId
    };

    // P2-7(批1): 提交前存本地快照——访客/未实名被云端拒后, 登录/实名回来或冷启动可回填
    this._savePublishSnapshot();

    callCloud('demand-publish', params).then((r) => {
      if (r.ok && r.data) {
        const demandId = r.data._id;
        this.__draftId = null;
        this._clearPublishSnapshot();  // 发布成功: 快照与 publish intent 一并清除
        this._saveRecentAddress(f, pubLoc);  // 2026-12-16 适老化: 记住本次履约地址(≤3, 本地)
        this._clientRequestId = null;  // 发布成功清除幂等键, 下一单复用新 id
        this.invitePartnerOpenid = '';
        require('../../utils/report.js').report(this.__editMode ? 'demand_update' : 'demand_publish', {
          scene: this.data.form.scene || params.scene || '',
          match_mode: (this.data.form.match_mode) || params.match_mode || ''
        });
        wx.showToast({
          title: this.__editMode
            ? '更新成功'
            : (f.match_mode === 'direct' ? '定向发布成功' : '发布成功'),
          icon: 'success'
        });
        setTimeout(() => {
          if (this.__editMode) {
            // 编辑成功 → 返回详情页(会自动 onShow 刷新)
            wx.navigateBack({ fail: () => {
              wx.redirectTo({
                url: `/pages-v2/demand-detail/demand-detail?id=${demandId}`,
                fail: () => { wx.showToast({ title: '跳转失败', icon: 'none' }); this.setData({ publishing: false }); }
              });
            }});
          } else {
            wx.redirectTo({
              url: `/pages-v2/demand-detail/demand-detail?id=${demandId}`,
              fail: () => {
                wx.switchTab({
                  url: '/pages-v2/square/square',
                  fail: () => { wx.showToast({ title: '发布成功，请在广场查看', icon: 'none' }); this.setData({ publishing: false }); }
                });
              }
            });
          }
        }, 800);
      } else {
        // 服务端门禁兜底(前端守卫漏放/缓存陈旧时):
        // 未登录/未注册 → 登录引导; 未实名 → 实名引导; 其余保持原 toast
        const bs = require('../../utils/bootstrap.js');
        if (r.code === 'publish_no_openid' || r.code === 'publish_no_user') {
          bs.gateOnboard('publish', '发布需求', { scene: this.__pendingSceneCode || '' });
        } else if (bs.isRealnameGateCode && bs.isRealnameGateCode(r.code)) {
          bs.showRealnameGuide(r.msg);
        } else {
          wx.showToast({ title: r.msg || '操作失败', icon: 'none', duration: 2500 });
        }
        this.setData({ publishing: false });
      }
    }).catch((err) => {
      console.error('[confirmPublish] cloud fail:', err);
      wx.showToast({ title: '网络异常，请重试', icon: 'none' });
      this.setData({ publishing: false });
    });
  },
  // 放弃修改(编辑模式): 二次确认后返回
  onGiveUpEdit() {
    wx.showModal({
      title: '放弃修改',
      content: '放弃本次修改？未保存的内容将丢失。',
      confirmText: '放弃修改',
      cancelText: '继续修改',
      success: (res) => {
        if (res.confirm) wx.navigateBack({ fail: () => wx.switchTab({ url: '/pages-v2/square/square', fail: () => {} }) });
      }
    });
  },

  onReserve() { require('../../utils/redline.js').reserveNotice(); }
});
