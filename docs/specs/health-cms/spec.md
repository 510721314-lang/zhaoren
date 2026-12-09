# 健康养生资讯 CMS · 规格说明（Spec）

> 版本 v1.0 ｜ 2026-11-30 ｜ 状态：**暂不实施（2026-12-09 用户拍板）——设计稿归档，未动代码**
> 决策记录：2026-12-09 裁定「暂不做，只归档设计稿」；技术路线（admin-web 运营壳 + 独立内容账号）与范围（后台管理 + 读者端 2 页 + 采集）保持不变，后续正式立项再启动。
> 上游：[架构方案（C 路线）](../../session-log/20261130-health-cms-architecture.md) ｜ 需求依据：[需求文档 V3.1 整合版](../../健康养生资讯CMS权限与发布流程优化方案_V3.1_整合版.md)
> 落地方式：数据模型/状态机/三级审核/采集照需求文档；运营壳用 admin-web；运营身份独立内容账号体系。

## 1. 范围

**包含**：16 个集合与索引、11 个云函数、三层权限（第 2/3 层原样，第 1 层 admin-web）、两条三级审核链路（原创稿 / 采集备选稿）、敏感词与广告法双词表、定时发布、采集（白名单/robots/队列/三级去重/图片转存/富文本净化）、后台 6 个页面、小程序读者端分包 2 页。

**不包含**：真实支付、C 端投稿（contributor）开放注册、CMS 扩展、评论/点赞互动、多语言、内容推荐算法。

## 2. 角色与权限

### 2.1 角色（4 个，独立于 admin_accounts）

| 角色键 | 名称 | 定位 | 关键权限点 |
|---|---|---|---|
| `editor` | 编辑 | 认领、清洗改写、提交审核 | `article.create/submit/read.own`、`draft.claim/save/submit` |
| `chief_editor` | 主编 | 复审 + 敏感稿医学复核 | `article.review.l2`、`draft.review.l2`、`article.medical_review`、`draft.medical_review`、`audit.read` |
| `publisher` | 总编 | 终审发布/下架/撤回/采集配置 | `article.review.l3/publish/offline/recall`、`draft.review.l3/publish`、`crawl.*`、`user.manage` |
| `sysadmin` | 系统管理员 | 账号与配置，不做业务审核 | `*`（通配，写审计） |

> 与需求文档 6 角色（admin/chief_editor/senior_editor/reviewer/editor/contributor）的映射：`publisher`←`chief_editor`，`chief_editor`←`senior_editor`+`reviewer`，`editor` 不变；`contributor` 本期不开放。医师复核并入主编属已接受风险（见架构 §5 R3）。

### 2.2 权限判定顺序（每个运营动作固定五步）

`resolveOperator(scope=content)` → `checkPerm(权限点)` → `FSM.assert(迁移+require)` → 业务事务 → 审计 + 通知。

失败码：`401` 无身份/未注册、`403` 无权限或停用/断言失败、`409` 乐观锁或并发冲突、`429` 配额、`400` 参数/元数据/广告法词。

## 3. 数据模型（16 集合）

### 3.1 health_articles（正式文章）

| 字段 | 类型 | 必填 | 说明 |
|---|---|---|---|
| name / summary | string | 是/否 | 标题 ≤60 字；摘要 ≤80 字 |
| cover | string | 是 | cloud:// fileID |
| content | string | 是 | 原创 Markdown；采集为净化后 HTML |
| categoryId / subCategoryIds / tagIds / authorId | string/array | 是/否 | 关联分类、副分类、标签、作者 |
| readMinutes / audience / caution / top / order | number/array/string/bool | 否 | 展示与排序 |
| status | enum | 是 | draft/reviewing/final_review/rejected/scheduled/published/offline；**仅云函数写** |
| publishTime / createTime / updateTime | datetime | 是/— | 定时发布依据 |
| viewCount | number | 否 | 云函数原子自增 |
| sourceType / draftPoolId | enum/string | 是/否 | original / crawl |
| sourceSite / sourceUrl / copyright / authorization | string/enum | 采集稿必填 | 转载合规展示 |
| authorOpenid / submitTime / reviewerOpenid / reviewTime / reviewComment / riskLevel | — | 否 | 流程字段，后台表单不渲染 |

