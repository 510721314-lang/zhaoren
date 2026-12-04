# 健康养生资讯 CMS 架构方案（C 路线 · 自建运营壳 + 文档模型原样落地）

> 日期：2026-11-30 ｜ 性质：架构存档（会话收尾留痕）+ 实施依据
> 需求依据：[健康养生资讯CMS权限与发布流程优化方案_V3.1_整合版](../健康养生资讯CMS权限与发布流程优化方案_V3.1_整合版.md)（下称「需求文档」，2798 行）
> 基线：HEAD `c307b0cc`（origin 一致，AHEAD=0）；`npm run verify:offline` EXIT=0（A/B 473 / 用例 1264 / SILENT-CATCH 200·80 / SHARED SYNC ALL OK）；规则配额 inject 18805B（余 651B，max§ 48）
> 状态：**方案已拍板，未动任何代码**；规格见 [spec.md](../specs/health-cms/spec.md)

---

## 1. 目标

为「找人帮忙」小程序新增健康养生资讯域：运营侧可管理文章/分类/标签/作者、执行三级审核与发布、从外部站点采集备选稿；读者侧在小程序内浏览文章列表与详情。

约束前提（用户 2026-11-30 拍板）：
1. 数据模型、状态机、三级审核、采集**全部照需求文档落地**；
2. 文档的 **16 个集合、11 个云函数、三层权限的第 2/3 层原样保留**；
3. 第 1 层「CloudBase CMS 界面」替换为现有 **admin-web**；
4. 运营身份新建**独立内容账号体系**（编辑 / 主编 / 总编），与 `admin_accounts` 的 R1/R2/R3 解耦；
5. 小程序首期**只做读者端**列表/详情；采集**本期做**；
6. `app.json` 只追加读者端分包，不动 tabBar（已书面授权，仅追加）。

## 2. 结论

### 2.1 路线：C（文档业务层不动，壳替换）

```
┌ 运营端：admin-web（Vue3 + Element Plus + Vite）新增「内容中心 → 养生资讯」模块
│   登录：独立内容账号（content_users）+ 独立会话域（scope=content）
│   页面：文章/备选稿/审核台/采集/分类标签作者/敏感词/审计（只读）
│   边界：表单不渲染 status 等流程字段（替代 CMS「字段隐藏」），写操作全部走云函数
├ 云函数：11 个（api-submit / api-review / api-draft-save / api-draft-claim /
│   api-draft-submit / api-draft-publish / api-crawl / api-publish-scheduler /
│   api-user-manage / api-articles / api-notify）——唯一状态写入方
├ 第 2 层：CloudBase 自定义角色 + 数据模型行列权限（原样保留，可配置则配，不可用则以安全规则兜底）
├ 第 3 层：common/auth.js 权限引擎 + common/state-machine.js 状态机（唯一真相源）
├ 数据：16 个集合（见附录 A）
└ 读者端：小程序新分包 pages-v2/pkg-health（列表 / 详情），只读 api-articles
```

### 2.2 为什么 CMS 不能再用（实测，2026-11-30）

| 探测 | 命令 | 回执 |
|---|---|---|
| 扩展市场仍在架 | `tcb api tcb DescribeExtensions` | `CMS内容管理系统 tcb-ext-cms-1ingrAPa v2.13.11`、`内容管理（CMS） wx-ext-cms-9hUkEQqN v2.13.19（最后更新 2024-02-01）` |
| 安装接口 | `tcb api tcb CreateExtension` | **`ActionOffline`：`tcb接口180天无调用`** |
| 变更接口 | `tcb api tcb ModifyExtension` | **`ActionOffline`** |
| 其他动作 | `InstallExtension` / `DeployExtension` | `InvalidAction`（不存在） |
| 当前环境 | `listCollections` | 43 个集合，**无任何 `*-ext-cms-*`**（未安装） |

结论：CLI/OpenAPI 已无安装通道，控制台手动安装是唯一路径且模块停维（需求依据的既有调研结论一致）→ 采用 C 路线。

