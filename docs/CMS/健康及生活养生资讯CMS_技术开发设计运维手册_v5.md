# 健康及生活养生资讯 + 社区 CMS · 技术开发 / 设计 / 运维手册

> 版本：**v5.0** ｜ 日期：2026-12-01 ｜ 状态：设计定稿，代码未实施
> 基线关系：**v3.0 全量继承 + v4.0 社区域与对接域 + v5.0 健康档案域与体质检测（本期新增实施）**。v2.0 作废存档，一切以 v5.0 为准。
> 适用对象：接手开发（TRAE）、后台运营、审核岗、社区运营、运维
> 阅读顺序：第 1–2 章（需求基线与总体架构）→ 第 3–6 章（权限/数据/接口/状态机）→ **第 7–10 章（UGC 与对接，本次核心）** → 第 11–14 章（合规/运维/验收/计划）→ **第 17–24 章（健康档案与体质检测，本次核心）**

---

## 0. 文档说明

### 0.1 本手册的定位与来源裁决

| 来源材料 | 处置 |
|---|---|
| `yb健康养生资讯cms_技术开发设计运维手册_v3.md`（v3.0） | **全量继承为 PGC 基线**：资讯 PGC、三级审核、采集发布、富文本编辑器（8.1A）、广告域、独立内容账号域、TRAE 规范。原章节号继续有效，本手册只重述关键决策并标注「继承 v3.0」 |
| `zp健康养生资讯cms_技术开发设计运维手册_v2.md`（v2.0） | **作废存档**。v3.0 为其超集（含附录 G/H 口径对照、`contentRaw` 命名统一等），两者冲突处以 v3.0 为准 |
| 本次新需求（2026-12-01 用户拍板） | ① UGC 社区由「不在本期」**改为本期实施**（v3.0 第 1.4 节相应作废）；② 新增「找个人帮忙」对接域；③ 后台管理与用户管理体系独立于原小程序管理后台（v3.0 已具备，本手册固化并扩展） |
| v3.0 附录 G（通用 CMS 能力基线） | 升级为**实现规格参考**：其中社区 UGC 模块（4.1–4.3 节）、审核工作流（4.3/4.4 节）、社区运营管理（5.1–5.6 节）、用户管理（7.1–7.3 节）的条目，在本手册第 4–10 章全部落地为云开发实现 |

**冲突裁决**：本手册 v4.0 > v3.0 > v2.0；业务规则与工程实现冲突时，以本手册第 1.4 节能力取舍表与第 14 章实施计划为准。

### 0.2 真值优先级

云端回读 > 仓库台账（HANDOFF / CHANGELOG / REGISTRY）> 本手册 > 历史对话。发现不一致时先回读云端，再回写台账与本文。

### 0.3 阅读者速查

| 你是 | 先看 |
|---|---|
| 后端开发 | 第 3、4、5、6 章 + v3.0 的 8.1A.4（净化链路）+ **第 9 章（UGC 安全）** |
| 后台前端 | 第 3、5、8 章 + **8.1（社区运营模块）** + v3.0 的 8.1A |
| 小程序前端 | 第 5、8 章 + **8.2/8.3（社区端与 UGC 发布器）** + **8.4（对接组件）** |
| 运营 / 审核 / 社区运营 | 第 3、6、7 章 + **第 9 章（社区治理）** |
| 运维 | 第 12 章 + v3.0 第 10 章 |
| 在 TRAE 中实施 | 第 14 章 + v3.0 第 14–15 章 |

### 0.4 版本变更记录

| 版本 | 日期 | 变更 |
|---|---|---|
| v1.0–v3.0 | 2026-12-01 | 见 v3.0 手册 0.4 节（架构基线、16 集合、11+2 函数、状态机、富文本 8.1A、附录 G/H） |
| **v4.0** | 2026-12-01 | ① **UGC 社区域转入本期**：新增 12 集合、8 云函数、UGC 状态机（机审先行）、社区治理与处罚、UGC→PGC 精选互通；② **新增「找个人帮忙」对接域**：2 集合 + 3 云函数 + 松耦合对接层（服务卡片/求助帖/导流回流），只读对接不碰订单；③ 独立后台与用户管理固化：内容账号域扩展 2 角色 + UGC 权限点；④ 全量能力对照表、配额增量测算、阶段 9–12 实施计划、U/S 组验收清单 |

### 0.5 TRAE 协作速查

| 在 TRAE 中要做的事 | 先读 |
|---|---|
| 新增 / 修改云函数 | v3.0 第 14、15 章 + 本手册 5.2/5.3 |
| 新增 UGC 集合 / 索引 / 安全规则 | 本手册 4.2 + v3.0 10.2 |
| 新增社区后台页面 | 本手册 8.1 + v3.0 14.3 模板 |
| 新增小程序社区页面 | 本手册 8.2/8.3 + v3.0 14.3 |
| 对接「找个人帮忙」 | **本手册第 10 章**（先做 10.4 探针） |
| 部署 / 回滚 / 线上排查 | 本手册 12 章 + v3.0 第 10、16 章 |

---

## 1. 需求基线与 CMS 边界

### 1.1 本次需求与 v3.0 的差异（用户拍板，最高优先级）

| # | 需求 | v3.0 状态 | v4.0 处置 |
|---|---|---|---|
| N1 | 方向：健康及生活养生**资讯 + 社区** | 资讯本期，社区不在本期 | 社区 UGC 转入本期，见第 7–10 章 |
| N2 | **UGC**（必备） | 不在本期，由存量 `blog_*` 承载 | **新建 `community_*` / `ugc_*` 集合域实施**（1.5 节说明不基于 `blog_*` 的理由），本期落地 |
| N3 | **站外内容采集、发布**（必备） | 已设计（`api-crawl` 全链路） | 继承 v3.0 第 7.2 节，无改动 |
| N4 | **富文本编辑器，支持 HTML 内容**（必备） | 已设计（WangEditor 5 + 白名单 + 双层净化） | 继承 v3.0 8.1A；**UGC 端不开放 HTML**（9.1 节关键安全决策） |
| N5 | 部分内容对接小程序「**找个人帮忙**」 | 未涉及 | 新增对接域，见第 10 章（松耦合：卡片引流 + 求助帖 + 回流统计，不做订单写操作） |
| N6 | 后台管理、用户管理体系独立，与原小程序管理后台分离 | 已具备（`content_users` + `scope=content`，与 R1/R2/R3 隔离） | 固化并扩展：新增 2 个社区角色 + UGC/对接权限点，仍走同一隔离机制（3.1 节） |
| N7 | 前端及后台支持微信小程序 CMS 常见主要功能 | 附录 G 已对照 | 1.4 节给出全量能力落地对照表 |

### 1.2 现有系统组成（继承 v3.0 第 1.1 节）

| 层 | 现状 | 关键文件 |
|---|---|---|
| 小程序 | 原生小程序，主包 680KB，5 个 tabBar | `miniprogram/app.json` |
| 云函数 | `index.js + action_*.js + HANDLERS` 分发；共享模块 `_shared` + sync 脚本 | `cloudfunctions/_shared/` |
| 云数据库 | 文档型数据库，现有 43 个集合（**存量禁止修改**） | `init-db` / 控制台 |
| 管理后台 | Vue 3 + Element Plus + Vite，已有「内容中心」菜单 | `admin-web-frontend/src/router/index.js` |
| 后台网关 | `admin-web` 云函数：会话校验 + SPA + 代理（15s 超时） | `cloudfunctions/admin-web/index.js` |
| 权限 | 管理后台 R1/R2/R3（`admin_accounts`）——**与 CMS 内容域完全隔离** | `cloudfunctions/admin-action/authz.js` |
| 审计 | 内容域统一写 `audit_logs` | `cloudfunctions/_shared/audit.js` |
| 门禁 | `npm run verify:offline`（24 道静态检查 + 场景自测 + 单测） | `scripts/` |

### 1.3 CMS 总边界（v4.0）

```
读者端小程序（原生）
  ├ 分包 pages-v2/pkg-health        资讯列表 / 详情 / 搜索 / 广告位 / towxml 富文本渲染（继承 v3.0）
  ├ 分包 pages-v2/pkg-community     社区：圈子 / 帖子 / 评论 / 话题 / 消息 / 个人主页（本期新增）
  └ 组件：服务卡片 <service-card> / 求助入口（对接「找个人帮忙」，本期新增）
        │  invoke:true（游客可读）/ auth!=null（登录写）
        ▼
┌ CMS 内容账号域（scope=content，独立于原管理后台 R1/R2/R3）────────────┐
│ 运营端 admin-web「内容中心」菜单                                        │
│  PGC：资讯列表 / 编辑发布 / 三级审核台 / 基础数据 / 采集 / 广告（继承） │
│  UGC：帖子管理 / 评论管理 / 举报台 / 处罚台 / 圈子话题 / 机审队列（新增）│
│  对接：服务卡片管理 / 导流统计（新增）                                  │
│  账号：content_users（editor/chief_editor/publisher/                   │
│        community_operator/sysadmin）+ admin_web_sessions(scope=content)│
└──────────────────┬─────────────────────────────────────────────────────┘
                   ▼
24 个云函数（唯一状态写入口）= 11 内容 + 2 广告（继承） + 8 UGC + 3 对接（新增）
        │
        ├ _shared/health-auth.js（权限点）          ├ _shared/health-sanitize.js（净化，UGC 用 ugc 档）
        ├ _shared/health-state-machine.js（状态机） ├ _shared/community-machine.js（UGC 状态机）★新增
        └ _shared/health-html-profile.js（白名单唯一真源）
                   ▼
云数据库：内容域 16 + 广告域 4 + UGC 域 12 + 对接域 2 = 34 个 CMS 集合（全部新增，不动存量 43 个）
定时器：api-crawl(30min) / api-publish-scheduler(5min) / api-ugc-admin.timer(10min，机审补偿)★新增
```

**本期范围**：养生资讯 PGC（原创 + 采集）、三级审核、发布/下架、读者端浏览与搜索、广告位、**社区 UGC（圈子/帖子/评论/话题/互动/举报/处罚/消息）、机审+人审、精选转稿互通、「找个人帮忙」对接（卡片/求助帖/回流）**。
**不在本期**（二期，见 14.2）：私信、积分商城、创作者收益、直播间、审核会签/申诉/抽检、版本快照回滚、ES 检索、多租户、`blog_*` 存量迁移。

### 1.4 能力分级与本期取舍（全量对照）

> 覆盖 v3.0 附录 G 通用 CMS 能力基线的全部条目；「本期实施」= 本手册有实现级设计。

