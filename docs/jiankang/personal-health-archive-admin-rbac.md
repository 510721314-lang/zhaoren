# 健康时空（个人健康档案管理）运营后台与 RBAC 设计

| 项 | 内容 |
|---|---|
| 版本/状态 | v0.1 / **设计稿·未实施**（T-5 产出） |
| 日期 | 2026-12-29 |
| 依据 | [design.md](file:///c:/zhaoren/docs/jiankang/personal-health-archive-design.md) v0.2 §3.3/§6/§7/§9.2；[api-contract.md](file:///c:/zhaoren/docs/jiankang/personal-health-archive-api-contract.md) v0.1；[data-model.md](file:///c:/zhaoren/docs/jiankang/personal-health-archive-data-model.md) v0.1；[decisions.md](file:///c:/zhaoren/docs/jiankang/personal-health-archive-decisions.md) v0.1（D-05 默认独立 `health-admin` + 网关路由；D-06 默认脱敏）；admin-web 现状实测（34 个 `.vue`、`admin-action` 35 个 action 文件） |
| 阶段边界 | 仅设计；**不改 `admin-web-frontend/**`、不改 `admin-web`/`admin-action`、不改网关路由/后台账号/权限配置、不部署**；拟增菜单/页面/角色/action 均标「设计拟增（未落地）」 |
| 评审记录 | 已 T-9 双专家终审（[review-report.md](file:///c:/zhaoren/docs/jiankang/personal-health-archive-review-report.md)） |

## 1. 接入方式与现状基线（D-05 默认假设）

- 后台链路沿用：`admin-web-frontend`（Vue SPA）→ `admin-web` 云函数（CloudBase HTTP 网关，**3s 硬限**）→ 写操作代理。
- **默认假设 D-05 A**：新增独立 `health-admin` 云函数，`admin-web` 网关新增前缀路由（拟 `/health/*` → `health-admin`）；**不把健康动作塞进 `admin-action`**（实测已有 35 个 `action_*.js`，避免继续膨胀）。
- 复用现有后台登录会话、`admin_accounts` 账号体系与 RBAC/Audit 底座；健康菜单在 `admin-web-frontend` 新增（设计拟增），前端构建产物随 `admin-web` 发布流程走（本阶段不实施）。
- 3s 硬限适配：后台仅做查询与轻写（冻结/分派/回复/结单/重试入队/权限变更），**任何模型调用/文件处理都不同步做**；长任务返回 `task_id`/`job_id` 后轮询或刷新列表。
- 备选分支（D-05 若改 B）：上述 action 并入 `admin-action` 白名单，页面与权限矩阵不变。

## 2. 菜单与页面清单（设计拟增 5 业务页 + 1 登录页，未落地）

| # | 菜单/路由（拟） | 页面 | 核心内容 | 弹层/抽屉 | 对应原型 |
|---|---|---|---|---|---|
| 1 | `overview` | 运营概览 | 指标卡（活跃用户/成功归档/知安问答/模型估算费用）、趋势、待处理工单/任务计数；口径见 design §12.2 | 指标说明浮层 | `#overview` |
| 2 | `users` | 用户管理 | 列表：脱敏 ID、昵称、`phone_mask`、状态（正常/已冻结）、建档时间、资料数/归档数、最近活跃；筛选/分页 | 用户详情抽屉（仅脱敏/计数）、冻结/解冻二次确认（必填原因） | `#users` |
| 3 | `tasks` | 识别任务 | 列表：`task_no`、脱敏用户、状态、页数、耗时、重试次数、创建时间、错误码；状态筛选 | 任务详情抽屉（脱敏摘要：状态/耗时/错误/尝试记录，**不展示原件/健康原文**）；后台重试（仅 `failed`，二次确认） | `#tasks` |
| 4 | `tickets` | 运营工单 | 列表：`ticket_no`（F/Q）、类型、分类、优先级、状态、提交时间、指派人；按类型/状态筛选 | 工单详情抽屉（默认脱敏摘要；原文按 §5 打码/授权才可见）、分派、回复、结单（均二次确认） | `#tickets` |
| 5 | `audit` | 权限与审计 | 上半区：员工列表/角色/状态（系统管理员可编辑/停用）；下半区：审计日志（事件号 A、操作人/角色、动作、对象、结果、时间；按操作人/对象/时间筛选） | 权限编辑弹层（角色下拉 + 变更原因，二次确认）；审计详情（仅脱敏摘要） | `#audit` |
| 6 | `login` | 后台登录 | 复用现有 `admin-web` 登录页与会话；健康菜单鉴权失败跳登录/无权限提示 | — | `#login` |

> 写操作统一交互：二次确认 + 原因必填（适用处）+ 防双击（提交中禁用）+ 成功后刷新列表并 toast（沿用项目 `admin-web-write-ui-pattern`）。

## 3. 角色定义（对应原型 4 角色 + 现有后台映射）

| 角色 code（拟） | 名称 | 对应现有后台角色（默认假设，实施时对齐） | 定位 |
|---|---|---|---|
| `health_operator` | 平台运营 | 运营 | 日常概览、用户脱敏查询/冻结、任务查询、工单分派/回复/结单 |
| `health_tech` | 技术运营 | 技术/研发 | 概览、任务查询/详情/重试、审计查询、配置读取（不含权限变更） |
| `health_reviewer` | 内容审核 | 内容审核 | 工单查询/回复/结单（侧重安全告警与反馈）、任务查询（脱敏）、审计查询（只读） |
| `health_admin` | 系统管理员 | 超级管理员/管理员 | 全部能力 + 员工权限列表/变更/停用 + 配置修改 + 审计全量 |

> 权限判定在 `health-admin` 服务端逐 action 校验（不依赖前端隐藏按钮）；未知角色/未授权一律 `FORBIDDEN`。

## 4. 角色权限矩阵（设计稿，待 T-10/U-09 确认）

图例：✅ 允许（写操作均写审计）｜👁 只读（脱敏）｜❌ 拒绝

| 能力 / action（见 api-contract §5） | 平台运营 | 技术运营 | 内容审核 | 系统管理员 |
|---|---|---|---|---|
| 访问健康时空后台菜单 | ✅ | ✅ | ✅ | ✅ |
| `overview_get` 运营概览 | 👁 | 👁 | 👁 | 👁 |
| `user_list` / `user_detail` 用户列表/详情（脱敏） | 👁 | 👁 | ❌ | 👁 |
| `user_freeze` / `user_unfreeze` 冻结/解冻 | ✅ | ❌ | ❌ | ✅ |
| `task_list` / `task_detail` 任务查询（脱敏） | 👁 | 👁 | 👁 | 👁 |
| `task_retry` 任务重试（仅 failed） | ❌ | ✅ | ❌ | ✅ |
| `ticket_list` / `ticket_detail` 工单查询 | 👁（脱敏摘要） | ❌ | 👁（脱敏摘要） | 👁（脱敏摘要） |
| `ticket_assign` / `ticket_reply` / `ticket_close` | ✅ | ❌ | ✅ | ✅ |
| 查看工单内用户反馈原文（打码） | 需单独授权（默认关闭） | ❌ | 需单独授权（默认关闭） | 需单独授权（默认关闭） |
| `audit_list` 审计查询 | 👁（仅本人操作） | 👁 | 👁 | 👁（全量） |
| `admin_list` / `admin_role_update` / `admin_disable` 员工管理 | ❌ | ❌ | ❌ | ✅ |
| `config_get` / `config_update` 健康配置 | ❌ | 👁 | ❌ | ✅ |
| 数据导出/批量导出 | ❌ | ❌ | ❌ | ❌（本期不提供，见 §7） |

**越权红线**：以上"原文查看/导出"医学敏感权限即使对系统管理员也默认关闭，仅按法务确认后开启并留痕（U-08 / D-06）。

## 5. 脱敏白名单（D-06 默认假设：后台默认不返回健康原文）

### 5.1 允许返回字段（白名单）

| 对象 | 允许返回 |
|---|---|
| 用户 | `_id`（内部 ID）/脱敏用户号、`nickname`（可打码）、`phone_mask`、`status`、`age_verified`（布尔）、`created_at`、`last_active_at`、资料数/归档数/待校对任务数（计数） |
| 识别任务 | `task_no`、脱敏用户号、`status`、`pages`、`model`、`duration_ms`、`retry_count`、`error_code`（脱敏）、`attempts[]`（时间/模型/耗时/结果）、`created_at` |
| 工单 | `ticket_no`、类型、分类（枚举）、优先级、状态、指派人、`replied_at`、脱敏后的回复摘要、`description`（**默认打码**，见 5.2） |
| 审计 | `event_no`、操作人/角色、action、target_type/id、result、`detail_redacted`、时间 |

### 5.2 禁止返回 / 必须打码

- **禁止**：`health_document.original_files` 原件 URL/fileID、任何 `structured_data` 检验数值/诊断/病史、`medical_history_enc`/`allergy_enc`/`phone_enc` 密文或明文、知安问答原文全文、`health_metric` 具体数值、云存储直链。
- **打码规则**：`phone_mask` 固定 `138****0826` 形态；工单/反馈原文默认以「分类标签 + 长度 + 摘要片段（如有）」展示，不给全文；如确需看原文，须系统管理员二次授权 + 单独审计事件 + 展示层自动遮罩敏感词/数字（默认关闭，需法务确认）。
- 任何接口响应均不得携带健康原文字段（实施时以序列化白名单实现，而非黑名单）。

## 6. 审计事件字典（写入 `health_audit_log`，只追加、无健康原文）

| # | 事件（action） | 触发 | 目标 | 必填 detail_redacted | 事件号前缀（拟） |
|---|---|---|---|---|---|
| 1 | `USER_FREEZE` | 冻结用户 | `health_profile` | 原因（文本）、用户脱敏号 | A701 |
| 2 | `USER_UNFREEZE` | 解冻用户 | `health_profile` | 原因 | A701 |
| 3 | `TASK_RETRY` | 后台重试任务 | `health_recognition_task` | `task_no`、原 `error_code`、`retry_count` | A702 |
| 4 | `TICKET_ASSIGN` | 分派工单 | `health_ticket` | `ticket_no`、指派人 | A703 |
| 5 | `TICKET_REPLY` | 回复工单 | `health_ticket` | `ticket_no`、回复长度（不存原文） | A703 |
| 6 | `TICKET_CLOSE` | 结单 | `health_ticket` | `ticket_no`、结果（resolved/closed） | A703 |
| 7 | `TICKET_DETAIL_VIEW` | 查看工单详情 | `health_ticket` | `ticket_no`、是否含打码原文 | A703 |
| 8 | `ROLE_UPDATE` | 变更员工角色 | `admin_accounts` | 员工 ID、旧角色→新角色、原因 | A704 |
| 9 | `ADMIN_DISABLE` / `ADMIN_ENABLE` | 停用/启用员工 | `admin_accounts` | 员工 ID、原因 | A704 |
| 10 | `CONFIG_UPDATE` | 修改 `health_config` | `health_config.global` | 改动字段名与旧/新值（脱敏摘要） | A705 |
| 11 | `LOGIN` / `LOGIN_FAIL` | 后台登录/失败（复用现有） | `admin_accounts` | 结果、失败原因（不存口令） | 复用既有 |
| 12 | `ORIGINAL_VIEW`（默认关闭） | 授权查看脱敏工单原文 | `health_ticket` | `ticket_no`、授权人、原因 | A703 |

**C 端/系统同表事件**（`health_audit_log`，`actor_type=user/system`，由 `health-action`/`health-worker` 写入；只追加、无健康原文）：

| # | 事件（action） | 触发 | 目标 | detail_redacted |
|---|---|---|---|---|
| 13 | `CONSENT_GRANT` / `CONSENT_REVOKE` | 授权/撤回 | `health_consent` | `scope`、`version`、结果 |
| 14 | `DOCUMENT_ARCHIVE` / `DOCUMENT_UPDATE` / `DOCUMENT_DELETE` | 归档/编辑/删除 | `health_document` | `document_id`、`version`（不存健康值） |
| 15 | `PHOTO_CONSENT` | 当次照片授权 | `health_consent` | `session_id`、`version`、结果 |
| 16 | `SAFETY_ALERT_CREATE` | 高风险/紧急风险转工单 | `health_ticket` | `ticket_no`、`risk_level`（不存问答原文） |

- 审计字段：`event_no`、`actor_type`、`operator_id`、`operator_name`、`operator_role`、`openid`（C 端/系统主体，可空）、`action`、`target_type`、`target_id`、`result`、`detail_redacted`、`created_at`（T-3 §3.7 已对齐）。
- 审计不可被后台 UI 修改/删除；查询支持按操作人/对象/时间/事件类型筛选（`audit_list`）。

## 7. 导入/导出/批量操作取舍（默认假设 U-08）

| 能力 | 决策（默认假设） | 说明 |
|---|---|---|
| 健康数据导出 | **P0 不提供** | 后台无个人健康数据导出入口；仅聚合指标（k 匿名，n<5 不出数） |
| 后台导入 | P0 不提供 | 无导入入口 |
| 批量操作 | 仅「批量重试（failed）」候选，默认单条重试 | 批量若开启须二次确认+上限+审计；本期默认不做 |
| 配置修改 | 仅系统管理员，可改 `health_config` 阈值/开关 | 修改即审计；预算/保留期类字段须提示影响 |
| 审计导出 | 不提供导出文件；仅页内查询 | 法务如需另行评审 |

## 8. 员工会话 / 登录 / 冻结接入与审计

- 登录：复用 `admin-web` 现有登录流程（账号口令/会话机制沿用项目现状）；**本文档不记录任何口令或密钥**；健康菜单不新建第二套登录。
- 会话：`health-admin` 每次调用校验 `admin-web` 会话有效性与角色（服务端白名单），会话过期 → 前端跳登录页。
- 员工冻结/停用：`admin_disable` 后会话即时失效（或下次调用拒绝）；停用写审计，需原因。
- 员工自身权限变更/停用不可自批（默认限制：`admin_disable` 不能停用自己；最后一个系统管理员不可停用/降级）。
- 健康后台账号初始化：默认仅现有系统管理员可见菜单，其余角色由系统管理员按 §4 授予（实施时走现有 RBAC 配置，本阶段不改）。

## 9. 工单枚举（后台筛选项/标签）

| 维度 | 取值（默认假设） |
|---|---|
| `kind` | `user_feedback`（用户反馈）、`safety_alert`（高风险系统工单） |
| `category` | `account`（账号/登录）、`upload`（上传/识别）、`archive`（归档/编辑）、`zhian_answer`（知安回答质量）、`metric`（日常记录）、`privacy_consent`（隐私/授权）、`other`（其他） |
| `priority` | `low` / `normal` / `high`（`safety_alert` 默认 `high`） |
| `status` | `pending` / `processing` / `replied` / `closed`（状态机见 api-contract §6.3） |
| `ticket_no` 前缀 | F=用户反馈、Q=系统安全告警（如 F397/Q309） |

## 10. 后台接口与响应字段（对齐 api-contract §5）

- `health-admin` action 清单与鉴权映射见 [api-contract.md](file:///c:/zhaoren/docs/jiankang/personal-health-archive-api-contract.md) §5；本文件 §4 提供角色矩阵（谁可调哪个）。
- 响应统一 `{ ok, code, msg, data }`；列表默认分页 `page_size≤20`，时间倒序；脱敏字段按 §5.1 白名单序列化。
- 概览口径：默认按 design §12.2（活跃/成功归档/知安问答/估算费用），实施时 T-7 校准并登记「待拍板 U-13」。

## 11. 后台验收步骤（对应 design §9.2 #12/#13，钉钉式步骤）

| 序号 | 验收项 | 验证步骤（后台） | 预期结果 | 验证通道 |
|---|---|---|---|---|
| 1 | 菜单与登录 | 打开后台 → 登录 → 查看健康时空菜单（system admin） | 菜单可见；未登录访问 `/health/*` 跳登录/401 | 后台（人工） |
| 2 | 用户脱敏 | 打开用户管理列表/详情 | 仅见 `phone_mask`/计数/状态；抓包无健康原文/无 `phone_enc` | 后台 + Network（人工） |
| 3 | 角色越权 | 用「技术运营」尝试冻结用户/查看用户列表；用「内容审核」尝试重试任务 | 返回 `FORBIDDEN`，页面无按钮/提交被拒 | 后台 + 契约测试 |
| 4 | 冻结/解冻 | 运营冻结某用户 → 确认二次确认+必填原因 → 查审计 | 用户状态变更；审计新增 `USER_FREEZE`（含原因/操作人）；解冻同理 | 后台（人工） |
| 5 | 任务重试 | 技术运营对 `failed` 任务点重试 → 查任务状态/审计 | 任务转 `queued`，`retry_count+1`，审计 `TASK_RETRY`；对 `archived` 不可操作 | 后台（人工） |
| 6 | 工单闭环 | 用户提交反馈 → 后台分派 → 回复 → 结单 → 用户端查看回复 | 状态 `pending→processing→replied→closed`；用户可见回复；审计 3 条（assign/reply/close） | 后台 + 小程序（人工） |
| 7 | 安全告警工单 | 触发高风险问答 → 后台工单列表出现 `safety_alert`（high） | 类型 Q、优先级 high、可处理闭环 | 后台 + 契约测试 |
| 8 | 审计查询 | 按操作人/对象/时间去 `audit` 筛选 | 能查到对应事件号、脱敏摘要；审计不可编辑/删除 | 后台（人工） |
| 9 | 权限变更 | 系统管理员修改某员工角色/停用（非本人） | 生效并写 `ROLE_UPDATE`/`ADMIN_DISABLE`；被停用会话失效；不可停用自己/最后管理员 | 后台（人工） |
| 10 | 无导出/批量 | 检查页面与接口 | 无个人健康数据导出入口与接口；无批量导出 | 后台（人工） |
| 11 | 3s 网关 | 调用概览/列表/重试等 | 全部 <3s 返回；模型类操作不在网关同步执行 | 后台 + 日志 |
| 12 | 健康配置读取/修改 | 技术运营只读 `config_get`；系统管理员改 `health_config`（如阈值） | 技术运营可读不可写；修改成功写 `CONFIG_UPDATE`（含字段名/脱敏变更摘要）；非系统管理员 `FORBIDDEN` | 后台 + 契约测试 |
| 13 | 员工权限列表 | 系统管理员打开 `audit` 页员工列表（`admin_list`） | 展示员工编号/角色/状态；非管理员 `FORBIDDEN` | 后台 + 契约测试 |

## 12. 待确认项

| 编号 | 事项 | 默认假设/责任方 | 落点 |
|---|---|---|---|
| RBAC-1 | 4 角色映射到现有 `admin_accounts` 角色的具体权限码 | 默认按 §4 矩阵，实施时由现有 RBAC 角色映射 | U-09 / T-10 |
| RBAC-2 | 工单原文查看是否开启「单独授权」通道 | 默认关闭；需用户/法务拍板 | D-06 / T-10 |
| RBAC-3 | 批量重试是否开放 | 默认不做，仅单条重试 | T-8 |
| RBAC-4 | 健康配置修改是否需双人复核 | 默认单人（系统管理员）+审计；法务/合规确认后调整 | T-6 / T-10 |