## 3. 证据（现有工程可复用面）

| 复用点 | 证据 |
|---|---|
| 后台壳与菜单 | `admin-web-frontend/src/router/index.js` L30-L33 已有「内容中心」（博客/评论管理） |
| 后台登录/会话/角色 | `cloudfunctions/admin-action/index.js` L394-L418（会话 token → 账号 → 角色）；`authz.js` L5-L15（R1/R2/R3 与 `ROLE_GRANTS`） |
| 后台网关 | `cloudfunctions/admin-web/index.js` L2-L29（`admin_web_key` + SPA + proxy，硬超时 15s） |
| 云函数分发约定 | `cloudfunctions/order-action/index.js` L458-L584（`action_*.js + HANDLERS + ctx`） |
| 共享模块与门禁 | `cloudfunctions/_shared/`（21 个 sync 脚本）+ `scripts/check-shared-sync.js` |
| 审计 | `cloudfunctions/_shared/audit.js` → `audit_log` |
| 读者端页面先例 | `miniprogram/app.json` L21-L23（已有 blog 三页）；tabBar 5 项 L86-L99 |
| 内容安全实践 | `blog-action` 发布链路已接内容安全校验（可复用调用方式） |

## 4. 改动与提交（计划，未执行）

| 阶段 | 产出 | 预计触及 | 授权点 |
|---|---|---|---|
| 0 探针 | 第 2 层可用性实测（数据模型/自定义角色）、CloudBase 配额余量、个人版限制回执 | 只读 | 无 |
| 1 底座 | 16 集合 + 索引 + 安全规则（业务集合 `write:false`）+ 种子（分类/标签/作者/双词表/角色） | `init-db` 或一次性脚本 | 写库需单独授权 |
| 2 账号 | `content_users` + 会话域 + admin-web 登录页/权限守卫 | 新增 2-4 文件 | 需授权 |
| 3 引擎 | `_shared/health-auth.js`、`health-state-machine.js`、`health-operator.js`、`health-sanitize.js` + 11 个函数 | 新增 ~30 文件 | 需授权 |
| 4 后台 | 内容中心 6 个页面（文章/备选稿/审核台/采集/基础数据/审计） | 新增 ~8 文件 | 需授权 |
| 5 读者端 | 分包 2 页 + `api-articles` 对接 + `app.json` 追加 | 新增 ~7 文件 + app.json 4 行 | app.json 已授权 |
| 6 采集 | 白名单/robots/队列/去重/图片转存 + 2 个触发器 | 随阶段 3 | 部署需授权 |
| 7 联调 | 7 条链路 + 故障演练 + 门禁 | — | — |

## 5. 与建议不一致处（用户拍板）与已接受风险

> 上一轮我建议「方案 B：3 个域函数 + 复用 admin_accounts + 采集后置 + 3 角色」。用户拍板改为下列各项，**风险按「已接受」记录并建档**，后续不再重复劝阻。