| 能力 | 级别 | v4.0 状态 |
|---|---|---|
| 资讯列表 / 详情 / 搜索 / 分享 / 阅读埋点 | 核心 | 本期实施（继承 v3.0） |
| 三级分类 + 标签体系 | 核心 | 本期实施（继承） |
| 采集源 / 素材池 / 三级去重 / 机审 / 版权三档 | 核心 | 本期实施（继承 v3.0 第 7.2 节） |
| 富文本编辑器（HTML 白名单 + 双层净化 + Health Lemon 块） | 核心 | 本期实施（继承 v3.0 8.1A） |
| 三级审核 / 定时发布 / 撤回 / 下架 / SLA | 核心 | 本期实施（继承） |
| **UGC：圈子板块（列表/详情/加入退出/公告）** | 核心 | **本期实施（4.2/5.2/7.1）** |
| **UGC：帖子（图文/纯文字/投票/提问/求助，草稿箱，图片≤9）** | 核心 | **本期实施** |
| **UGC：评论（两级回复）/ 点赞 / 收藏 / 分享** | 核心 | **本期实施** |
| **UGC：话题 # 系统（聚合页/热度）** | 核心 | **本期实施** |
| **UGC：关注 / 粉丝 / 个人主页（发布/获赞 Tab）** | 核心 | **本期实施** |
| **UGC：机审（msgSecCheck/imgSecCheck）+ 人审队列 + 双词表** | 核心 | **本期实施（9.1）** |
| **UGC：举报处理中心（帖子/评论/用户）** | 核心 | **本期实施（7.3）** |
| **UGC：用户处罚（禁言/封禁/违规计数/解除）** | 核心 | **本期实施（9.3）** |
| **UGC：消息中心（互动/审核结果/系统，红点）** | 核心 | **本期实施（不含订阅消息推送，二期）** |
| **UGC 精选转 PGC（社区→资讯互通）** | 核心 | **本期实施（7.4）** |
| UGC @提及通知 | 核心 | 本期实施（站内消息；不实现跨用户搜索提及，仅精确 @ 已互动用户） |
| @提及全文检索 / 热搜榜单 | 进阶 | 二期 |
| 私信（一对一） | 可选 | **不在本期**（合规风险与审核成本高） |
| 创作者入驻 / 数据看板 / 收益提现 | 可选 | 不在本期 |
| 积分 / 签到 / 积分商城 | 可选 | 不在本期 |
| 订阅消息推送 | 核心（通用） | 二期（notify_config 已预留通道字段） |
| 广告位 / 广告管理 / 资质合规 | 本次新增 | 本期实施（继承 v3.0） |
| 数据统计（内容/广告/社区报表） | 核心 | 本期做内容+社区基础报表；用户画像不做 |
| Banner/弹窗公告/渠道码 | 进阶 | 社区公告本期做（圈子+全站）；弹窗与渠道码二期 |
| 前台用户管理（列表/详情/处罚） | 核心 | 本期实施（社区档案域，只读引用 `users`，不改存量集合） |
| 版本快照 / 回滚 | 核心（通用） | 二期 |
| 审核引擎化（会签/转交/申诉/抽检） | 进阶 | 二期（`review_tasks` 字段已预留） |
| 多人实时协同编辑 | 进阶 | 不在本期 |

### 1.5 与存量 `blog_*` 社区的关系（重要裁决）

v3.0 曾以「已有 `blog_*` 动态社区」为由把 UGC 排除在本期外。v4.0 需要的是**受 CMS 完整治理的 UGC**（机审队列、举报、处罚、精选转稿、权限点），而存量 `blog_*` 存在三个不可控点：

1. **结构不可控**：手册硬约束「存量 43 集合禁止修改」，`blog_*` 无法按需加索引与治理字段；
2. **链路不可控**：`blog_*` 的读写链路在小程序端直连数据库，绕过云函数净化与审计，不符合「唯一状态写入口」原则；
3. **责任不可控**：健康领域 UGC 必须留机审与人审凭证，`blog_*` 无此设计。

**裁决**：新建 `community_*` / `ugc_*` 独立集合域承载本期 UGC；`blog_*` 保持只读不动，其内容是否迁移走二期评估（14.2）。小程序内既有动态社区入口是否切换到新社区，属「入口改造另批」事项（见 14.1 阶段 9）。

---

## 2. 总体方案（C 路线 + 两域扩展）

### 2.1 架构分层与职责（继承 v3.0 第 2 章，扩展两域）

| 层 | 职责 | v4.0 变化 |
|---|---|---|
| 第 1 层 界面 | admin-web 按权限点渲染菜单/按钮 | 新增社区运营、举报台、处罚台、服务卡片 4 组菜单 |
| 第 2 层 数据库 | 安全规则 `write:false`（全部 CMS 集合，客户端零直写） | 新增 13 集合同样全 `write:false`（11.1） |
| 第 3 层 云函数 | 权限点 + 状态机 + 净化 + 审计，**唯一安全边界** | 新增 `community-machine.js`；UGC 落库前仍过 `health-sanitize`（ugc 档） |

### 2.2 为什么不用 CloudBase CMS 扩展（继承 v3.0 第 2.2 节）

2026-11-30 实测：`wx-ext-cms` 扩展 `CreateExtension/ModifyExtension` 已 `ActionOffline`，控制台手动安装是唯一路径且模块停维（v2.13.19，2024-02-01 后未更新）。结论不变：CMS 界面由 admin-web 承担，UGC 模块同域建设，不引入第三方 CMS。

### 2.3 UGC 与 PGC 的关键差异（设计基线）

| 维度 | 资讯 PGC | 社区 UGC |
|---|---|---|
| 内容来源 | 编辑/采集，后台账号域 | 小程序用户，openid 身份 |
| 正文格式 | HTML（白名单净化，`content`/`contentRaw` 双字段） | **纯文本 + 图片，不开放 HTML**（9.1）；落库前仍过 ugc 档净化 |
| 审核 | 三级人审（编辑→主编→总编）+ 敏感稿医学复核 | **机审先行**（msgSecCheck/imgSecCheck + 双词表），pass 快速发布，review 转人工，risky 拦截（9.1） |
| 时效 | 定时发布、SLA 24h/12h | **先发后审为主**（可配 `toughMode` 先审后发），发布延迟秒级 |
| 身份 | `content_users` 会话 | `users` openid + `community_profiles` 治理档案 |
| 写入口 | 11 内容函数 + 2 广告函数 | 8 UGC 函数（`auth != null`） |
| 计数 | `viewCount` `_.inc` | 点赞/评论/成员数等全部 `_.inc` 原子自增 + 节流 |
| 审计 | `audit_logs`（content 动作） | 同一 `audit_logs`，`action` 前缀 `ugc_` / `community_` |

---

## 3. 角色与权限

### 3.1 内容账号域（独立体系，v4.0 扩展）

账号表 `content_users`，会话 `admin_web_sessions(scope='content')`——与原小程序管理后台 R1/R2/R3 的会话、权限、动作完全隔离：**content 会话调用 R1-R3 的 action 一律 403，反之亦然**（v3.0 第 9.1-3 节）。C 端用户身份始终是小程序 `users`（openid），CMS 只读引用、处罚动作写 `community_profiles` / `community_bans`，不改 `users`。

| 角色键 | 名称 | 职责 | v4.0 变化 |
|---|---|---|---|
| `editor` | 编辑 | 认领备选稿、清洗改写、提交审核；UGC 精选转稿的编辑加工 | 继承 |
| `chief_editor` | 主编 | PGC 复审 + 医学复核签署；UGC 人审复核、举报裁定 | 新增 UGC 权限点 |
| `publisher` | 总编 | 终审发布、下架、撤回、采集配置、账号管理；精选转稿终审 | 继承 |
| **`community_operator`** | 社区运营 | UGC 日常治理：帖子置顶/加精/删除、评论删除、举报处理、禁言/封禁执行、圈子与话题维护、社区公告 | **新增角色** |
| `sysadmin` | 系统管理员 | 账号与配置维护（含 `community_config`、词表），不做业务审核 | 扩展管辖范围 |

### 3.2 权限判定五步（继承 v3.0 第 3.2 节，全函数统一）

`resolveOperator(scope)` → `checkPerm(权限点)` → FSM.assert（迁移+require）→ 业务事务 → 审计 + 通知。

- PGC 域 `scope=content`；UGC 读者端动作 `scope=community`（身份=openid，校验登录 + 禁言/封禁状态）。
- **UGC 写链路固定顺序（不可调换）**：`resolveOperator → 禁言/封禁检查 → 频控检查 → sanitize(ugc 档) → 双词表扫描 → msgSecCheck/imgSecCheck → FSM.assert → 落库/事务 → 审计 → 消息通知`。与 PGC 相同的铁律：**净化在词表扫描之前，断言在净化之后**。
- 失败码沿用 v3.0 第 5.4 表；UGC 新增语义：`403 + detail.type='banned'`（封禁）、`403 + detail.type='muted'`（禁言，附解禁时间）、`429 + detail.type='rate_limit'`（发帖/评论/互动频控）。

### 3.3 权限点矩阵（v4.0 全量）

PGC 与编辑器权限点继承 v3.0 第 3.3 节（含 `editor.html.*` 全组），此处仅列**新增**：

| 权限点 | 编辑 | 主编 | 总编 | 社区运营 | 管理员 |
|---|---|---|---|---|---|
| ugc.post.top / featured（置顶 / 加精） | — | ✓ | ✓ | ✓ | ✓ |
| ugc.post.delete（删帖） | — | ✓ | ✓ | ✓ | ✓ |
| ugc.comment.delete | — | ✓ | ✓ | ✓ | ✓ |
| ugc.review.human（机审复核裁决） | — | ✓ | ✓ | ✓ | ✓ |
| ugc.report.handle（举报处理） | — | ✓ | ✓ | ✓ | ✓ |
| ugc.user.ban（禁言 / 封禁 / 解除） | — | — | ✓ | ✓ | ✓ |
| ugc.circle.manage / ugc.topic.manage | — | — | ✓ | ✓ | ✓ |
| ugc.announce（社区公告） | — | — | ✓ | ✓ | ✓ |
| ugc.words.manage（社区词表维护） | — | ✓ | ✓ | — | ✓ |
| ugc.config.manage（community_config） | — | — | — | — | ✓ |
| ugc.feature.toarticle（精选转稿发起） | ✓ | ✓ | ✓ | ✓ | ✓ |
| service.ref.manage（服务卡片维护） | — | — | ✓ | — | ✓ |
| service.stats.read（导流统计） | — | ✓ | ✓ | ✓ | ✓ |

> 频控阈值、机审开关（`toughMode`）等运行参数放 `community_config`，由 `sysadmin` 维护；调整即写审计。

### 3.4 已接受风险（新增两条，继承 v3.0 第 3.4 节）

- **⑤ 社区运营单人承担治理**：`community_operator` 若只有 1 人，举报积压风险高。缓解：举报台 SLA 24h + 超 20 条告警；主编/总编兜底处理权限已授予。
- **⑥ 机审依赖微信内容安全接口**：`msgSecCheck/imgSecCheck` 配额与误判不可控。缓解：pass 结果抽样人审（默认 5%，`community_config.sampleRate`）；risky 一律拦截；误判走举报/申诉通道人工纠正并回写词表。

---

## 4. 数据模型

### 4.1 集合总台账（v4.0 = 34 个 CMS 集合，全部新增）

| 域 | 集合数 | 集合 | 客户端规则 |
|---|---|---|---|
| 内容域（继承 v3.0 4.1） | 16 | `health_articles` `draft_pool` `review_tasks` `health_categories` `health_tags` `health_authors` `content_users` `admin_roles` `audit_logs` `crawl_sources` `crawl_configs` `crawl_tasks` `crawl_logs` `sensitive_words` `ad_law_words` `notify_config` | 见 v3.0 9.6 |
| 广告域（继承 v3.0 4.2） | 4 | `ad_slots` `ads` `ad_stats_daily` `ad_events` | 全私有 |
| **UGC 域（新增）** | 12 | 见 4.2 | **全部 `write:false`**；读规则见 11.1 |
| **对接域（新增）** | 2 | 见 4.3 | 全私有 |

### 4.2 UGC 域 12 集合与字段字典

> 类型约定：S=string，N=number，B=boolean，O=object，A=array，D=Date（一律服务端时间）。✓=必填。

**community_circles（圈子）**

