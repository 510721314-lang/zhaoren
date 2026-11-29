# 找人帮忙（zhaoren）综合评价报告

> 评估日期：2026-11-30
> 仓库快照：HEAD `27ea470a`（已与远端 `origin/master` 对齐，§44 ls-remote 直连核对 SHA 一致 PASS，工作区干净）
> 性质：只读分析，未改动任何代码；所有数字均有仓库实证出处（文件路径:行号），非凭记忆编写
> 最近一次代码门禁实跑：[deploy-log.md L535](file:///c:/zhaoren/docs/deploy-log.md) 记录 v1.6.34 上传前 `verify:offline` EXIT=0 / A/B 473 EQUIVALENT（本次为 docs-only，未重跑代码门禁）
> 版本真相：deploy-log 顶部存在历史版本号重置遗留（L319 v1.6.41、L326 v1.6.45、L334 v1.6.49 等均为 10 月旧记录），按时间戳**最新在文件尾 = v1.6.34（2026-11-29，真机验收通过）**；技能文档常量里的「v1.6.42」为过时值，以台账时间戳为准。
> 诚实声明：凡标注「精确数以台账状态列为准」的项，因未逐行复算台账计数（计数与真值的对齐由 P3-47 门禁守护），结论以最新台账为准。

---

## 一、项目规模（实测，有仓库实证）

| 层 | 文件数 | 代码行数 | 证据 |
|---|---|---|---|
| 小程序前端 | 305 | **28,159**（JS 103/15,746 · WXML 67/4,358 · WXSS 66/7,516） | [tech-assessment-20261127.md L14](file:///c:/zhaoren/docs/tech-assessment-20261127.md) |
| 云函数后端 | 348（22 目录含 `_shared`） | **45,891**（21 可部署函数 + 共享层） | 同上 L15；`cloudfunctions/` LS |
| 测试与门禁 | 90 | **14,545**（`_shared` 下 72 个 test.js；用例 1264 / 0 fail） | 同上 L16；HANDOFF T-0.8 |
| 文档 | 194 个 `docs/*.md` | — | 同上 L17 |

合计约 **8.9 万行**（前端 + 后端 + 测试），属中小规模生产级小程序。

**结构特征**：
- 39 个页面 = 主包 20 + 分包 19（pkgAgreement 1 / pkgPrivacy 1 / pkgLow 17），tabBar 5 项 custom 组件（[app.json L3-99](file:///c:/zhaoren/miniprogram/app.json)）
- 21 个可部署云函数：admin-action / blog-action / demand-match / demand-publish / evaluation-submit / home-action / im-conv / im-send / init-db / order-action / order-create / order-timer / partner-action / partner-apply / payment-mock / safety-report / user-login + zz-* 探针/造数/保温 + admin-web 托管 + `_shared` 共享层
- 全栈**原生 JS**，无框架、无 TypeScript
- 120 处 `@VERIFIED` 标记、覆盖 91 个文件，集中在 utils/(23)、order-action(8)、order-detail(8)、chat(7)（全仓 Grep count）

---

## 二、各维度评价

### 1. 功能完成度：B+（主链路已落地并真机留证，剩余为资质依赖项）

- 业务主链路（发布需求 → 匹配/选单 → 四确认 → 模拟支付 → 履约 → 评价 → 取消退款 → IM → SOS 紧急求助 → 后台管理）均已实现，FUNCTION-REGISTRY 最新编号约 #223（精确条数以台账状态列为准），绝大多数状态为「已验证」。
- 业务红线均有单测 + 服务端校验守护：订单 13 态状态机 + 取消补录流转（附录A#1）、四确认「变更项双确认、其余保持」口径（附录A#4）、金额「分」整数（附录A#7）、模拟支付标记（附录A#8）、青少年单笔上限（附录A#10）、场景白名单 9 个（附录A#11）。
- 增量进展：v1.6.33（UI 三批优化：token 收敛 / bottom-sheet rpx / study 骨架屏）与 v1.6.34（耍伴详情页「动态」栏目换序）两版均**已真机验收通过**（[deploy-log.md L534-535](file:///c:/zhaoren/docs/deploy-log.md)）。
- 扣分项：①REGISTRY 中仍有部分项标注「待真机 iOS+Android」（精确条数以状态列为准），全链路真机留证尚未闭环；②三类能力为 mock 而非真实（见 §四 风险）。

### 2. 架构与代码质量：B+（配置驱动、边界清晰；原生无类型是主要短板）

- 合理之处：后端统一 `callFunction({action})` 形态 + `_shared` 跨函数共享（[tech-assessment L28](file:///c:/zhaoren/docs/tech-assessment-20261127.md)）；运行时配置 SSOT 为云端 `admin_config`，前端仅兜底（同上 L29）；分包预加载、暗黑模式、隐私检查、定位权限均已声明（app.json）。
- 主要扣分项：
  - **全栈无 TypeScript**，无编译期类型保障，接口字段变更靠人工 + A/B 等价守护，存在隐性契约漂移风险（[tech-assessment L30/L50](file:///c:/zhaoren/docs/tech-assessment-20261127.md)）。
  - 巨页历史问题已部分收敛：order-detail / chat 已阶段拆分外移（当前非空行 1316/684），publish 经量化评估不拆（1139 行），`confirm-flow.js` 545 行逼近阈值（P3-38 登记不动作）（[tech-assessment L31](file:///c:/zhaoren/docs/tech-assessment-20261127.md)）。
  - `_shared` 本质是物理副本多分发（P2-4 决策不拆），靠 SHA-256 门禁守护，长期维护成本高于 monorepo workspace。

### 3. 测试与质量门禁：A（本项目最强项，同规模罕见）

| 能力 | 现状 | 评级 |
|---|---|---|
| 离线门禁链 | `verify:offline` 串联 **30 项静态检查**（语法、SSOT、集合一致性、共享同步、require 作用域、超时策略、密钥扫描、文档链接、规则引用、PS1 BOM、空 catch 基线、台账头部对齐等）→ 实测 EXIT=0 | ★★★★★ |
| 单元测试 | **1264 用例 / 0 fail**，90 文件 14,545 行 | ★★★★☆ |
| A/B 等价守护 | 旧(A) vs 新(B) **473 用例等价比对**（110 known-evolution 豁免），防重构漂移 | ★★★★★ |
| 防假通过 | 测试脚本超时/异常退出显式判败（§6 第 6 条），不按「解析不到结果=通过」 | 纪律已固化 |
| 真值治理 | 台账头部计数门禁守护（P3-47 三期），云端回读为最高真值（§44/§7） | ★★★★★ |

真正的短板不是数量，而是形态：单测在**入口契约层 + 核心业务纯函数**覆盖扎实（四确认状态机 45 用例、取消退款编排 20 用例、退款/扣分梯度含边界与 NaN 防御——[tech-assessment L49](file:///c:/zhaoren/docs/tech-assessment-20261127.md)），但**端到端真机全链路回归不足**（未做 IDE 全页编译留证 / iOS+Android 全链路留证）。

### 4. 性能：B+（体积与分页受控，缺系统级性能基线实测）

- 包体：v1.6.34 TOTAL 891.2 KB / 主包 680.1 KB（< 2MB 无体积风险），pkg-low 198.5 KB（[deploy-log L535](file:///c:/zhaoren/docs/deploy-log.md)）。主分包划分合理。
- 配置：`lazyCodeLoading: requiredComponents` 已开（按需注入），tabBar custom，长列表分页有上限（home-action `HOME_GROUP_SIZE=8`/`SCENE_PAGE_SIZE=50`，前端 `CONFIG.PAGING`，[tech-assessment L97](file:///c:/zhaoren/docs/tech-assessment-20261127.md)）。
- 扣分项：尚未建立启动耗时 / setData 频次 / 内存的系统级性能基线（`zhaoren-perf-baseline` 技能存在但未见实测报告入台账）；Audits 体验评分只能在开发者工具 GUI 跑（§47），未见留证。此项为「未测」而非「已知差」。

### 5. 安全与合规：B+（业务红线落地扎实，资质链是唯一硬阻塞）

- 已落地：金额「分」整数禁浮点（附录A#7）、信用分分级拦截（附录A#3）、场景白名单服务端校验（附录A#11）、IM 四确认前禁自由文本（附录A#5）、隐私检查 `__usePrivacyCheck__:true`、定位/相册权限已声明、密钥扫描在门禁链内。
- 模拟能力（MVP 有意设计，非漏洞）：支付走 `payment-mock`（`is_mock=true`，收银台显著提示「模拟支付」）、人脸 `realname_face_mode=mock`、无真实短信。本期刻意为之，但提审/上线前必须切换为真实链路，且依赖资质。
- 唯一硬阻塞：T-7.3 人脸类目资质链（A1 资质 → A2 隐私指引 → A3 实名 mock → wx 切换），A3 依赖 A1，未获资质前禁止开工（[HANDOFF-20261128.md L112](file:///c:/zhaoren/docs/HANDOFF-20261128.md)）。

### 6. 工程化与文档：A（远超同规模平均）

- 194 个 docs/*.md：PRD、FUNCTION-REGISTRY、CHANGELOG、deploy-log、tech-debt-inventory、38 份 HANDOFF 跨会话交接、runbooks SOP、dev-manual 11 章、多份评审/评估报告。
- 34 个项目技能（`.trae/skills/`），把高频流程（门禁、上传、tcb 回读、push 判据、提审审计等）固化为可复用 SOP。
- 部署闭环：tcb 回读核验代码 SHA256 + 索引 + 留痕；deploy-log 每行含回滚点；六通道备份（GitHub + Bundle + H 盘 + 云端 + 资产归档 + 飞书异地）。
- 双代理评审纪律（zhaoren-tech-review）：重大改动 2/2 确认才修。

### 7. 技术债健康度：A-（高度收敛，无阻塞性债务）

- P3 系列 **56/63 已结案**，剩余 9 项中 5 项「已修待验」、4 项「有意维持/登记不修」（[tech-assessment L55-62](file:///c:/zhaoren/docs/tech-assessment-20261127.md)）。
- 真实待补仅 2 项：
  1. **P3-46**：支付提醒订阅链仅 Android 单端真机验证，iOS 锁屏通知未实证（需 iOS 测试设备）。
  2. **P1-6**：`realname_face_mode=mock`，真实人脸核身待资质（与 T-7.3 同根）。
- 空 catch 基线 200 处（190 有意设计 + 10 维持）已登记不动作（P3-1）。
- 规则配额余量偏紧：inject 约 18,306B / 19,456B，余量约 1,150B（精确数以最新实跑为准），新增规则须先精简等量旧条。

### 8. 提审上线就绪度：B-（接近但未达，阻塞在资质与真机而非代码）

- 代码侧就绪：门禁全绿、A/B 等价通过、技术债无阻塞、包体合规。
- 未达项：①T-7.3 人脸资质未解除（唯一硬阻塞）；②mock→真实能力切换（支付/人脸/短信）未做；③全链路 iOS+Android 真机回归留证未闭环（虽 v1.6.33/34 局部已真机通过）。
- 裁定：2026-11-04 已裁定**不设提审冻结期**；是否提审由用户决策，提审动作在 mp 后台手动点（AI 不代点）（[HANDOFF L114](file:///c:/zhaoren/docs/HANDOFF-20261128.md)）。

---

## 三、综合评级（在 2026-11-27 基线上叠加 v1.6.34 进展）

| 维度 | 评级 | 较 11-27 基线变化 |
|---|---|---|
| 工程纪律与门禁链 | **A（优秀）** | 持平 |
| 代码质量与可维护性 | **B+（良好）** | 持平 |
| 测试覆盖 | **B（良好偏上）** | 持平（真机证据微增） |
| 架构合理性 | **B+** | 持平 |
| 上线就绪度 | **B-（接近但未达）** | 持平（v1.6.34 真机通过为局部增量，硬阻塞未变） |
| 技术债健康度 | **A-（优秀）** | 持平 |

**一句话结论**：这是一个**工程化纪律远超平均、质量基线扎实可信**的生产级小程序项目；当前阻塞提审/上线的**不是代码质量（门禁已全绿）**，而是**人脸类目资质（T-7.3，唯一硬阻塞）、mock→真实能力切换（支付/人脸/短信）、以及 iOS+Android 全链路真机回归留证**这三项「上线前必须人工/资质完成」的环节。代码侧风险低，资质与真机侧是剩余主战场。

---

## 四、风险与短板

| 风险 | 等级 | 说明 | 缓解 |
|---|---|---|---|
| 模拟能力非真实 | 中 | 无真实微信支付、无真实人脸、无真实短信（本期 MVP 有意 mock） | 收银台已显著提示；提审前需切换真实链路（依赖资质） |
| 真机覆盖不足 | 中 | 关键链路（登录 / 支付 / 订单 / IM / SOS）未做 iOS+Android 全链路真机留证 | 台账已挂账，提审前必须补齐 |
| 无类型系统 | 中 | 全栈 JS，接口字段变更无编译期保障 | A/B 等价 + 集合一致性门禁部分对冲 |
| 巨页 / 逼近阈值文件 | 低 | 巨页已部分拆分（order-detail/chat 阶段外移），publish 量化评估不拆；`confirm-flow.js` 545 非空行（700+ 触发评估） | 触发条件命中时评估 |
| 规则配额余量偏紧 | 低 | inject 余量约 1,150B（P3-47 三期门禁守护） | 新增规则须先精简 / 下沉等量旧条 |
| 推送依赖代理 | 低 | 7897 端口曾假活（TLS 握手失败），本会话改直连通道成功 | 已建立 §44 ls-remote 核对流程，失败不误报 |

---

## 五、改进建议（按优先级）

**P0 · 提审前必做（人工/资质，AI 无法代劳）**
1. 解除 T-7.3 人脸类目资质链 → 资质到位后切换 mock 人脸 → 真实核身，同步更新隐私指引（A1→A2→A3→wx）。
2. iOS+Android 全链路真机回归（登录 / 发布 / 匹配 / 订单 / 模拟支付 / IM / SOS / 后台管理），留证入 FUNCTION-REGISTRY；补齐 P3-46 iOS 锁屏通知实证。

**P1 · 资质到位后切换真实能力**
3. mock 支付 → 真实微信支付（P1-5）、mock 人脸 → 真实核身（P1-6）、补短信 SDK；保留 mock 作为联调环境开关。

**P2 · 质量演进（可选，不阻塞上线）**
4. 关键云函数 action 逐步引入 TypeScript 或 JSDoc 类型注解，提升接口契约编译期保障，对冲无类型风险。
5. 建立性能基线实测（启动耗时 / setData 频次 / Audits 评分），入台账；避免「未测」状态长期存在。

**P3 · 长期治理**
6. 评估 `_shared` 物理副本是否演进为 monorepo workspace（当前门禁守护有效，收益需权衡）。
7. 规则配额余量偏紧（≈1.1KB），新增规则前先精简等量旧条或下沉到技能文档。

---

## 附：真值优先级
云端回读（tcb）> 仓库台账（docs/）> 本文档描述。本文数值取自 2026-11-30 仓库实测（HEAD `27ea470a`），若与云端 `admin_config` 实际值或后续变更冲突，以云端 / 最新台账为准。