索引：`status+publishTime`、`status+top+order`、`authorOpenid+status`、`sourceUrl`。

### 3.2 draft_pool（采集备选稿）

字段按需求文档 2.2A.1：`rawTitle/cleanTitle/rawHtml/cleanHtml/rawSummary/cleanSummary/sourceSite/sourceUrl(唯一)/contentHash/simHash/status(枚举)/ownerOpenid/claimedTime/submitTime/reviewComment/copyright/authorization/riskLevel/reviewerApproved/medicalReviewerOpenid/publishedArticleId/publishMeta/imgList/imgsMigrated/version/crawlTime`。

索引：`sourceUrl` 唯一、`ownerOpenid+status`、`contentHash`、`simHash`。
状态：pending/editing/reviewing/final_review/published/rejected。

### 3.3 review_tasks（审核待办）

`bizType(article|draft) + bizId` 唯一；`title/riskLevel` 冗余；`node(l2|l3|medical|done|rejected)`；`ownerOpenid`（责任人键 = openid 或 `content:<id>`）；`l2Operator/l3Operator/medicalOperator`；`enterTime/slaHours(24|12)`；`comment`。
索引：`ownerOpenid+node`、`l2Operator`、`enterTime`、`bizType+bizId` 唯一。

### 3.4 配置与治理集合

- `health_categories`：name/icon/order/status；
- `health_tags`：name/heat/status；
- `health_authors`：name/avatar/title/certNo(不对外)/intro/status；
- `content_users`（原 `users`）：username 唯一 / pwd_hash / role / extraPerms / denyPerms / dailyQuota / status；`cmsUid`、`bindToken` 保留闲置；
- `admin_roles`：role→perms 数组 + `cmsRole`/`cloudbaseRole`/`selfReviewForbid`；
- `audit_logs`：operator(openid 或 content:id) / role / action / bizType / bizId / result / msg / clientToken(唯一) / time；
- `sensitive_words`：word/category(efficacy|absolution|disease)/status；
- `ad_law_words`：word/lawRef/status；
- `notify_config`：type(perm_alarm|review_notify|crawl_notify|sla_overdue)/webhookUrl/enabled。

### 3.5 采集集合

`crawl_sources`（host 唯一、siteName、enabled、robotsSnapshot、robotsRules、robotsFetchTime、titleSelector/contentSelector/removeSelectors、imgCdnHosts、crawlDelayMs、remark）、
`crawl_configs`（sourceId、urlList、frequencyMinutes≥30、maxPerRun、enabled、lastCrawlTime）、
`crawl_tasks`（sourceId+url 唯一、status、failCount<3、lastError）、
`crawl_logs`（url/host、ok、msg、stage(whitelist|robots|fetch|parse|dedup|img|write|ad_law)、draftId、simHash、contentHash、time）。

## 4. 状态机（唯一真相源）

实现为 `_shared/health-state-machine.js` 的迁移表 + 执行器，任何函数不得自写 `if (status === ...)`。

**文章**：`draft.submit→reviewing`；`reviewing.review_l2→final_review`、`.reject→rejected`、`.medical_approve→reviewing(签署)`；`final_review.approve→published`、`.schedule→scheduled`、`.review_l3_reject→reviewing`；`scheduled.timer_publish→published`、`.cancel→draft`；`published.offline→offline`、`.recall→reviewing`；`offline.online→published`。

**备选稿**：`pending.claim→editing`；`editing.save→editing(version+1)`、`.release→pending`、`.submit→reviewing`；`reviewing.review_l2→final_review`、`.reject→editing`、`.final_reject→rejected`、`.medical_approve→reviewing(签署)`；`final_review.approve→published`、`.reject→editing`；`rejected/published` 终态。

断言：`notSelf`、`medicalIfSensitive`、`meta:['categoryId','cover']`、`version`、`comment`、`copyright=full→authorization`、`imgsMigratedOrConfirmed`。执行器统一做条件更新（claim/release/approve 并发闩）。