| 字段 | 类型 | 必 | 说明 |
|---|---|---|---|
| name / cover / intro | S | name✓ | 名称（≤24 字）/ 封面 fileID / 简介（≤120 字） |
| categoryId | S | ✓ | 所属一级分类（复用 `health_categories` 一级 5 类） |
| ownerOpenid | S | | 圈主（C 端身份） |
| memberCount / postCount | N | ✓ | 计数，仅 `_.inc` |
| status | S | ✓ | active / closed（后台可停用） |
| announce | S | | 圈公告（`ugc.announce` 维护，展示在圈子详情顶部） |
| order | N | | 排序权重 |

**community_members（成员关系）**

| 字段 | 类型 | 必 | 说明 |
|---|---|---|---|
| circleId + openid | S | ✓ | 联合唯一索引（防重复加入） |
| role | S | ✓ | member / owner / admin（圈主可设管理员，上限 `community_config.circleAdminLimit`） |
| joinedAt / mutedUntil | D | ✓ | 加入时间 / 圈内禁言截止（圈主级禁言） |

**community_topics（话题）**

| 字段 | 类型 | 必 | 说明 |
|---|---|---|---|
| name | S | ✓ | 话题名（不带 #，≤20 字，唯一索引） |
| cover / desc | S / S | | 聚合页头图 / 描述 |
| postCount / heat | N | ✓ | 帖子数 / 热度（互动加权，仅 `_.inc`） |
| recommended | B | | 后台推荐位 |
| status | S | ✓ | active / closed |

**community_posts（帖子，UGC 主表）**

| 字段 | 类型 | 必 | 说明 |
|---|---|---|---|
| openid | S | ✓ | 作者 |
| circleId / topicIds | S / A\<S\> | circleId✓ | 所属圈子 / 话题（≤3） |
| type | S | ✓ | text / image / vote / question / **help**（求助帖，对接域） |
| title / content | S | ✓ / ✓ | 标题 ≤30 字；正文纯文本 ≤2000 字（净化后） |
| images | A\<O\> | | ≤9 张：{fileID, secCheck, width, height}；**只允许 `cloud://`（发布时已转存）** |
| vote | O | | 投票：{options:[{text,count}], deadline, votedOpenids 采样} |
| help | O | | 求助帖：{refServiceIds:[服务卡片ID], resolved:B, resolvedServiceId} |
| status | S | ✓ | draft / machine_review / human_review / published / hidden / blocked / deleted |
| machineReport | O | | {textResult: pass/review/risky, imgResults:[...], wordsHit:[...], at} |
| likeCount / commentCount / collectCount / shareCount / viewCount | N | ✓ | 仅 `_.inc` |
| top / featured | B | | 圈内置顶 / 全站加精（`ugc.post.top/featured`） |
| featuredArticleId | S | | 精选转稿生成的 PGC 文章 ID（7.4 双向回写） |
| version | N | ✓ | 乐观锁 |
| clientToken | S | | 幂等键 |

**community_comments（评论）**

| 字段 | 类型 | 必 | 说明 |
|---|---|---|---|
| bizType + bizId | S | ✓ | post / article（**资讯文章也开放评论，同一套机审**） |
| postId（冗余） | S | ✓ | 根帖子/文章 ID（列表索引） |
| parentCommentId / replyToOpenid | S / S | | 两级回复结构 |
| openid | S | ✓ | 评论人 |
| content | S | ✓ | 纯文本 ≤500 字（净化后） |
| images | A\<O\> | | ≤3 张（可配关闭） |
| status | S | ✓ | machine_review / published / hidden / blocked / deleted |
| machineReport | O | | 同帖子 |
| likeCount | N | ✓ | `_.inc` |

**community_interactions（互动流水）**

| 字段 | 类型 | 必 | 说明 |
|---|---|---|---|
| openid + type + bizType + bizId | S | ✓ | **联合唯一索引**（幂等防重）：type ∈ like/collect/follow/join |
| targetOpenid | S | | follow 类型：被关注人 |
| createdAt | D | ✓ | 服务端时间 |

> 计数更新规则：唯一索引兜底幂等；点赞/收藏同时 `_.inc` 目标计数；取消互动删流水 + `_.inc(-1)`，禁止读改写。关注/粉丝数写 `community_profiles`。

**community_profiles（社区用户治理档案）**

| 字段 | 类型 | 必 | 说明 |
|---|---|---|---|
| openid | S | ✓ | 唯一索引；昵称/头像/简介**只读缓存自 `users`**（用户改资料由触发器或登录时刷新，CMS 不改 `users`） |
| followCount / followerCount / likeGotCount / postCount | N | ✓ | 仅 `_.inc` |
| violationCount | N | ✓ | 违规次数（处罚联动，9.3） |
| banStatus | S | ✓ | none / muted / banned；mutedUntil（禁言截止） |
| lastPostAt / lastCommentAt | D | | 频控基准 |
| role | S | | user / creator（二期创作者位） |

**community_bans（处罚记录）**

| 字段 | 类型 | 必 | 说明 |
|---|---|---|---|
| openid | S | ✓ | 被处罚人 |
| type | S | ✓ | mute / ban / unmute / unban |
| reason | S | ✓ | 必填（枚举 + 备注） |
| evidence | A\<S\> | | 关联帖子/评论 ID |
| durationHours | N | | mute 有效期；ban 为永久 |
| operatorOpenid | S | ✓ | content 域操作人 |
| clientToken | S | | 幂等 |

**ugc_review_tasks（机审 + 人审队列）**

| 字段 | 类型 | 必 | 说明 |
|---|---|---|---|
| bizType + bizId | S | ✓ | post / comment / report，联合唯一索引 |
| machineReport | O | ✓ | 机审结果与命中明细 |
| node | S | ✓ | machine / human / sampling / done / rejected |
| ownerOpenid | S | | 当前人审处理人 |
| enterTime / slaHours | D / N | ✓ | SLA：human=24h、sampling=48h |
| verdict | S | | pass / block / delete + 理由 |

**community_reports（举报）**

| 字段 | 类型 | 必 | 说明 |
|---|---|---|---|
| reporterOpenid | S | ✓ | 举报人 |
| bizType + bizId | S | ✓ | post / comment / user |
| reason | S | ✓ | 枚举：违法违规 / 广告导流 / 不实医疗信息 / 人身攻击 / 泄露隐私 / 其他(必填备注) |
| detail | S | | 补充说明 ≤200 字 |
| status | S | ✓ | pending / handled / dismissed / escalated |
| verdict / handlerOpenid / handledAt | S / S / D | | 处理结果留痕 |
| clientToken | S | | 幂等（同人对同对象 24h 去重） |

**community_messages（消息中心）**

| 字段 | 类型 | 必 | 说明 |
|---|---|---|---|
| toOpenid | S | ✓ | 收件人 |
| type | S | ✓ | interaction / review / system / mention |
| payload | O | ✓ | {bizType, bizId, fromOpenid, snippet, action} |
| read | B | ✓ | 默认 false；红点计数 = 未读数 |
| createdAt | D | ✓ | 保留 90 天（TTL 策略） |

**community_config（社区运行配置，单文档）**

| 字段 | 说明 |
|---|---|
| toughMode | B：true=先审后发（健康领域重大节点切换用），默认 false |
| postImageLimit / commentImageLimit | 默认 9 / 3 |
| rateLimit | {postPerDay:5, commentPerHour:20, interactPerMinute:60} |
| samplingRate | 机审 pass 抽样人审比例，默认 0.05 |
| helpEnabled / serviceCardEnabled | 求助帖与内容挂卡开关（对接域联动） |
| circleAdminLimit / commentOnArticle | 圈管理员上限 / 资讯评论开关，默认 true |

### 4.3 对接域 2 集合（「找个人帮忙」）

> 对接原则（第 10 章细化）：**CMS 对「找个人帮忙」只读引用 + 跳转引流 + 事件回流**，不写其订单/服务集合，不做双向状态同步。服务数据在 CMS 侧以 `service_refs` 快照登记，源数据变更由探针/手工同步。

**service_refs（服务卡片注册表）**

| 字段 | 类型 | 必 | 说明 |
|---|---|---|---|
| refKey | S | ✓ | 唯一索引：CMS 侧引用键 |
| sourceServiceId | S | ✓ | 找个人帮忙侧服务/服务方标识【阶段 0 探针确认】 |
| title / cover / summary | S | ✓ | 卡片展示（≤20 / 图 / ≤40 字） |
| pagePath | S | ✓ | 小程序跳转路径与参数【探针确认】 |
| applicable | O | | {categoryIds:[适用分类], circleIds:[适用圈子], postTypes:[help…]} |
| priority | N | | 展示排序 |
| status | S | ✓ | online / offline；`service.ref.manage` 维护 |
| lastSyncAt | D | | 最近一次与源数据核对时间 |

**referral_events（导流事件）**

| 字段 | 类型 | 必 | 说明 |
|---|---|---|---|
| openid | S | ✓ | 触发用户 |
| type | S | ✓ | expose / click |
| scene | S | ✓ | article / post / help / profile |
| sourceBizType + sourceBizId | S | ✓ | 来源内容 |
| refKey | S | ✓ | 命中卡片 |
| createdAt | D | ✓ | 保留 180 天 |
| clientToken | S | | 幂等 |

### 4.4 数据设计规范（继承 v3.0 4.4 全部 8 条，UGC 补充 4 条）

9. **UGC 一切计数仅 `_.inc`**，取消为 `_.inc(-1)`；互动幂等靠 `community_interactions` 联合唯一索引，禁止前端传计数。
10. **UGC 正文为纯文本**，入库前过 `health-sanitize(ugc 档)`（剥全部标签，仅保留转义文本）；图片只接受发布时云上传产生的 `cloud://` fileID，任何外链 URL 拒绝。
11. **帖子的 `machineReport` 与 `cleanReport` 同理为合规证据**，保留期与内容一致，不得清除。
12. 消息与举报列表强制投影（禁返回 payload 全量），分页沿用 v3.0 5.5 游标规范；`community_messages` 90 天 TTL、`referral_events` 180 天 TTL。

### 4.5 索引清单（新增部分，init 脚本落库后 `listIndexes` 回读实证）

| 集合 | 索引 |
|---|---|
| community_posts | `(circleId+status+top+publishTime)`、`(status+featured+publishTime)`、`(openid+status)`、`(topicIds)` 多键 |
| community_comments | `(bizType+postId+status+createdAt)`、`(openid+status)` |
| community_interactions | `(openid+type+bizType+bizId)` **唯一** |
| community_members | `(circleId+openid)` **唯一** |
| community_topics | `name` **唯一**、`(status+heat)` |
| community_profiles | `openid` **唯一**、`(banStatus)` |
| community_reports | `(status+createdAt)`、`(reporterOpenid+createdAt)` |
| ugc_review_tasks | `(node+enterTime)`、`(bizType+bizId)` **唯一** |
| community_messages | `(toOpenid+read+createdAt)` |
| community_bans | `(openid+createdAt)` |
| service_refs | `refKey` **唯一**、`(status+priority)` |
| referral_events | `(refKey+createdAt)`、`(scene+sourceBizId+createdAt)` |

---

## 5. 接口与云函数

### 5.1 函数总台账（v4.0 = 24 个 CMS 函数）

| 组 | 函数 | invoke 约定 | v4.0 状态 |
|---|---|---|---|
| 内容域 | `api-articles` `api-submit` `api-review` `api-draft-claim` `api-draft-save` `api-draft-submit` `api-draft-publish` `api-crawl` `api-publish-scheduler` `api-user-manage` `api-notify` | 见 v3.0 5.1 | 继承 |
| 广告域 | `api-ads` `api-ad-admin` | 见 v3.0 5.2 | 继承 |
| **UGC 域（新增 8）** | 见 5.2 | 见 5.2 | **本期** |
| **对接域（新增 3）** | 见 5.3 | 见 5.3 | **本期** |

