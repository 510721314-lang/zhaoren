# 健康时空（个人健康档案管理）前端接入与信息架构设计

| 项 | 内容 |
|---|---|
| 版本/状态 | v0.1 / **设计稿·未实施** |
| 日期 | 2026-12-29 |
| 依据 | [personal-health-archive-design.md](file:///c:/zhaoren/docs/jiankang/personal-health-archive-design.md) v0.2 §3/§7.2；[personal-health-archive-tasks.md](file:///c:/zhaoren/docs/jiankang/personal-health-archive-tasks.md) v0.2 T-2；[personal-health-archive-decisions.md](file:///c:/zhaoren/docs/jiankang/personal-health-archive-decisions.md) v0.1（D-01/D-03/D-11 默认假设）；`miniprogram/app.json` 实测 |
| 阶段边界 | 仅设计；**不改 `miniprogram/app.json`、不改 tabBar、不新增/修改任何页面代码**；所有拟增路径/页面数字均标「设计拟增（未落地）」 |
| 评审记录 | 已 T-9 双专家终审（[review-report.md](file:///c:/zhaoren/docs/jiankang/personal-health-archive-review-report.md)） |

## 1. 接入原则与实测基线

- 工作目录实测 `miniprogram/app.json`：**主包 20 页 + 3 个分包（`pkgAgreement` 1 / `pkgPrivacy` 1 / `pkgLow` 17）= 39 页**；`tabBar` 为 **5 项自定义 tabBar**（首页/广场/服务/消息/我的）；`preloadRule` 现有 2 条（login→agreement+privacy；profile→pkgLow）；`__usePrivacyCheck__: true`；`requiredPrivateInfos: ["getLocation","chooseLocation"]`（仅定位类）。
- 接入方式：**新增独立分包 `pkgHealth`** 承载健康时空全部页面；**不改主包页面、不改 tabBar、不改基础库/渲染引擎**。
- 命名：正式名「健康时空」；页面标题/文案统一用「健康时空」（原型中的「健康簿」为历史称呼）。
- 登录：默认 D-03 A——复用现有微信登录身份（`openid`），手机号绑定与脱敏展示设计在健康时空登录与授权页内完成（最终由 T-4 契约定稿；不新建第二套账号体系）。
- 阶段边界：本文件所有路径、注册项、入口按钮均为**设计拟增（未落地）**，实际改动须另行立项并按 `miniprogram-config-guard` 审核。

## 2. 页面清单（设计拟增 10 页，未落地）

| # | 页面路径（拟增） | 页面名称 | 层级 | 对应原型路由 | 关键能力 |
|---|---|---|---|---|---|
| 1 | `pages-v2/pkg-health/archive/index` | 健康档案首页 | 一级（内置底导第 1 项） | `#archive` | 资料时间线、搜索、时间/类型筛选、待校对角标、拍照归档入口 |
| 2 | `pages-v2/pkg-health/zhian/index` | 知安 | 一级（第 2 项） | `#chat` | 通用健康问答、当次照片解读授权与结果、参考来源、反馈 |
| 3 | `pages-v2/pkg-health/daily/index` | 日常管理 | 一级（第 3 项） | `#daily` | 血压/体重/血糖概览卡、记录入口 |
| 4 | `pages-v2/pkg-health/me/index` | 我的 | 一级（第 4 项） | `#me` | 个人资料、隐私与授权、我的反馈 |
| 5 | `pages-v2/pkg-health/upload/index` | 上传资料 | 二级 | `#upload` | 拍照/选照片（≤10 张、单张≤20MB）、开始识别 |
| 6 | `pages-v2/pkg-health/tasks/index` | 识别任务 | 二级 | `#tasks` | 任务列表、核对/重试/重新拍摄/手动整理/取消 |
| 7 | `pages-v2/pkg-health/review/index` | 核对归档 | 二级 | `#review` | 看原件、类型字段校对、必选双勾选确认归档 |
| 8 | `pages-v2/pkg-health/report/index` | 资料详情 | 二级 | `#report` | 原件分页查看、结构化内容、编辑弹层、删除 |
| 9 | `pages-v2/pkg-health/monitor/index` | 监测记录 | 二级 | `#monitor` | 类型 Tab、趋势图、手动录入/更正/删除 |
| 10 | `pages-v2/pkg-health/login/index` | 登录与授权 | 二级 | `#login` | 18+、服务协议与隐私政策、单独同意建档三项勾选；微信登录+手机绑定 |

> 拟增后理论页面数 39 + 10 = **49（设计拟增，未落地）**，不与现有 39 页混算。

## 3. 入口、返回与退出路径

| 场景 | 路径 | 说明 |
|---|---|---|
| 主入口（默认） | 主包「我的」页 `pages-v2/profile/profile` 新增「健康时空」入口行 → `wx.navigateTo({ url: '/pages-v2/pkg-health/archive/index' })`；带 `fail` 兜底 toast | D-01 默认假设；不改 tabBar；不新增主包页面 |
| 可选入口（待 T-10） | 首页服务区入口 → 同一 archive 页 | 是否新增此入口列待确认；未拍板前不设计按钮位置 |
| 返回主业务 | 二级页返回：`navigateBack`；栈深 ≤1 时 `reLaunch('/pages-v2/profile/profile')` | 页面栈上限 10 层；避免无限进入 |
| 退出健康时空 | 一级页右上/左上「返回」→ `navigateBack` 失败则 `reLaunch('/pages-v2/index/index')` | 退出后主业务状态不变 |
| 识别中离开 | 上传/核对页提示「可离开页面，稍后查看处理结果」，允许返回一级页 | 任务异步，不因离开中断 |
| 深链兜底 | 所有 `navigateTo`/`redirectTo` 必须带 `fail` 兜底 toast（core §7） | 防旧版/动态配置路径失效无反应 |

## 4. 底部导航方案（不改全局 tabBar）

- 一级 4 页（档案/知安/日常/我的）页内共用组件 `health-tab-bar`（**设计拟增（未落地）**，放 `miniprogram/components/` 或分包内 `pkg-health/components/`，由 T-2 设计、实施时定；建议分包内避免污染全局组件）。
- 切换方式：`wx.redirectTo` 到同级一级页（不叠加页面栈）；首次进入用 `navigateTo`；禁止 `switchTab`（非 tabBar 页无效）。
- 选中态：各页 `onShow` 按当前 route 同步 `active`；不依赖全局状态。
- 视觉：沿用项目浅色设计 token；安全区使用 `env(safe-area-inset-bottom)`；**实施时须 iOS/Android 真机各验一遍**滚动、安全区、字体。

## 5. `app.json` 拟增注册清单（仅设计，未实施）

```jsonc
// 设计拟增（未落地）：仅在 subPackages 末尾追加以下分包，不改现有 pages/tabBar/preloadRule 既有项
{
  "root": "pages-v2/pkg-health",
  "name": "pkgHealth",
  "pages": [
    "archive/index",
    "zhian/index",
    "daily/index",
    "me/index",
    "upload/index",
    "tasks/index",
    "review/index",
    "report/index",
    "monitor/index",
    "login/index"
  ]
}
// 可选：preloadRule 在 "pages-v2/profile/profile" 的 packages 追加 "pkgHealth"（需实测首屏体积与加载耗时后决定，默认不预载）
```

- 实施前置：按 `miniprogram-config-guard` 先审后改；不调整已有页面顺序、不改 tabBar、不改分包根、不改 `requiredPrivateInfos` 现有项。
- 包体评估：新增分包单独统计体积，确保主包维持 < 2MB、单分包 < 2MB、总包 < 20MB；实施后须跑体积实测。

## 6. 隐私与权限声明补充项（设计稿，未填报）

| 能力 | 使用页面 | 小程序后台隐私指引需补充 | 代码/配置注意 |
|---|---|---|---|
| 拍照/相册选图（`wx.chooseMedia`/`wx.chooseImage`） | upload、zhian 照片解读、review 重拍 | 「选中的照片或视频信息」「摄像头」用途说明：用于上传/解读用户主动选择的医疗资料照片 | **不得写入 `requiredPrivateInfos`**（该白名单仅限定位类 8 项，2026-10-18 实证）；相机/相册走后台隐私保护指引 |
| 微信登录/手机号绑定 | login、me | 复用现有登录与手机号相关声明；如新增手机号授权能力需补充「手机号」用途 | 手机号仅脱敏展示（`phone_mask`）；密文存储（T-3） |
| 本地相册写入/保存图片 | 无（原型未提供下载/保存到相册） | 不新增 | 若后续加「保存原件」再评估 |
| 定位/麦克风/通讯录 | 无 | 不新增 | 不得顺手申请 |

> 隐私指引须**一次性完整申报**（避免分轮审核）；变更会触发重新审核，未过审前真机相关接口可能被拦截。

## 7. 页面 → 云函数/action 映射（拟定；T-4 定稿）

| 页面 | 拟定调用（`health-action`） |
|---|---|
| archive | `profile_get`、`document_list`、`task_list`（待校对角标） |
| upload | `upload_prepare`、`upload_confirm`、`task_list` |
| tasks | `task_list`、`task_retry`、`task_cancel`、`task_manual`、`document_detail` |
| review | `review_get`、`review_save`、`review_archive` |
| report | `document_detail`、`document_update`、`document_delete`、`task_list` |
| zhian | `chat_history`、`chat_send`、`photo_read_consent`、`photo_read_save_result`、`chat_feedback` |
| daily | `metric_list` |
| monitor | `metric_list`、`metric_create`、`metric_update`、`metric_delete` |
| me | `profile_get`、`profile_save`、`consent_get`、`consent_save`、`ticket_list`、`ticket_create` |
| login | `profile_get`、`consent_save`、`profile_save`（手机绑定/18+ 校验走 `user-login` 既有能力或 T-4 定稿） |

> action 名称/入参/错误码以 T-4 `personal-health-archive-api-contract.md` 为唯一权威源；本表为信息架构视角占位，不作为契约。

## 8. 旧口径订正清单（design v0.1 → v0.2 实测）

| 项 | 旧口径（v0.1/旧文档） | 实测口径（2026-12-29，`miniprogram/app.json` 等） |
|---|---|---|
| 小程序页面数 | 45 页 | **39 页**（主包 20 + 3 分包 1/1/17） |
| tabBar 项数 | 4 项 | **5 项**自定义 tabBar（首页/广场/服务/消息/我的） |
| 数据库集合数 | 38 / 31 | **39 集合**（`init-db` 声明 32 + 运行时 7） |
| 后台视图数 | 32 个 | **34 个 `.vue`**（含 Layout/Login/4 面板组件，口径注明） |
| `admin-action` action 文件 | 33 个 | **35 个 `action_*.js`** |
| 云函数目录 | 21 个 | **22 个目录**（21 云函数 + `_shared`） |
| 健康档案域设计出处 | 误引 `docs/specs/health-cms/spec.md` | v6.4 手册 **§17 / §22 / §23**（`docs/specs/health-cms/spec.md` 为 CMS 归档，非健康档案域） |

> 注：`docs/ARCHITECTURE.md`、`docs/DATA_MODEL.md` 的上述旧数字已于 2026-12-30 按本表实测口径订正（docs 提交）；其余机械数字仍为 2026-11-08 快照，以 app.json/目录实测为准。

## 9. 待确认项

| 编号 | 事项 | 默认假设/责任方 | 落点 |
|---|---|---|---|
| IA-1 | 是否新增首页服务区入口 | 默认不新增，仅「我的」入口；待 T-10 | D-01 |
| IA-2 | 血糖场景枚举展示文案 | 按 design §12.1 U-03；产品确认 | T-3/T-4 |
| IA-3 | 趋势图是否同时展示舒张压 | 默认双线；产品确认（U-07） | T-2/T-4 |
| IA-4 | 分包内组件 vs 全局组件 | 默认分包内，避免污染全局组件；实施时评审 | T-2 实施评审 |
| IA-5 | 手机号绑定链路复用 vs 新增 | 默认复用既有 `user-login` 能力（D-03 A）；T-4 定稿 | T-4 |