## 5. 接口（11 函数）

| 函数 | 动作 | 入参要点 | 返回/错误 |
|---|---|---|---|
| api-articles | list | page/pageSize/categoryId/tagId/topOnly | 仅 published，`{code:0,data:{list,total}}` |
| | detail | id | 校验 published；viewCount `_.inc(1)`；同 openid 同文 5min 节流 |
| api-submit | submit | id, clientToken | 双词表扫描；广告法词→400；写 authorOpenid/submitTime；建 review_tasks(l2) |
| api-review | review_l2 / reject / review_l3_reject / medical_approve / approve / schedule / offline / online / recall / list_todo | id, comment?, meta?, publishTime?, version?, clientToken | list_todo 只查 review_tasks |
| api-draft-claim | claim / release | id | 条件更新；`stats.updated=0`→409 |
| api-draft-save | save | id, version, cleanTitle/cleanHtml/cleanSummary, copyright?, authorization? | owner+version+复扫+白名单+净化；version+1 |
| api-draft-submit | submit | id, version, imgsConfirmed? | 409 冲突；copyright=full 需 authorization |
| api-draft-publish | review_l2 / reject / final_reject / medical_approve / approve | id, comment?, meta?, publishTime? | approve：事务建文+回写+关单+审计；meta=event.meta‖publishMeta |
| api-crawl | single / batch / sources_upsert / timer | url / urls(≤50) / source | 白名单→robots→三级去重→抓取→图片转存→净化入库 |
| api-publish-scheduler | timer | — | scheduled 且 publishTime≤now → published |
| api-user-manage | upsert / disable / bind / list / whoami | — | whoami 只读返回 role/perms/todoCount |
| api-notify | internal_event | secret, coll, docId, changedFields | 内部密钥校验；失败只记日志 |

统一返回 `{code:0,data}` / `{code,msg,detail}`；`clientToken` 唯一索引幂等。

## 6. 业务流程

1. **原创稿**：后台建稿(draft) → 提交(双扫) → 主编复审 → [敏感] 主编复核签署 → 总编终审（未来时间→scheduled）→ 定时发布；下架/上架/撤回（撤回清签署并重建 review_tasks）。
2. **采集备选稿**：配置采集源(白名单+robots+选择器) → 手动单条或批量入队 → 定时器消费（≤10/次，可恢复失败重试 3 次）→ 入库 pending → 编辑认领 → 清洗保存 → 提交 → 复审 → [敏感] 签署 → 总编一键发布（事务：建文章 + 双向回写 + 关单 + 审计）。
3. **读者端**：`api-articles.list` 分页（top desc, order desc, publishTime desc）→ `detail`（浏览自增）。

## 7. 非功能

- **安全**：所有业务集合客户端 `write:false`；后台所有写走云函数；流程字段不进表单；字段白名单过滤未授权字段；`invoke` 规则按附录 B。
- **合规**：采集仅白名单 + robots 留证；版权三档（keep_only 只发摘要+署名+链接）；广告法词直接拒绝；敏感稿先签后发；读者端展示「内容仅供参考，不构成医疗建议」。
- **性能**：列表分页 ≤20；审核台单字段等值查询走索引；发布事务只做 5 步文档操作，通知放事务外；采集单函数 ≤10 条、图片 ≤30 张、抓取超时 15s。
- **配额**：2 个定时器（30min / 5min）；上线前回读 CloudBase 调用量余量（余量 <1 万禁并行部署）。

## 8. 验收

见 [checklist.md](./checklist.md)（按三层权限 / 三级审核 / 采集 / 发布一致性 / 审计 / 读者端 / 门禁分 7 组）。

## 9. 开放问题（阻塞项）

1. 第 2 层「数据模型 + 自定义角色」在个人版是否可配（阶段 0 探针）。
2. `content_users` 密码策略是否沿用 `admin_accounts`（错误锁定/重置）。
3. 采集首批白名单站点与授权说明（无授权 → `enabled=false`）。
4. 读者端入口位置（首页宫格 / 服务页）需另批页面改动。
5. 企业微信机器人 webhook 地址。