统一返回 `{code:0,data}` / `{code,msg,detail}`；全部写动作必须带 `clientToken`（唯一索引幂等，`detail.type='clientToken'` 的 409 按成功处理）——继承 v3.0 第 5.1/5.4 节。

### 5.2 UGC 域 8 函数

| 函数 | invoke | 动作 | 说明 |
|---|---|---|---|
| `api-community-read` | `true`（游客可读） | `circles` / `circle_detail` / `topics` / `post_list` / `post_detail` / `comment_list` / `profile_view` / `search` | 只读且仅 `published`；`post_list` 按 `(最新/最热/精华)` 三序；置顶流走 `(top desc, publishTime desc)`；列表强制投影（4.4-12），**禁返回 `machineReport`** |
| `api-ugc-post` | `auth != null` | `draft_save` / `publish` / `edit` / `delete`（作者软删）/ `vote` | 全链路按 3.2 固定顺序；`publish` 触发机审；`delete` 软删保留取证 |
| `api-ugc-comment` | `auth != null` | `publish` / `delete` | 两级回复；机审同帖子 |
| `api-ugc-interact` | `auth != null` | `like` / `unlike` / `collect` / `uncollect` / `follow` / `unfollow` / `join_circle` / `quit_circle` | 唯一索引幂等 + 计数原子增减 + 节流 |
| `api-ugc-report` | `auth != null` | `report` | 24h 同对象去重；建 `ugc_review_tasks`（node=human） |
| `api-ugc-admin` | `auth != null`（content 会话） | `post_top` / `post_featured` / `post_delete` / `comment_delete` / `review_human`（机审复核）/ `report_handle` / `user_ban` / `user_unban` / `circle_upsert` / `circle_close` / `topic_upsert` / `announce` / `config_get` / `config_set` / `list_queue` / `timer`（10min 补偿：机审超时重试、SLA 计时） | 全部 `checkPerm` + `clientToken` + 审计 |
| `api-ugc-message` | `auth != null` | `list` / `read` / `read_all` / `clear` | 按类型分页；红点 = 未读计数 |
| `api-ugc-profile` | `auth != null` | `me` / `update_intro`（仅社区简介字段）/ `my_posts` / `my_collects` / `my_follows` / `my_followers` | 不触碰 `users`；昵称头像展示走只读缓存 |

### 5.3 对接域 3 函数

| 函数 | invoke | 动作 | 说明 |
|---|---|---|---|
| `api-service-ref` | `true` | `list_for_content`（按文章分类/帖子类型/圈子取 online 卡片，≤3 张）/ `list_for_help` | 只读；投影不含 `sourceServiceId` 明文（仅 refKey） |
| `api-service-admin` | `auth != null`（content 会话） | `upsert` / `offline` / `online` / `stats`（按卡片/内容聚合 expose/click/CTR） | `service.ref.manage` 权限点 |
| `api-referral-track` | `auth != null` | `expose` / `click` | 幂等节流：同 openid+refKey+bizId 的 expose 每日计 1 次，click 去重；失败不阻塞前端（尽力而为） |

### 5.4 分页与查询规范（继承 v3.0 5.5，UGC 补充）

7. 社区列表游标同 PGC：`(publishTime,_id)`；圈子内列表游标 `(top desc, publishTime desc)`。
8. 社区搜索 `kw` 2–30 字符，转义正则后对 `title/content` 做 `db.RegExp`；必须前置 `status:'published'`。
9. **所有 UGC 写接口先查 `community_profiles.banStatus`**：banned 直接 403；muted 且未到期 403（附解禁时间）；圈主级禁言在 `community_members.mutedUntil` 叠加校验。
10. 互动接口单用户限频（`community_config.rateLimit`），超限 429；前端做本地合并上报（点赞连点合并为一次请求）。

---

## 6. 状态机

实现：PGC 三机（文章/备选稿/广告）继承 v3.0 第 6 章；**UGC 新增 `_shared/community-machine.js`**，迁移表 + 执行器，禁止散写 `if (status === ...)`。

### 6.1 UGC 帖子（机审先行 + 举报兜底）

```
draft ──publish──► machine_review ──text/img 全 pass──► published ──采样人审──► (published 不变，问题转治理)
                        │        │
                        │        └─review/risky──► human_review ──pass──► published
                        │                            │
                        │                            └─block──► blocked（用户可见「审核未通过+原因」）
                        │
                        └─红线词/adlaw 命中──► blocked（400 返回法条依据，不入库）
published ──offline(违规)──► hidden（作者不可见原因=违规，进申诉通道二期）
published ──delete(作者)──► deleted（软删）
hidden/deleted ──restore──► published（治理纠错，ugc.admin 专属）
```

- `toughMode=true`（可配）：`publish → machine_review → human_review` 全量先审后发，无 pass 直发通道。
- 投票帖 `deadline` 到期由 `api-ugc-admin.timer` 关闭投票（只改 vote 状态，不动帖子状态）。

### 6.2 UGC 评论

```
machine_review ──pass──► published（立即展示，toughMode 下转 human_review）
machine_review ──risky──► blocked（400）
published ──违规──► hidden / deleted
```

评论无草稿态；资讯文章评论（`bizType=article`）同机。

### 6.3 举报处理

```
pending ──handle──► handled（连带处置：删内容/处罚，动作走对应权限点）
pending ──dismiss──► dismissed（不成立，留痕）
pending ──escalate──► escalated（升级主编/总编：不实医疗信息、违法内容）
```

### 6.4 服务卡片

```
online ──offline──► offline（1 分钟内全端不再返回，缓存失效）
offline ──online──► online
```

### 6.5 断言（每次迁移强制，新增项）

- `notBanned`：被禁言/封禁用户不得 publish / comment / interact；
- `rateLimit`：频控断言（429）；
- `imgSafe`：`images` 全部 `secCheck==='pass'` 且为 `cloud://` 才可 `published`；
- `meta`：帖子发布必须 `circleId` 有效且圈子 `active`；求助帖发布前必须 `serviceCardEnabled=true` 或允许无卡求助（可配）；
- `version` / `clientToken`：同 PGC；
- `humanSla`：human_review 超 24h 记告警并置顶队列（不自动放行，健康领域不自动通过）。

---

## 7. 业务流程

### 7.1 UGC 发帖全链路（端到端）

```
① 发布端（小程序 pkg-community）
   选圈子 → 类型（text/image/vote/question/help）→ 填标题/正文 → 选图（≤9，云上传得 cloud://）
   → #话题（≤3）→ 提交 api-ugc-post.publish {clientToken}
② 机审（3.2 固定顺序）
   禁言/封禁检查 → 频控 → sanitize(ugc 档，剥全部标签) → 双词表扫描
   → msgSecCheck(标题+正文合并送审) → imgSecCheck(逐张) → 建帖（machine_review）→ 写 machineReport
③ 判定
   全 pass → published（消息通知作者「发布成功」）＋ 按 samplingRate 抽样进人审
   review → human_review（作者可见「审核中」）
   risky / 红线词 → blocked（通知原因；广告法词返回法条依据）
④ 互动与分发
   圈内列表（最新/最热）→ 全站信息流（加精帖 featured 进社区首页）→ 关注流
   互动全部走 api-ugc-interact；评论走 api-ugc-comment；分享记 shareCount（_.inc）
⑤ 治理
   举报 api-ugc-report → 举报台（7.3）→ 处置（删/隐藏/处罚）→ community_messages 通知双方
```

### 7.2 评论链路

评论（帖子 + 资讯文章同链路）→ 机审 → pass 立即展示 → 被评论人收 `interaction` 消息；@提及生成 `mention` 消息（仅精确 @ 已互动用户，无全文检索）。

### 7.3 举报与处罚链路

举报入库 → 举报台（社区运营/主编）→ 三处置：**删内容**（ugc.post/comment.delete）、**处罚**（mute 1/7/30 天、ban 永久；`violationCount+1`；必填理由 + 关联证据）、**忽略**（dismiss 留痕）→ 双方消息通知。处罚与解除全部写 `community_bans` + `audit_logs`。

### 7.4 UGC 精选转 PGC（社区 → 资讯互通）

社区运营/编辑在帖子管理对优质帖 `ugc.feature.toarticle` → 系统生成 `draft_pool` 备选稿（`sourceType=ugc`，`rawHtml=帖子纯文本转段落 HTML`，作者署名=社区昵称 + openid 脱敏）→ **进入 PGC 完整三级审核与净化链路**（含 8.1A 编辑器二次加工）→ 发布后 `featuredArticleId` 双向回写帖子（帖子详情展示「已精选为资讯」）。原则：**UGC 内容只有经过 PGC 全链路才可进入资讯位**，不得直发。

### 7.5 「找个人帮忙」对接流程（三档，详见第 10 章）

- **A 内容挂卡**：编辑在文章（`hl-servicecard` 自定义块）/ 运营在圈子配置适用服务卡片 → 读者端 `<service-card>` 渲染 → 点击跳找个人帮忙页 → `api-referral-track.click`。
- **B 求助帖**：发帖选 `type=help` → 系统按圈子和文本推荐 ≤3 张服务卡片（不做自动派单）→ 用户点击进入找个人帮忙发起服务 → 帖子可标记「已解决」。**CMS 不代用户下单、不读/写订单状态**。
- **C 回流统计**：expose/click → `referral_events` → `api-service-admin.stats` 按卡片/内容聚合 CTR，指导运营选卡。

### 7.6 PGC 原有流程（继承，原文为准）

原创稿、采集稿、审核 SLA、发布撤回、读者端、广告投放六条链路继承 v3.0 第 7.1–7.6 节；富文本端到端链路继承 7.7（净化 → 块校验 → 词表 → 断言 → 落库顺序不变）。

---

## 8. 前端设计

### 8.1 运营端 admin-web 新增模块（挂「内容中心」菜单）

| 模块 | 关键点 |
|---|---|
| 帖子管理 | 全站列表；筛选圈子/话题/类型/状态/加精；置顶、加精、删除、精选转稿入口；机审报告侧栏（含命中词与图片审核明细，权限点 `ugc.review.human` 可见） |
| 评论管理 | 按 bizType 定位所属帖子/文章；删除；批量操作 |
| 机审队列 | machine/human/sampling 三队列；SLA 倒计时与超时红点；逐条裁决（通过/拦截+理由） |
| 举报台 | pending 队列；按原因分类；一键处置（删内容+处罚联动）；处理留痕 |
| 处罚台 | 禁言/封禁列表；解除；违规次数视图；`community_bans` 全记录 |
| 圈子与话题 | 圈子增改/停用/公告；话题增删/推荐位 |
| 社区配置 | `community_config` 只读展示 + sysadmin 编辑（toughMode、频控、开关） |
| 服务卡片管理 | `service_refs` 增改/上下架；适用范围配置 |
| 导流统计 | 按卡片/内容聚合曝光、点击、CTR；时间范围筛选 |

### 8.2 读者端：社区分包 `pages-v2/pkg-community`（新增）

| 页面 | 说明 |
|---|---|
| 社区首页 | 全站信息流（关注流 / 热门 / 精华 Tab）；圈子入口横滑；发布按钮（悬浮） |
| 圈子列表 / 详情 | 加入退出；公告；帖子三序列表；成员数 |
| 帖子详情 | 内容 + 图片九宫格（预览）/ 投票组件 / 求助卡片区；评论（两级）；点赞收藏分享 |
| 发布器 | 见 8.3 |
| 话题聚合页 | 话题头图 + 帖子列表 |
| 个人主页 | 发布 / 获赞 Tab；关注粉丝数；社区简介 |
| 消息中心 | 四类消息 + 红点 |
| 我的草稿箱 | 本地缓存（wx.setStorage）+ 云端 draft 双通道，断网可恢复 |