| # | 拍板 | 我原建议 | 已接受风险 / 缓释 |
|---|---|---|---|
| R1 | 用文档 16 集合 | 首期 9 集合 | 集合数量多、索引与权限配置成本高；采集链路未上线前 `crawl_*`/`draft_pool` 为空表空转。缓释：阶段 1 建集合时标注「二期启用」，安全规则先按最严配置 |
| R2 | 用文档 11 个云函数 | 3 个域函数 | 每个新函数需过 `check-handlers`/`check-index-ledger`/`check-gate-mounts`/测试清单登记，且共享模块要复制 11 份。缓释：统一由 sync 脚本派生，禁止手改副本 |
| R3 | 三级审核=编辑/主编/总编（3 角色） | 加独立「审核医师」角色 | 文档的 `reviewer`（医师）职责并入主编 → **敏感稿医学复核与发布审批同人**，医学合规护栏弱化。缓释：`article.medical_review` 权限点独立存在，二期加 1 个角色即可启用，不改状态机 |
| R4 | 采集本期做 | 采集二期 | 版权/合规（最高风险）+ 解析器脆弱 + 新增 `cheerio` 依赖 + 配额消耗。缓释：白名单强制 `remark` 授权说明、robots 原文留证、`keep_only` 不整篇搬运、定时器 30min/≤10 条 |
| R5 | 独立内容账号体系 | 复用 `admin_accounts` | 两套登录（两套密码策略/锁定/找回）、两套审计归口、运维成本翻倍。缓释：会话复用 `admin_web_sessions` 加 `scope='content'`，不新增第 17 个集合；后台入口独立分区 |
| R6 | 第 1 层换 admin-web | 同 | 失去 CMS「字段在界面消失」的原生能力，需自建「表单不渲染流程字段 + 云函数字段白名单」双重替代。缓释：后台表单按白名单渲染；所有写走云函数 |
| R7 | 第 2 层原样保留 | 同 | 数据模型列权限有官方 bug #1101；个人版是否支持自定义角色未验证。缓释：阶段 0 探针；不可用则仅保留安全规则 `write:false`（安全边界仍由第 3 层承担） |

### 5.1 与现有工程的命名/实现冲突（已记录，按下列处置）

| 冲突 | 说明 | 处置 |
|---|---|---|
| `users` | 文档 `users`=运营账号，但线上已有 `users`（小程序用户，43 集合之一） | 供应商账号表改名 **`content_users`**，字段按文档 3.3.3 落地（`cmsUid`/`bindToken` 保留但闲置，无 CMS 可绑） |
| `audit_logs` | 文档独立审计表，现网已有 `audit_log` | 按「原样保留」新建 `audit_logs`（内容域专用），**接受双审计表**；后台「行为审计」页不混查 |
| `api-notify` | 原为 CMS Webhook 接收，C 路线无 CMS 来源 | 保留函数（invoke=false + 内部密钥），改作「后台内容变更事件 → 企业微信通知」入口，不留死代码 |
| `common/*.js` | 文档要求复制进每个函数目录 | 规范源放 `cloudfunctions/_shared/health-*.js`，sync 脚本派生 + `check-shared-sync` 守护（与项目纪律一致） |
| 触发器 | 文档 2 个定时器 | 分别挂在 `api-crawl`（30min）与 `api-publish-scheduler`（5min），满足「同一函数只允许一个触发器」 |
| 运行时 | 文档依赖 `cheerio` | 函数 `package.json` 增依赖，部署前须云端安装；沿用 `wx-server-sdk` 现有版本策略 |

## 6. 未决项（进入规格阶段需确认的细节）

1. 第 2 层数据模型/自定义角色在个人版的可配性（阶段 0 实测回执）。
2. `content_users` 密码策略（长度/错误锁定/重置方式）是否沿用 `admin_accounts` 现有实现。
3. 读者端入口位置（首页宫格 / 服务页），涉及非受保护页面改动，需另批。
4. 采集首批白名单站点（需你提供授权说明，否则 `enabled=false` 不可采）。
5. 企业微信机器人 webhook（`notify_config`）是否已有可用地址。

## 7. 下次入口

- 规格：[spec.md](../specs/health-cms/spec.md) → [tasks.md](../specs/health-cms/tasks.md) → [checklist.md](../specs/health-cms/checklist.md)
- 读者端设计：[ui-reader.md](../specs/health-cms/ui-reader.md)
- 实施起点：阶段 0 探针（只读），完成后出回执再动阶段 1。

---

## 附录 A · 16 个集合（文档原样，`users`→`content_users`）

