# 健康养生资讯 CMS · 任务分解（Tasks）

> 关联：[spec.md](./spec.md) ｜ [checklist.md](./checklist.md) ｜ [架构方案](../../session-log/20261130-health-cms-architecture.md)
> 纪律：每阶段独立验收；单次代码改动默认 ≤3 文件 / ≤30 行，本特性必然超出 → 按阶段单独书面授权；写库/部署/上传分别授权。

## 阶段 0 · 探针（只读，先做）

| ID | 任务 | 产出 / 判据 |
|---|---|---|
| T0-1 | 实测第 2 层可用性：控制台「身份认证 → 权限控制」能否创建自定义角色、数据模型能否建模型与行/列权限 | 截图或回执；不可用 → 记录并降级为「安全规则 write:false」 |
| T0-2 | 回读 CloudBase 调用量配额余量（周期内） | 余量 ≥1 万才允许后续部署；否则排期 |
| T0-3 | 确认企业微信机器人 webhook（`notify_config`）可用性 | 成功发送 1 条测试消息 |
| T0-4 | 确认采集首批白名单站点与授权说明 | 未提供 → 采集阶段以 `enabled=false` 交付 |

## 阶段 1 · 数据底座

| ID | 任务 | 触及 | 验收 |
|---|---|---|---|
| T1-1 | 建 16 个集合 | `init-db` 或一次性脚本 | 集合存在且字段种子正确 |
| T1-2 | 建索引（唯一索引逐条实测） | 同上 | `listIndexes` 回执逐条比对 |
| T1-3 | 安全规则：业务集合 write:false（见 spec §3 附录 A 规则） | 控制台/初始化脚本 | 客户端直写被拒 |
| T1-4 | 种子：分类 6 / 标签若干 / 作者 / 双词表 / `admin_roles` 4 角色 | 脚本 | 词表命中可复现 |
| T1-5 | 写 `audit_logs` 索引（operator+time、action+time、clientToken 唯一） | 同上 | 唯一索引实测生效 |

## 阶段 2 · 独立内容账号与会话

| ID | 任务 | 触及 | 验收 |
|---|---|---|---|
| T2-1 | `content_users` 账号模型与密码哈希（沿用 `admin_accounts` 实现方式） | 新增 1 模块 | 建号/改密/停用可用 |
| T2-2 | 会话域：复用 `admin_web_sessions`，新增 `scope='content'`，content 会话不得访问 R1-R3 action | 1-2 文件 | 交叉越权被拒 |
| T2-3 | admin-web 登录页支持「内容账号」入口 + 路由守卫区分 scope | 2-3 文件 | 两套账号互不影响 |

## 阶段 3 · 云函数引擎与 11 个函数

| ID | 任务 | 说明 |
|---|---|---|
| T3-1 | `_shared/health-auth.js`（权限点/deny/extra/quota/告警） | 规范源 + sync 脚本 |
| T3-2 | `_shared/health-state-machine.js`（两张迁移表 + 执行器） | 纯函数，可单测穷举 |
| T3-3 | `_shared/health-operator.js`（内容身份归一化） | 只认 content 会话/内容账号 |
| T3-4 | `_shared/health-sanitize.js`（富文本三道关口） | 白名单与 rich-text 对齐 |
| T3-5 | 11 个函数目录 + `index.js + action_*.js + HANDLERS` | 逐个登记 `check-handlers` / `index-ledger` / `gate-mounts` / `test-manifest` |
| T3-6 | 每个写动作落 `audit_logs`（含 clientToken 幂等） | 审计齐套 |
| T3-7 | 触发器：`api-crawl` 30min、`api-publish-scheduler` 5min（各一） | 新建后需「上传触发器」 |
| T3-8 | 入口契约测试（每函数 ≥3 例） | 拦截 wx-server-sdk 做无副作用断言 |

## 阶段 4 · admin-web 内容模块（第 1 层替代）

| ID | 任务 | 页面 |
|---|---|---|
| T4-1 | 菜单「内容中心 → 养生资讯」+ 权限守卫 | 路由 1 处 |
| T4-2 | 文章列表/编辑（表单白名单，不渲染 status 等流程字段） | Articles.vue |
| T4-3 | 审核台（待我复审/待我终审/超时；动作按钮按权限点显隐） | ReviewDesk.vue |
| T4-4 | 备选稿库（认领/清洗/提交/发布；publishMeta 预补） | Drafts.vue |
| T4-5 | 采集管理（源白名单/robots 快照/队列/日志） | Crawl.vue |
| T4-6 | 基础数据（分类/标签/作者/双词表/内容账号） | Base.vue / ContentUsers.vue |
| T4-7 | 写操作统一：二次确认 + 原因 + 防双击 + 刷新列表 | 复用后台既有模式 |

## 阶段 5 · 小程序读者端（已授权 app.json 追加分包）

| ID | 任务 | 触及 |
|---|---|---|
| T5-1 | `app.json` 追加 `subPackages: pages-v2/pkg-health`（列表/详情 2 页），不动 tabBar/已有 pages | app.json（受保护，已授权） |
| T5-2 | 列表页 + 详情页（设计见 [ui-reader.md](./ui-reader.md)） | 4 文件 |
| T5-3 | `api-articles` 对接、分享、空/错/加载态、暗色 | 同上 |
| T5-4 | 入口（首页宫格或服务页）：**需另批授权**（非受保护但属新需求） | 1-2 文件 |

## 阶段 6 · 采集落地

| ID | 任务 | 说明 |
|---|---|---|
| T6-1 | `api-crawl` 单条/批量/定时；白名单 + robots 最长前缀 + 快照 | 失败按 stage 区分可恢复 |
| T6-2 | 三级去重（URL / contentHash / simHash≤3） | 第三级只记日志待主编裁定 |
| T6-3 | 图片转存（http Buffer → `cloud.uploadFile`）≤30 张 | 失败进 imgList |
| T6-4 | `cheerio` 依赖与云端安装；选择器配置化 | 部署提示 npm 安装 |

## 阶段 7 · 联调与门禁

| ID | 任务 | 判据 |
|---|---|---|
| T7-1 | 7 条主链路演练（原创/采集/敏感/定时/下架/撤回/停用接管） | 全部通过 |
| T7-2 | 故障演练（事务中断、连点 5 次、同人审核、停用接管） | 无悬挂数据；409/403 正确 |
| T7-3 | `npm run verify:offline` | EXIT=0，A/B 与用例基线无回退 |
| T7-4 | 台账：FUNCTION-REGISTRY / CHANGELOG / deploy-log 留痕 | 须单独 docs 提交 |

## 依赖与顺序

`T0-* → T1-* → T2-* → T3-* → T4-*/T6-* → T5-* → T7-*`（T5 可与 T4 并行，但入口 T5-4 需另批）。