- 分包进 `app.json` 的 `subpackages`，配 `preloadRule`（资讯详情页预载社区分包）；**不动 tabBar**（改动 tabBar 需另行授权）。
- 列表骨架屏 / 空态 / 失败重试 / 无更多四态，与资讯分包一致（视觉 Token 见 8.5）。

### 8.3 UGC 发布器（关键安全决策：不开放 HTML）

| 项 | 规格 |
|---|---|
| 正文 | **纯文本输入**（textarea），不支持任何格式标记；字数 ≤2000 实时统计 |
| 图片 | `wx.chooseMedia` + 云上传得 `cloud://`；≤9 张（可配）；上传前本地压缩长边 ≤1600px |
| 话题 | `#` 触发选择器（仅可选已有话题，避免脏数据）；≤3 个 |
| @提及 | @ 已互动用户列表（本地会话内），不做用户全文搜索 |
| 求助帖 | type=help 时展示推荐卡片选择（来自 `api-service-ref.list_for_help`） |
| 提交 | 禁言/频控前端预检（仅提示，服务端为准）；提交后状态机流转，作者端展示机审状态 |
| 合规提示 | 发布页固定展示《社区公约》入口 + 「健康信息仅供参考，不能替代专业医疗建议」免责条 |

**为什么不给 UGC 富文本**：小程序端 HTML 净化无法保证覆盖所有输入路径（如复制粘贴携带隐藏标签）；健康领域 UGC 一旦注入 `script/iframe` 或诱导性外链，合规风险不可接受。PGC 的 HTML 能力由 8.1A 编辑器 + 三级审核承接，UGC 走「纯文本 + 白名单图片」通路，安全边界清晰。

### 8.4 「找个人帮忙」组件（读者端）

| 组件 | 位置 | 规格 |
|---|---|---|
| `<service-card>` | 资讯详情正文内（`hl-servicecard` 块）、帖子详情、求助帖 | 卡片：封面 + 标题 + 摘要 + 「去查看」按钮；固定带「推广·服务」角标（与广告卡区分：服务卡为平台自营导流，不参与广告频次） |
| 求助入口 | 社区首页 + 圈子详情 | 「发求助帖」快捷入口（`helpEnabled` 开关） |
| 埋点 | expose（卡片进入视口 ≥1s）/ click | 走 `api-referral-track`，失败静默 |

### 8.5 视觉 Token（继承 v3.0 8.4，社区补充）

| 用途 | 值 |
|---|---|
| 社区主色 | `#07C160`（与读者端品牌一致） |
| 求助帖标识 | 底 `#FFF9E8` + 左边框 `#F5A524`（复用警示 Token） |
| 服务卡片 | 底 `#F0F9F1` + 边框 `#07C160` 25% + 角标 `#EDEFF2` |
| 圆角 / 间距 | 卡片 12px、图片 8px、页边距 12px、热区 ≥44px（继承） |

---

## 9. UGC 内容安全与社区治理（合规重点）

### 9.1 三层机审链路

```
① 提交同步层：sanitize(ugc 档) → 双词表（sensitive_words/ad_law_words，与 PGC 同源双表）
   → msgSecCheck(文本) → imgSecCheck(图片逐张) —— 同步返回三级判定
② 异步治理层：pass 样本按 samplingRate 进人审；review 进 human 队列（SLA 24h）
   → api-ugc-admin.timer 每 10min 补偿：机审接口失败重试 ≤3 次，超时转 human
③ 兜底层：举报通道 7×24 在线；资讯评论与帖子同链路；全端内容仅 published 可见
```

- **UGC 净化档（`ugc` profile）**：复用 `health-html-profile.js` 唯一真源，新增更严档位——允许零标签（纯文本），图片仅 `cloud://`，链接一律剥离（UGC 正文不允许外链，防导流诈骗）。
- **命中处理**：疗效词命中 → 帖子进 `human_review` + 作者提示「含医疗相关表述，进入人工复核」；广告法红线词 → 400 + 法条依据（与 PGC 同口径）。
- **频控与刷量**：`rateLimit` 三档（发帖/评论/互动）；同 openid 机审高频 risky 自动升级处罚建议（进举报台提示）。

### 9.2 医疗健康 UGC 特别条款

1. 全社区固定免责条：「内容为用户个人经验分享，不构成诊疗建议；如有健康问题请就医」。
2. 帖子/评论不得出现诊疗承诺、处方剂量指导类表述（词表治理 + 人审）。
3. 求助帖仅允许对接平台服务卡片，**禁止在正文留联系方式**（净化档剥离一切链接/号码模式命中即进 human_review）。
4. 被判「不实医疗信息」的举报走 escalate 升级主编裁定，处理记录留 `community_bans` + `audit_logs`。

### 9.3 处罚与信用

| 违规次数 | 处置（可配，默认值） |
|---|---|
| 1 | 删内容 + 警告消息 |
| 2 | 禁言 24h |
| 3 | 禁言 7 天 |
| ≥4 或单次严重违规 | 封禁（永久），escalate 记录 |

解除处罚需 `ugc.user.ban` 权限点；全部写 `community_bans` 留痕。封禁立即生效（每次写操作查 `community_profiles.banStatus`）。

### 9.4 隐私与数据

- 社区仅存 openid，不收集手机号/身份证；主页展示昵称头像来自 `users` 只读缓存。
- `community_messages` / `referral_events` 设 TTL（90/180 天）；`community_bans` 与机审报告保留期与内容一致（取证需要）。
- 用户可在个人主页申请「注销社区身份」：软删 `community_profiles` 与全部帖子（标记 deleted），保留违法取证记录（合规要求）。

---

## 10. 「找个人帮忙」对接设计

### 10.1 对接目标与边界

目标：CMS 内容（资讯/社区）为「找个人帮忙」服务导流，求助场景沉淀为社区内容，形成「内容 → 需求 → 服务」闭环；服务转化数据可统计。

**硬边界（不做什么）**：
1. **不读写「找个人帮忙」的订单/支付/服务者集合**——避免跨域状态耦合与数据责任混淆；
2. 不做服务者入驻审核、结算、评价（属找个人帮忙既有域）；
3. 不做自动派单/自动回复；求助帖→服务是用户主动点击跳转；
4. 服务卡片上下架由 CMS 侧 `service_refs` 控制，源服务下线不影响 CMS 侧其他内容（失效卡片 1 分钟内 offline）。

### 10.2 对接层架构（松耦合）

```
CMS 内容域 ──引用 refKey──► service_refs（CMS 侧快照登记）
                                │ pagePath 跳转
                                ▼
            小程序「找个人帮忙」既有页面（不改造，仅消费其路径与参数）
                                ▲
referral_events ◄── expose/click ── 读者端 <service-card> / 求助入口
```

- 对接只通过 **refKey（CMS 引用键）+ pagePath（跳转路径）** 两个契约点，任何一侧内部结构变化不扩散。
- 同步方式：手工登记 + 阶段 0 探针脚本核对（10.4）；不做定时全量同步（避免写入对端）。

### 10.3 数据契约

见 4.3 `service_refs` / `referral_events` 字段字典。跳转参数约定：`pagePath` 须带 `from=cms&refKey=<refKey>`（找个人帮忙页面如需埋点来源，从 query 读取，不要求其改造）。

### 10.4 阶段 0 探针清单（实施对接前必须确认，写入 tasks.md）

| # | 待确认项 | 方式 |
|---|---|---|
| P1 | 「找个人帮忙」的数据结构：服务/服务方集合名、主键、上下线状态字段 | 云端回读集合清单与样例文档（只读） |
| P2 | 服务详情页路径与参数格式（能否带外部来源参数） | 小程序端路由核对 |
| P3 | 是否已有服务卡片/推荐组件可复用 | 代码检索 |
| P4 | 求助帖是否需要与既有「帮忙」发单流程互通（如一键发单） | 产品确认 |
| P5 | 内容挂卡的场景清单（哪些分类/圈子默认挂哪些服务） | 运营确认 |

> 探针全部只读；未确认前，阶段 11（对接落地）不得开工。

### 10.5 回流统计口径

- 曝光：卡片进入视口 ≥1s 计 1 次/人/卡/日（幂等去重）；点击：跳转成功计 1 次/人/卡/日。
- 报表：`api-service-admin.stats` 按 `refKey × scene × 日` 聚合 expose/click/CTR；支持按内容维度下钻。
- 口径注：本统计只衡量「CMS→找个人帮忙」导流，不含服务成单（对端数据不读入）。

---

## 11. 安全合规汇总

### 11.1 安全规则配置示例（新增集合）

```json
// community_circles / community_topics / service_refs（公开只读）
{ "read": true, "write": false }

// community_posts / community_comments / community_interactions / community_members / community_profiles / community_messages（登录可读，禁止直写）
{ "read": "auth != null", "write": false }

// community_bans / ugc_review_tasks / community_reports / community_config / referral_events（全私有）
{ "read": false, "write": false }
```

上线验收必须含「客户端直写被拒」实证用例（13.2-A 组扩展）；规则被绕过时第 3 层云函数仍是安全边界。

### 11.2 内容安全三层防御（全 CMS 统一）

| 层 | PGC | UGC |
|---|---|---|
| ① 客户端 | 编辑器 DOMPurify（体验层） | 发布器纯文本输入（无 HTML 可注入） |
| ② 服务端 | `health-sanitize`（sanitize-html 白名单，唯一安全边界） | `health-sanitize(ugc 档)`（零标签）+ 双词表 + msgSecCheck/imgSecCheck |
| ③ 读者端 | towxml 解析器白名单（同源 profile） | 纯文本渲染 + 图片白名单（仅 `cloud://` 临时链接） |

禁止用正则净化 HTML；净化失败一律 400 拒绝落库——两条铁律对 UGC 同样生效（继承 v3.0 第 9.2 节）。

### 11.3 会话与越权（继承 v3.0 9.1 + 扩展）

content 会话与 R1-R3 互斥（scope 隔离）；UGC 读者端函数校验「登录 + 本人操作」：编辑/删除仅作者本人；圈主操作校验 `community_members.role`；处罚类动作校验 content 域权限点，禁止 C 端用户调用 `api-ugc-admin`（会话域双校验）。

---

## 12. 运维手册（增量，基线继承 v3.0 第 10 章）

### 12.1 配额测算（UGC + 对接增量）

| 项 | 假设（上线初期） | 月增量估算 |
|---|---|---|
| 社区浏览/列表 | 日均 500 人 × 平均 12 次列表/详情调用 | ≈ 18 万/月 ⚠️ |
| 发帖/评论/互动 | 日均 100 次写 | ≈ 0.3 万/月 |
| 机审（msgSecCheck/imgSecCheck） | 随发帖量，日均 50 篇 ×2 接口 | 计入 openapi 配额 |
| 消息拉取 | 登录后进消息页才拉（不做长轮询），日均 300 次 | ≈ 0.9 万/月 |
| 导流埋点 | 日均 200 次 | ≈ 0.6 万/月 |
| 新定时器 | `api-ugc-admin.timer` 10min | +0.43 万/月 |