| # | 集合 | 用途 | 客户端规则 |
|---|---|---|---|
| 1 | health_articles | 正式文章 | read: true / write: false |
| 2 | draft_pool | 采集备选稿 | read: auth != null / write: false |
| 3 | review_tasks | 审核待办 | read: auth != null / write: false |
| 4 | health_categories | 分类 | read: true / write: false |
| 5 | health_tags | 标签 | read: true / write: false |
| 6 | health_authors | 作者/署名 | read: true / write: false |
| 7 | content_users | 运营账号（原 `users`） | read: false / write: false |
| 8 | admin_roles | 角色→权限点 | read: false / write: false |
| 9 | audit_logs | 内容域审计 | read: false / write: false |
| 10 | crawl_sources | 采集源白名单/robots/选择器 | read: false / write: false |
| 11 | crawl_configs | 采集任务配置 | read: false / write: false |
| 12 | crawl_tasks | 采集队列 | read: false / write: false |
| 13 | crawl_logs | 采集日志 | read: false / write: false |
| 14 | sensitive_words | 疗效词（进医师/主编复核） | read: false / write: false |
| 15 | ad_law_words | 广告法红线词（直接拒绝） | read: false / write: false |
| 16 | notify_config | 企业微信通知配置 | read: false / write: false |

## 附录 B · 11 个云函数（文档原样）

| 函数 | invoke | 动作 |
|---|---|---|
| api-articles | `true` | list / detail（仅 published，viewCount 原子自增） |
| api-submit | `auth != null` | submit |
| api-review | `auth != null` | review_l2 / reject / review_l3_reject / medical_approve / approve / schedule / offline / online / recall / list_todo |
| api-draft-claim | `auth != null` | claim / release（条件更新防竞态） |
| api-draft-save | `auth != null` | save（乐观锁 + 双词表复扫 + 净化） |
| api-draft-submit | `auth != null` | submit（version 校验 409） |
| api-draft-publish | `auth != null` | review_l2 / reject / final_reject / medical_approve / approve（事务发布） |
| api-crawl | `false`（定时 + 内部） | single / batch / sources_upsert / timer |
| api-publish-scheduler | `false`（定时） | timer |
| api-user-manage | `auth != null` | upsert / disable / bind / list / whoami |
| api-notify | `false` | 内部事件通知（原 CMS Webhook 位） |

## 附录 C · 状态机（两条链路同构，文档 3.4 原样）

- 文章：`draft → reviewing → final_review → published`；`reviewing → rejected`；`final_review → scheduled → published`；`published ↔ offline`；`published → reviewing`（recall，清签署）；`final_review → reviewing`（终审退回）。
- 备选稿：`pending → editing → reviewing → final_review → published`；`reviewing → editing`（驳回）；`reviewing/final_review → rejected`（永久驳回）；`pending ↔ editing`（release）。
- 硬断言：`notSelf`（复审≠作者、终审≠复审）、`medical_gate`（敏感稿未签不得发布）、`meta`（categoryId/cover 必填）、`version`（乐观锁 409）、`clientToken`（幂等）。

## 附录 D · 三层权限在 C 路线下的映射

| 层 | 文档设计 | C 路线实现 |
|---|---|---|
| 第 1 层 | CMS 界面可见性闸门 | admin-web：按角色渲染菜单/按钮；流程字段不进表单；列表不返回 `status` 可编辑控件 |
| 第 2 层 | CloudBase 自定义角色 + 行列权限 | 原样保留；阶段 0 实测可用性，不可用则只保留安全规则 |
| 第 3 层 | 云函数状态机 | 原样：`health-auth` 权限点 + `health-state-machine` 迁移表 + 审计 |

## 附录 E · 门槛与门禁影响

- 新增 11 个函数：需在 `check-handlers`、`check-index-ledger`、`check-gate-mounts`、`scripts/test-manifest.json` 登记；不允许空 catch（`[NEW-SILENT-CATCH]`）。
- 新增 `_shared/health-*.js`：需配 sync 脚本（含非 ASCII 须带 BOM，`check-ps1-bom`）并让 `check-shared-sync` 通过。
- `app.json`：仅追加 1 个 subPackages 条目（2 页），不改 tabBar/已有 pages；改后须重编译并回归登录/首页/分包加载。
- 规则配额余 651B：本次经验与细则一律落 docs/技能，不新增 core 条款。