> 现状 8.9 万/月（v3.0 10.1 实测）+ PGC 预算 ≈1 万 + UGC 增量 ≈ 20 万 ⇒ **大概率超出个人版 20 万/月复合上限**。
> 缓解：① 列表合并接口（首页一次请求聚合圈子+帖子）；② 图片走云存储直传（不经函数中转）；③ 消息红点本地缓存 5 分钟；④ **上线前回读控制台套餐用量，余量 <3 万禁止 UGC 灰度放量；超 18 万/月必须升级套餐或购买资源包（拍板项 E-3）**。

### 12.2 监控与告警（新增行）

| 指标 | 阈值 | 处置 |
|---|---|---|
| 机审接口失败率 | >5%（小时窗） | 告警；失败帖滞留 machine_review 由 timer 重试，>3 次转 human |
| human 队列积压 | >20 或超时 >24h | 通知主编/社区运营 |
| 举报积压 | pending >20 | 通知社区运营 |
| 封禁异常增长 | 日封禁 >10 | 排查是否灌水攻击，必要时收紧频控 |
| 导流点击突增 | 单卡 CTR 日环比 >300% | 排查作弊点击 |
| 配额余量 | <3 万/月 | 冻结放量，评估升级 |

### 12.3 部署与回滚（继承 v3.0 10.2/10.5，补充）

- 新增函数一律走开发者工具上传（msgSecCheck/imgSecCheck 属 openapi，禁 CLI）；`api-ugc-admin` 部署后单独「上传触发器」（7 域 cron：`0 */10 * * * * *`）。
- 14 个新集合初始化脚本落库后 `listIndexes` 回读唯一索引回执；安全规则按 11.1 配置。
- 回滚：UGC 函数保留上一版代码包；`community_config` 变更前导出快照；toughMode 切换属重大变更，需总编批准并写审计。

---

## 13. 测试与验收

### 13.1 分层验证（继承 v3.0 11.1，扩展）

静态门禁 → 单测（新增：community-machine 迁移穷举、互动幂等、频控计算、ugc 净化档断言）→ 契约测试（新增 11 函数 × 五类返回码）→ E2E（U 组）→ 模拟器/真机 → 云端回读。

### 13.2 验收清单（新增 U 组 / S 组）

**U 组（UGC）**

| 编号 | 场景 | 期望 |
|---|---|---|
| U-01 | 游客浏览社区 | 只读接口可用；任何写接口 401 |
| U-02 | 发帖含 `<script>`、外链、`javascript:` 文本 | 净化档剥离/转义为纯文本，无标签落库 |
| U-03 | 正文命中疗效词 | 进 human_review，作者收到「人工复核中」 |
| U-04 | 正文命中广告法红线词 | 400 + 法条依据，不入库 |
| U-05 | 机审 risky 帖子 | blocked，作者可见原因；读者端不可见 |
| U-06 | 图片含违规内容 | imgSecCheck risky → 帖子进 human_review，图标记 risky |
| U-07 | 同一用户 1 分钟连点 30 次点赞 | 唯一索引幂等，计数仅 +1，429 触发 |
| U-08 | 被禁言用户发帖/评论 | 403 + 解禁时间展示 |
| U-09 | 举报 → 处置删帖+禁言 | 双方收消息；`community_bans` 与审计留痕 |
| U-10 | 圈主设置圈内禁言 | 圈内发帖校验 mutedUntil |
| U-11 | 精选转稿 | 生成 draft_pool 进三级审核；发布后帖子回写 featuredArticleId |
| U-12 | toughMode 开启 | 所有帖子先审后发，无 pass 直发 |
| U-13 | 断网发帖 | 本地草稿可恢复；恢复后提交幂等（clientToken） |
| U-14 | 资讯文章评论 | 走同一机审链路；文章详情可展示评论数 |

**S 组（对接）**

| 编号 | 场景 | 期望 |
|---|---|---|
| S-01 | 文章挂卡 expose/click | referral_events 幂等落库；CTR 报表正确 |
| S-02 | 卡片 offline | 1 分钟内读者端不再返回该卡 |
| S-03 | 求助帖发布 | 推荐卡 ≤3；正文含联系方式进 human_review |
| S-04 | 求助帖标记已解决 | help.resolved 置位，不影响帖子状态机 |
| S-05 | 越权调 api-service-admin | C 端会话 403；content 会话无权限点 403 |
| S-06 | sourceServiceId 不下发 | 读者端投影无源服务标识 |

---

## 14. 实施计划

### 14.1 阶段表（承 v3.0 阶段 0–8，新增 9–12）

| 阶段 | 内容 | 授权点 |
|---|---|---|
| 0–8 | v3.0 原计划（探针/集合/账号/函数/admin-web/读者端分包/采集/广告/联调） | 见 v3.0 第 12 章 |
| **9** | **UGC 域 12 集合 + 索引 + 安全规则 + `community-machine.js` + 机审链路单测** | 写库需授权 |
| **10** | **UGC 8 云函数 + 契约测试 + timer 触发器 + 小程序社区分包（8.2/8.3）** | 需授权；分包入口改造另批 |
| **11** | **对接域：service_refs/referral_events + 3 函数 + `<service-card>` 组件 + 求助帖（前置 10.4 探针全过）** | 需授权 |
| **12** | **后台社区模块（8.1）+ 精选转稿 + 全量联调、故障演练、门禁、台账** | 需授权 |

单次代码改动默认 ≤3 文件 / ≤30 行（TRAE 约束不变）；每阶段独立验收后回写台账。

### 14.2 二期路线（新增行）

| 能力 | 触发条件 |
|---|---|
| 订阅消息推送 | 站内消息触达不足 |
| 私信 | 社区活跃且审核人力充足（合规评估先行） |
| 积分/签到 | 运营需要增长激励 |
| 创作者中心 | UGC 优质作者沉淀 |
| `blog_*` 迁移 | 存量动态社区下线决策 |
| 审核申诉与抽检 | 误判量上升 |
| 热搜榜/话题运营位 | 社区 DAU 稳定 >1000 |

---

## 15. 风险登记（v4.0 新增，继承 v3.0 第 13 章 R1–R8 与 13.2 全部条目）

| # | 风险 | 影响 | 缓释 |
|---|---|---|---|
| R9 | UGC 合规风险（健康内容+用户生成） | 平台责任、投诉下架 | 机审先行+双词表+免责条+举报闭环+处罚体系；toughMode 可随时收紧为先审后发 |
| R10 | 配额超限（12.1 测算约 30 万/月） | 服务中断/超额费用 | 合并接口+直传+节流；上线前回读套餐；>18 万/月强制升级（拍板项 E-3） |
| R11 | 机审接口配额/误判 | 误伤用户或漏放 | 抽样人审+举报兜底+词表回写；timer 补偿重试 |
| R12 | 对接信息缺失（找个人帮忙结构未知） | 阶段 11 阻塞 | 10.4 探针前置；探针未过不开工；松耦合契约降低对端变化影响 |
| R13 | 社区冷启动 | 内容空转 | 种子内容计划：精选转稿预填 + 官方账号发帖（运营侧，非本期代码） |
| R14 | 函数数量增至 24 | 部署/登记成本 | 沿用 HANDLERS 台账 + shared-sync 门禁；禁止手改共享模块副本 |

---

## 16. TRAE 协作规范（继承 v3.0 第 14–15 章，硬约束更新）

### 16.1 项目硬约束（`.trae/rules/project_rules.md` 增补行）

```markdown
# 在 v3.0 硬约束基础上增补（v4.0）
- UGC 域只允许新建 community_*/ugc_* 集合；禁止修改存量 43 集合与 blog_*。
- UGC 正文一律纯文本：禁止为 UGC 开放 HTML/富文本/外链（9.1）；净化档统一取 health-html-profile.js 的 ugc 档。
- 所有 UGC 写函数必须走 community-machine.js，禁止散写状态判断；计数只用 _.inc。
- 对接「找个人帮忙」只允许 service_refs 快照 + pagePath 跳转 + referral_events 回流；
  禁止读写其订单/服务集合（10.1 硬边界）。
- 新增 11 函数须登记 handlers 台账与 index-ledger，产出契约测试（每 action 五类用例）。
```

### 16.2 提示词模板补充（按任务类型复用）

```markdown
【新增 UGC 云函数】
按本手册 5.2 新增 api-ugc-xxx：入口 action 白名单分发；调用顺序
resolveOperator → 禁言/封禁检查 → 频控 → sanitize(ugc 档) → 词表 → 机审 → FSM.assert → 落库 → 审计 → 消息。
写动作必须 clientToken；触碰文件：cloudfunctions/api-ugc-xxx/**、scripts 台账、tests/**。

【对接探针】
按 10.4 清单执行只读回读（集合清单/样例文档/路由核对），输出确认报告；禁止任何写操作。
```

### 16.3 GitHub 协作简则（环境含 GITHUB）

| 项 | 规则 |
|---|---|
| 仓库结构 | monorepo：`miniprogram/` `cloudfunctions/` `admin-web-frontend/` `scripts/` `docs/`（本手册入 docs/） |
| 分支 | `main`（保护，仅 PR 合入）← `develop` ← `feature/ugc-*`；每次改动 ≤3 文件/30 行对应一个 PR |
| 门禁 | PR 必过 `npm run verify:offline` + 契约测试；云函数改动须附云端回读回执截图 |
| 密钥 | `admin_web_key`、webhook、私钥不进仓库不进提示词；用 GitHub Secrets 存 CI 变量 |
| 台账 | 每次合入回写 HANDOFF/CHANGELOG/REGISTRY，维持 0.2 真值优先级 |

---

## 附录

### 附录 A · v4.0/v5.0 与前一版差异对照（续）

| # | 项 | v3.0 | v4.0 |
|---|---|---|---|
| H-11 | UGC 范围 | 不在本期（blog_* 承载） | **本期实施**（community_*/ugc_* 新域，blog_* 冻结） |
| H-12 | 角色 | 4 角色 | 5 角色（+community_operator） |
| H-13 | 集合 | 16+4 | 16+4+12+2 = 34 |
| H-14 | 函数 | 11+2 | 24（+8 UGC +3 对接） |
| C-15 | 定时器 | 2 个 | 3 个（+api-ugc-admin.timer） |
| C-16 | UGC 富文本 | — | **明确禁止 HTML**（8.3/9.1） |
| C-17 | 找个人帮忙 | 未涉及 | 松耦合对接域（第 10 章，探针前置） |
| C-18 | 资讯评论 | 未设计 | 与 UGC 评论同链路（bizType=article） |
| C-19 | 编辑器自定义块 | 6 类 Health Lemon 块 | 7 类（新增 `hl-servicecard` 服务卡片块，白名单 profile 同步扩展） |

### 附录 B · 权限点清单（增量）

`ugc.post.top`、`ugc.post.featured`、`ugc.post.delete`、`ugc.comment.delete`、`ugc.review.human`、`ugc.report.handle`、`ugc.user.ban`、`ugc.circle.manage`、`ugc.topic.manage`、`ugc.announce`、`ugc.words.manage`、`ugc.config.manage`、`ugc.feature.toarticle`、`service.ref.manage`、`service.stats.read`（PGC 与 editor.* 全组继承 v3.0 附录 B）。

### 附录 C · 云函数动作速查

见第 5.2/5.3 节（PGC 继承 v3.0 5.1/5.2）。

### 附录 D · 术语（增量）

| 术语 | 含义 |
|---|---|
| 机审先行 | UGC 提交先过 msgSecCheck/imgSecCheck + 词表，pass 快速发布、review 转人工、risky 拦截 |
| toughMode | 先审后发开关（community_config），健康领域重大节点切换 |
| 精选转稿 | UGC 优质帖生成 PGC 备选稿进三级审核的互通机制 |
| 求助帖 | type=help 的帖子，对接「找个人帮忙」服务卡片 |
| service_refs / refKey | CMS 侧服务快照登记表 / 引用键，对接唯一契约 |
| 松耦合对接 | 只读引用 + 跳转引流 + 事件回流，不读写对端业务集合 |

### 附录 E · 待用户拍板清单

| # | 问题 | 默认方案（未拍板时按此实施） |
|---|---|---|
| E-1 | UGC 先发后审（机审 pass 直发+抽检）还是先审后发？ | 先发后审 + 5% 抽样人审（toughMode 预留） |
| E-2 | 资讯文章是否开放评论？ | 开放，与 UGC 评论同机审链路 |
| E-3 | 配额超限预算：升级 CloudBase 套餐 or 购买资源包？ | 上线前按 12.1 实测回读后再定；代码层先做节流 |
| E-4 | 「找个人帮忙」服务数据能否只读回读？详情页路径参数？ | 阶段 11 前完成 10.4 探针（P1–P5） |
| E-5 | 私信/积分/创作者中心是否列二期？ | 二期（本期不做） |
| E-6 | 社区分包入口：新增 tabBar 还是资讯页内入口？ | 不动 tabBar，资讯详情+首页聚合入口（改 tabBar 另批） |
| E-7 | 社区上线是否同步下线存量 blog_* 动态社区入口？ | 本期并存，blog_* 冻结只读；下线另做决策 |

---

## 17. 健康档案域（本期新增，最高合规等级）

> v5.0 新增。本域是全 CMS **唯一处理个人健康数据**的模块，合规等级高于 UGC。一切设计先过《个人信息保护法》敏感个人信息与《医疗卫生机构网络安全管理办法》要求：**最小必要、单独同意、可撤回、可删除、不出域**。

### 17.1 合规基线（先于功能）

| 要求 | 落地 |
|---|---|
| 单独同意 | 首次进入健康档案页弹《健康信息处理授权书》，**独立勾选**（不与总隐私协议捆绑），记录 `consentVersion` + `consentAt`；拒绝则仅能用工具（BMI/体质测算）不落库 |
| 最小必要 | 只收「算体质/做档案所必需」字段；身高体重属必要，身份证/病历号/就诊记录**一律不收** |
| 敏感数据加密 | `health_profiles` / `health_records` / `constitution_results` 中的数值字段在应用层 AES-256-GCM 加密后存储，密钥存云函数环境变量，**不进仓库、不进集合** |
| 传输与展示 | 仅 HTTPS；任何列表接口**不返回**健康数值，详情接口按需单条返回并脱敏（如体重只返回整数、血压返回区间） |
| 用途限定 | 健康数据**只用于本人展示、体质测算、内容推荐**；禁止用于广告定向（广告域 `audience` 不得引用健康标签，硬约束） |
| 不出域 | 不上传第三方、不做跨主体共享、不进 `audit_logs` 明文（审计只记动作与记录 ID，不记数值） |
| 可删除 | 用户可一键「清空我的健康数据」，走逻辑删除 + 30 天物理清除；注销社区身份时联动清除 |
| 未成年人 | 出生日期算出 <14 岁，**禁止建档**（返回 403 + 引导监护人），14–18 岁需监护人同意文案确认 |

### 17.2 数据模型（新增 3 集合）

**health_profiles（健康档案主表，一人一条）**

| 字段 | 类型 | 必 | 说明 |
|---|---|---|---|
| openid | S | ✓ | 唯一索引 |
| consentVersion / consentAt / consentWithdrawnAt | S / D / D | ✓ | 授权书版本与时间戳；撤回时间 |
| birthYear / gender / heightCm | N / S / N | | 出生年（**只存年，不存日期**）/ male·female / 身高 |
| weightEnc / chronicTags / allergyTags | O / A / A | | AES 密文体重 / 慢性情况标签（多选，用户在预设表选） / 过敏标签。**E-10 定稿：height/weight/waist 均为选填**，缺失不阻断建档与测评，前端以完成度引导补全 |
| familyHistory | A\<S\> | | 家族史标签（预设枚举） |
| lifestyle | O | | {sleepH, activityLevel, smoke, drink, dietType} 生活方式自评 |
| disabledTags | A\<S\> | | 用户自行禁用的标签（**推荐系统必须尊重**） |
| completedRate | N | ✓ | 完成度 0–100（引导用户补全） |
| status | S | ✓ | active / withdrawn / deleted |

**health_records（健康记录流水，血压/血糖/体重/睡眠等）**

| 字段 | 类型 | 必 | 说明 |
|---|---|---|---|
| openid + type + measuredAt | S | ✓ | **联合唯一**（同人同类型同时间幂等）；type ∈ weight/bp/sugar/sleep/step/exercise |
| valueEnc | O | ✓ | AES 密文：{v1, v2?}（血压双值、血糖单值） |
| unit | S | ✓ | kg / mmHg / mmol/L / h / 步 |
| source | S | ✓ | manual 手填 / device 同步（本期仅 manual，设备预留） |
| noteFlag | S | | 异常标记：low / normal / high（**服务端按区间算，不存用户自评**） |

**constitution_results（体质检测结果）**

| 字段 | 类型 | 必 | 说明 |
|---|---|---|---|
| openid | S | ✓ | 索引 |
| engine | S | ✓ | `bmi`（规则）/ `tcm9`（九种体质问卷） |
| scores | O | ✓ | 各体质/维度得分，如 {和平:72, 气虚:35, ...} |
| primaryType / secondaryType | S / S | ✓ | 主 / 兼夹体质 |
| answers | A\<N\> | | 问卷原始选项序号（**仅当次可回溯**；**E-13 定稿：90 天到期物理删除**，由 `api-health-profile.timer` 每日兜底扫描） |
| adviceRefs | A\<S\> | | 推荐内容 ID（`health_articles`） |
| disclaimerVer | S | ✓ | 免责声明版本（「非诊断结论，仅供参考」） |
| createdAt | D | ✓ | 服务端时间 |

> 索引：`health_profiles.openid` 唯一；`health_records(openid+type+measuredAt)` 唯一、`(openid+measuredAt)`；`constitution_results(openid+createdAt)`。
> 安全规则：三集合**全部 `{read:false, write:false}`**（连本人也不得直连数据库读，必须经云函数解密与脱敏）。

### 17.3 体质检测引擎（两套，均为「倾向评估」非诊断）

**引擎 A：BMI / 基础代谢（规则型，即时出结果）**

- BMI = 体重(kg) / 身高(m)²；中国成人分级：`<18.5` 偏瘦、`18.5–23.9` 正常、`24–27.9` 偏胖、`≥28` 肥胖。
- 同时算 BMR（Mifflin-St Jeor：男 `10W+6.25H-5A+5`，女 `10W+6.25H-5A-161`）与建议日摄入区间。
- **不存原始体重明文**：只用密文在云函数内解密计算，结果只存分级与建议区间。

**引擎 B：中医九种体质问卷（量表型）**

- 依据《中医体质分类与判定》（ZYYXH/T157-2009）**公开量表结构**，9 个亚量表 × 若干条目，5 级计分（1–5）。
- 转化分 = `(原始分 - 条目数) / (条目数 × 4) × 100`；≥60 分判定为「是」，40–59「倾向是」，<40「否」。
- 输出主体质 + 兼夹体质 + 各维度雷达数据 + **分层调养建议**（饮食/起居/运动/情志），建议文本来自后台维护的 `health_tags` 关联内容，**不生成处方、不指引用药**。
- 题量与阈值放 `community_config` 同类配置表（`health_config`），可后台调；任何阈值变更写审计。
- **硬约束**：结果页与分享图固定带「本结果为体质倾向评估，不属于医疗诊断；如有不适请就医」，不可关闭。

### 17.4 云函数（新增 3 个，`scope=health` 新会话域）

| 函数 | invoke | 动作 | 说明 |
|---|---|---|---|
| `api-health-profile` | `auth != null` | `consent`（签署/查授权状态）/ `get` / `update` / `record_add` / `record_list` / `record_delete` / `clear_all` / `export` | 加解密全在函数内；`clear_all` 逻辑删 + 写审计；`export` 生成 JSON（用户可带走，满足可携权） |
| `api-health-constitution` | `auth != null` | `questions` / `submit` / `history` / `detail` | `questions` 返回题目不含答案权重；`submit` 算分 + 落库 + 写 `constitution_results` + 生成建议 |
| `api-health-admin` | `auth != null`（content 会话） | `config_get` / `config_set` / `advice_upsert` / `stats` | `health.config.manage` 权限点；**`stats` 只返回聚合匿名统计（k 匿名，n<5 不出数）**，绝不下钻到个人 |

**调用顺序**：`resolveOperator(scope=health 或 community)` → `checkPerm` / 本人校验 → **授权状态校验（consent 有效且未撤回）** → 输入范围校验（枚举/区间） → 加密或解密 → 业务 → 审计（不含数值）。

### 17.5 与内容域的联动（推荐，非定向广告）

- 体质主类型 → 映射到 `health_tags` 预设标签 → 资讯/圈子推荐加权（`api-articles.list` / `api-community-read.post_list` 支持 `personalize=1`）。
- **用户可在档案页一键关闭个性化**（`disabledTags`），关闭后推荐退化为纯编辑排序。
- 推荐只影响**排序权重**，不新增内容、不改审核结果；广告投放 `audience` 禁止读取本域任何字段（门禁加静态检查）。

### 17.6 读者端页面（分包 `pages-v2/pkg-health-profile`）

| 页面 | 说明 |
|---|---|
| 授权引导页 | 单独同意弹窗 + 用途说明 + 「仅使用工具不建档」出口 |
| 档案首页 | 完成度环 + 关键指标卡（加密数据解密后展示）+ 「清空数据」入口 |
| 指标录入 | 数字键盘 + 单位 + 区间即时提示（异常值提示复测，不阻断保存） |
| 指标趋势 | 折线（近 30/90 天），**仅本人可见**，截图分享默认打码 |
| 体质问卷 | 逐题或分页作答，可中断续答（本地草稿），进度条 |
| 体质结果 | 雷达图 + 主/兼夹体质 + 分层建议 + 关联资讯卡片 + 固定免责条 + 「重新测评」 |
| 隐私中心 | 授权状态、撤回授权、清空数据、导出数据、注销联动 |

- 分包预载：档案入口点击时 `preloadRule` 加载；**不放 tabBar**。
- 所有含健康数值的页面禁止截屏分享默认图（`wx.setVisualEffectOnCapture` 可选），分享卡片只含「我测出了 XX 体质」类结论文案，不含数值。

---

## 18. 体质检测与内容运营的衔接

| 场景 | 机制 | 合规护栏 |
|---|---|---|
| 结果页关联资讯 | 按体质标签取 `health_articles`，≤6 条，编辑已审内容 | 不推送「治疗」「治愈」类内容；词表过滤 |
| 圈子推荐 | 按体质推荐圈子（≤3 个），用户可关闭 | 不因体质做差异化广告 |
| UGC 发帖引导 | 发帖时可选「我的体质标签」（**可选，不强制**），仅存标签不存数值 | 标签不进 `community_profiles` 明文索引滥用；可随时清除 |
| 运营看板 | 后台只见「体质分布聚合」（k 匿名） | 禁止导出个人清单；禁止按体质圈人做营销 |

---

## 19. 前端设计增量（v5.0）

### 19.1 运营端新增菜单（挂「内容中心」）

| 模块 | 关键点 |
|---|---|
| 健康配置 | 问卷题目/权重/阈值、BMI 分级区间、建议文案库；变更写审计；`health.config.manage` |
| 匿名统计看板 | 体质分布、建档完成率、问卷完成率；**n<5 不出数**，无下钻、无导出个人 |
| 授权与合规 | 授权书版本管理、撤回量、清空数据量（只计数不涉内容） |

### 19.2 读者端视觉 Token 增量

| 用途 | 值 |
|---|---|
| 健康域主色 | `#0EA5A4`（青，与资讯绿/社区绿区分，避免被误认为营销） |
| 加密/私密标识 | 「仅自己可见」胶囊：底 `#EDEFF2` + 文字 `#6B7280` |
| 风险指标 | 底 `#FFF9E8` + 边框 `#F5A524`（复用警示 Token） |
| 免责条 | 底 `#F7F8FA` + 12px + `#9CA3AF`，固定展示不可关闭 |
| 圆角/间距 | 继承 v4.0 8.5（卡片 12px、页边距 12px、热区 ≥44px） |

---

## 20. 数据模型与接口增补

### 20.1 集合台账更新

v5.0 = 内容域 16 + 广告域 4 + UGC 域 12 + 对接域 2 + **健康域 3** = **37 个 CMS 集合**（全部新增，存量 43 个仍不动）。

### 20.2 函数台账更新

v4.0 的 24 个 + **健康域 3 个** = **27 个 CMS 云函数**。

### 20.3 会话域扩展

`admin_web_sessions.scope` 取值由 `content` 扩展为 `content | health`；**health 会话与 content 会话互斥**，健康域数据任何后台页面不得批量导出。C 端健康接口用 `auth != null` + openid 本人校验，不复用 content 会话。

### 20.4 权限点增量

`health.config.manage`（问卷/阈值/建议库）、`health.stats.read`（匿名聚合）、`health.consent.read`（授权状态计数）。**不设「查看用户健康数据」权限点**——后台无此能力，是设计意图而非遗漏。

---

## 21. 状态机与流程增量

### 21.1 用户授权状态

```
未授权 ──同意──► 已授权(active) ──撤回──► 已撤回(withdrawn) ──再次同意──► active
                     │                        │
                     └──清空数据──► active（数据清空，授权仍在）     └──注销联动──► deleted
<14 岁 ──► 拒绝建档（403，不落任何数据）
```

### 21.2 测评流程

进入问卷 → 拉取题目（不含权重）→ 本地续答草稿 → 提交 `api-health-constitution.submit` → 服务端算分 → 落 `constitution_results` + 生成建议 + 关联内容 → 结果页（固定免责条）→ 可选「保存为我的最新体质」。

### 21.3 断言增量

- `consentValid`：健康域任何读写前校验，撤回即拒（403 `detail.type='consent_withdrawn'`）；
- `ageGate`：出生年算出 <14 岁拒绝建档；
- `valueRange`：指标值必须在医学合理区间（如体重 20–300kg、收缩压 60–300mmHg），越界 400 提示复测，**不静默纠正**；
- `noTracking`：健康域响应禁止写入 `referral_events`、禁止进广告 `audience`（静态门禁校验）。

---

## 22. 合规与运维增量

### 22.1 安全规则（健康域）

```json
// health_profiles / health_records / constitution_results
{ "read": false, "write": false }   // 全私有，本人也须经云函数
```

### 22.2 上线前合规检查清单（缺一不可）

1. 《健康信息处理授权书》已法务过审，版本入库，`consentVersion` 可追溯；
2. 单独同意为独立勾选，拒绝后功能可用（仅不落库）；
3. 加密密钥在云函数环境变量，仓库与集合内均无明文；
4. 后台无任何个人健康数据查看/导出路径（实测验证）；
5. 结果页免责声明不可关闭，分享图不含数值；
6. 「清空数据 / 撤回授权 / 导出数据」三入口可用且实测生效；
7. <14 岁拒绝建档实测生效；
8. 健康标签未进入广告定向（代码检索 + 门禁）；
9. 匿名统计满足 k 匿名（n<5 不出数）实测；
10. 隐私政策与《用户协议》已列出健康信息的处理目的、方式、保存期限与删除途径。

### 22.3 监控增量

| 指标 | 阈值 | 处置 |
|---|---|---|
| 解密失败率 | >0.1% | 立即告警（可能为密钥轮换事故） |
| 授权撤回率 | 日 >5% | 排查授权文案与用途说明是否引起疑虑 |
| 问卷提交失败率 | >3% | 检查算分与落库链路 |
| 健康域调用量 | 计入 12.1 配额测算 | 与 UGC 增量合并评估套餐 |

### 22.4 部署增量

`api-health-*` 三个函数走开发者工具上传；密钥通过云函数环境变量配置，**禁止写入 `config.json` 或代码**；密钥轮换需双版本并行解密（旧密钥读、新密钥写）后再下线旧密钥。

---

## 23. 验收增量（H 组）

| 编号 | 场景 | 期望 |
|---|---|---|
| H-01 | 首次进入拒绝授权 | 工具可用（BMI 可算），`health_profiles` 无记录 |
| H-02 | 同意后建档 | 授权版本与时间落库；数值字段密文存储（云端回读确认非明文） |
| H-03 | 客户端直连读 `health_records` | 权限拒绝（read:false） |
| H-04 | <14 岁建档 | 403，无任何数据落库 |
| H-05 | 指标越界（体重 500kg） | 400 提示复测，不落库、不静默纠正 |
| H-06 | 九种体质问卷提交 | 转化分与判定符合 ZYYXH/T157 阈值；主/兼夹体质正确 |
| H-07 | 结果页免责条 | 固定展示、不可关闭；分享图无数值 |
| H-08 | 撤回授权后再调健康接口 | 403 `consent_withdrawn` |
| H-09 | 清空我的健康数据 | 逻辑删生效，30 天后物理清除（可查任务记录） |
| H-10 | 导出数据 | 返回本人全量 JSON（解密后），格式可读 |
| H-11 | 后台尝试查看个人健康数据 | 无此接口/无此权限点，404 或 403 |
| H-12 | 匿名统计 n<5 | 不出数（返回 null），不可下钻 |
| H-13 | 体质标签进广告定向 | 门禁静态检查失败，CI 阻断 |
| H-14 | 个性化推荐关闭 | 推荐退化为编辑排序，不再按体质加权 |

---

## 24. 实施计划增量与风险增量

### 24.1 阶段 13–14

| 阶段 | 内容 | 授权点 |
|---|---|---|
| **13** | 健康域 3 集合 + 加密工具 + `api-health-profile` + 授权书与合规入口 + H-01~H-05、H-08~H-10 | 需授权；**授权书法务过审为前置** |
| **14** | 体质引擎（BMI + 九种体质）+ `api-health-constitution` + 结果页与建议库 + 内容联动 + H-06、H-07、C-11~C-14 | 需授权 |

> 阶段 13/14 建议在 UGC 域（阶段 9–12）稳定后启动；健康域与 UGC 唯一交叉点是「发帖可选体质标签」，接口预留字段即可。

### 24.2 风险增量

| # | 风险 | 影响 | 缓释 |
|---|---|---|---|
| R15 | **健康数据泄露**（最高等级） | 法律与声誉重大风险 | 全私有规则 + 应用层加密 + 后台无查看路径 + 审计不含数值 + 上线前 10 项合规清单 |
| R16 | 密钥管理失误（密钥入库/泄漏） | 全量密文可解 | 环境变量 + 门禁扫描密钥串 + 轮换预案（双版本解密） |
| R17 | 体质结果被当作诊断 | 用户误导、平台责任 | 量表来源标注 + 固定免责条 + 建议不含处方用药 + 异常分值引导就医 |
| R18 | 授权书不合规（捆绑同意） | 监管处罚 | 独立勾选 + 版本可追溯 + 拒绝后功能可用 + 法务过审前置 |

### 24.3 二期路线增量

| 能力 | 触发条件 |
|---|---|
| 设备数据同步（微信运动/穿戴） | 用户规模与授权量达标，且完成第三方数据处理协议 |
| 健康趋势异常主动提醒 | 订阅消息能力上线 + 医疗合规评估 |
| 家庭档案（代家人管理） | 监护关系授权方案落地 |
| 体质复测对比与长期追踪 | 数据沉淀 ≥6 个月 |

---

### 附录 F · v5.0 变更对照（差异表续）

| # | 项 | v4.0 | v5.0 |
|---|---|---|---|
| V-20 | 健康档案 | 未涉及 | **本期实施**（3 集合 + 单独同意 + 字段级加密 + 可删除/可导出） |
| V-21 | 体质检测 | 未涉及 | **本期实施**（BMI 规则引擎 + 中医九种体质量表，均为倾向评估） |
| V-22 | 集合 / 函数 | 34 / 24 | **37 / 27**（+health_profiles、health_records、constitution_results；+api-health-profile、api-health-constitution、api-health-admin） |
| V-23 | 会话域 | content | content + **health**（互斥） |
| V-24 | 后台能力边界 | 可查前台用户档案（只读） | **健康数据后台一律不可见**，仅匿名聚合（k 匿名 n<5） |
| V-25 | 自定义块 | 7 类 | 9 类（+`hl-bodyindex` 指标卡、`hl-constitution` 体质测评入口块） |
| V-26 | 验收组 | A/E/U/S | +**H 组（健康域 14 条）** |
| V-27 | 风险 | R1–R14 | +R15–R18（健康数据泄露为最高等级） |

### 附录 G · 健康域决策定稿清单（E-8 ~ E-13，已拍板）

> 状态：2026-12-01 用户逐条拍板确认，**下列即为定稿口径，实施按此执行，不再作为待定项**。
> 变更须走版本记录（0.4），并同步复核第 17、19、20、22、24 章与 H 组验收。

| # | 决策 | **定稿结论** | 落点 |
|---|---|---|---|
| E-8 | 体质问卷量表 | 《中医体质分类与判定》**ZYYXH/T157-2009 九种体质**（引擎 B 主量表，固化） | 17.4、20.2、H-06 |
| E-9 | 字段级加密 | **开启**（AES-256-GCM，密钥在云函数环境变量，不进仓库不进集合）；接受约 **+15% 开发量**，已计入阶段 13 与 R15 缓释 | 17.8、20.4、22.2、24.2 |
| E-10 | 身高体重是否必填 | **选填**；完成度引导补全，**不阻断**任何功能 | 17.3、17.6 |
| E-11 | 体质推荐内容 | **默认开启**，用户可一键关闭；**仅排序加权，禁止用于广告定向与受众定向**（CI 门禁项） | 18.1、18.2、18.5、H-13 |
| E-12 | 授权书过审 | **法务/合规过审为阶段 13 硬前置**——未过审**不得采集任何健康数据**，网关层用 `HEALTH_CONSENT_READY=false` 阻断 | 17.2、22.1、24.1 |
| E-13 | 保存期限 | 档案随账号（注销即删）；`health_records` **2 年滚动**；问卷原始答案 **90 天**；`constitution_results` **2 年**；到期即物理删除 | 17.3、17.5、20.4、22.2 |

**三条不可协商的派生约束**（由上述决策直接推出，实施时不得弱化）：

1. **E-12 未满足 = 整个健康域不可用**，不是"降级为仅本地存储"。网关开关关闭时，健康域全部 action 返回 `503 health_consent_pending`，前端隐藏全部健康入口。
2. **E-9 开启意味着任何健康数值不得出现在日志、审计、上报、埋点中**。`audit_logs.action` 只记动作类型与实体 ID，异常堆栈打印前必须过脱敏函数（H-08）。
3. **E-13 的到期删除必须由定时器兜底执行**，不能只依赖写入时判断——用户长期不登录时，过期数据仍须被清理（`api-health-profile.timer` 每日扫描）。
