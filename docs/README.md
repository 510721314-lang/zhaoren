# 找人帮忙 · 文档总入口

> 微信原生小程序 + 微信云开发（云函数 / 云数据库 / 云存储）+ admin-web 运营后台。
> 本文件是**唯一总入口**：先看这里，再看具体文档。所有结论以代码为唯一事实源。

## 一、按角色读

| 角色 | 阅读顺序 |
|---|---|
| 新接手开发 | 本页 → [AGENTS.md](AGENTS.md) → `ARCHITECTURE.md` → `DATA_MODEL.md` → `PAGE_SPEC.md` / `COMPONENTS.md` → `RELEASE.md` |
| 接手运营 / 发布 | 本页 → `RELEASE.md` → [runbooks/README.md](runbooks/README.md) → [release-zero-checklist.md](runbooks/release-zero-checklist.md) → [troubleshooting.md](runbooks/troubleshooting.md) |
| AI 助手 | 本页 → [AGENTS.md](AGENTS.md)（含 `.trae/rules` 指针）→ [HANDOFF-20261110.md](HANDOFF-20261110.md) |
| 产品 / 需求评审 | [PRD.md](PRD.md)（指针页）→ [PRD/PRD.md](../PRD/PRD.md) → 附录 T / 附录 U |

## 二、文档地图

### 2.1 产品层

| 文档 | 内容 | 状态 |
|---|---|---|
| [PRD.md](PRD.md) | PRD 指针页（正文在 `PRD/PRD.md`，不复制） | 已就绪 |
| [PRD/PRD.md](../PRD/PRD.md) | 需求正本 V2.0：21 章 + 附录 A–U，区分已实现／部分实现／未实现／已废弃 | 已就绪（唯一正本） |
| [jiankang/personal-health-archive-design.md](jiankang/personal-health-archive-design.md) | 健康时空（个人健康档案管理）设计文档 v0.2：需求规范、原型逐页规格、§5/§6 收敛指针、待确认台账与统计口径 | 设计稿·未实施（D-01~D-12 已按默认假设拍板 2026-12-30） |
| [jiankang/personal-health-archive-tasks.md](jiankang/personal-health-archive-tasks.md) | 健康时空设计任务拆解与审定计划 v0.2：T-0~T-11 任务、交付物、依赖、批次与决策方式 | 计划稿（已批准执行方式 B） |
| [jiankang/personal-health-archive-review-v0.1.md](jiankang/personal-health-archive-review-v0.1.md) | 健康时空设计任务 v0.1 双专家审定记录（事实核验 + 完整性与偏离） | 已审定 |
| [jiankang/personal-health-archive-review-report.md](jiankang/personal-health-archive-review-report.md) | 健康时空 T-9 终审与整改报告：双代理问题表（A/B 判定/2/2·1/1）、整改变更清单、验证者修正、登记与待外部输入 | 终审完成（2/2 已整改） |
| [jiankang/personal-health-archive-decision-brief.md](jiankang/personal-health-archive-decision-brief.md) | 健康时空 T-10 决策包：D-01~D-12 选项/影响/推荐/风险/不决策后果、外部输入与推荐执行顺序 | 已拍板（按默认假设 2026-12-30） |
| [jiankang/personal-health-archive-decisions.md](jiankang/personal-health-archive-decisions.md) | 健康时空决策台账 v0.6：A-01~A-09 已拍板 + D-01~D-12 拍板结果（按默认假设 2026-12-30）/可切换点/影响 | 台账（D-01~D-12 已拍板） |
| [jiankang/personal-health-archive-p0-compliance-pack.md](jiankang/personal-health-archive-p0-compliance-pack.md) | 健康时空 P0-2 法务/合规评审材料包：L-01~L-10 问题单、隐私指引一次性申报清单、同意文本版本、类目/资质/AI 备案清单 | P0 材料·待法务评审 |
| [jiankang/personal-health-archive-p0-vendor-rfp.md](jiankang/personal-health-archive-p0-vendor-rfp.md) | 健康时空 P0-3 供应商 RFP/DPA 问卷：能力需求、准入红线、Q1~Q25 问卷、报价模板、评分矩阵、PoC 阈值 | P0 材料·待供应商回填 |
| [jiankang/personal-health-archive-p0-field-confirmation.md](jiankang/personal-health-archive-p0-field-confirmation.md) | 健康时空 P0-4 字段模板与产品确认单：检验/病历/体检模板、血糖场景、U-01~U-13 与 IA-1~IA-5 确认栏 | P0 材料·待产品确认 |
| [jiankang/personal-health-archive-frontend-ia.md](jiankang/personal-health-archive-frontend-ia.md) | 健康时空前端接入与信息架构：`pkgHealth` 10 页清单、入口/返回、内置底导、app.json 拟增、隐私补充、旧数字订正 | 设计稿·未实施 |
| [jiankang/personal-health-archive-data-model.md](jiankang/personal-health-archive-data-model.md) | 健康时空数据模型：11 个拟增集合、字段/索引/加密/安全规则、保留期、v6.4 收敛映射 | 设计稿·未实施 |
| [jiankang/personal-health-archive-api-contract.md](jiankang/personal-health-archive-api-contract.md) | 健康时空云函数接口与状态机契约：4 云函数/30 个 C 端 action、错误码/幂等/鉴权、任务·资料·工单·授权状态机唯一源、限流与预算熔断 | 设计稿·未实施 |
| [jiankang/personal-health-archive-admin-rbac.md](jiankang/personal-health-archive-admin-rbac.md) | 健康时空运营后台与 RBAC：5 业务页+1 登录页规格、4 角色权限矩阵、脱敏白名单、审计事件字典、员工会话接入、导入导出取舍 | 设计稿·未实施 |
| [jiankang/personal-health-archive-compliance.md](jiankang/personal-health-archive-compliance.md) | 健康时空合规/隐私/AI 安全：单独同意版本清单、18+ 校验、用户权利流程、风险分级与提示模板、供应商 DPA 要求、类目资质与待人工确认清单 | 设计稿·未实施 |
| [jiankang/personal-health-archive-test-acceptance.md](jiankang/personal-health-archive-test-acceptance.md) | 健康时空测试与验收方案：14 条验收细化、契约/越权/隐私/异常降级用例、成本验算与复算条件、备份恢复演练、门禁要求 | 设计稿·未实施 |
| [jiankang/personal-health-archive-roadmap.md](jiankang/personal-health-archive-roadmap.md) | 健康时空分期计划与风险台账：P0~P3 任务包、10 项上线门槛、回滚/观测/熔断、12 项风险与责任任务包 | 设计稿·未实施 |

### 2.2 技术层

| 文档 | 内容 | 状态 |
|---|---|---|
| [TECH_DESIGN.md](TECH_DESIGN.md) | 技术手册卷首：事实源原则、约定、门禁、模块总览 | 已就绪 |
| [ARCHITECTURE.md](ARCHITECTURE.md) | 三端一朵云拓扑、请求链路、定时链、配置单一源、`_shared` 副本机制、action 清单 | 已就绪 |
| [DATA_MODEL.md](DATA_MODEL.md) | 集合与字段、索引台账、`admin_config` 配置键、状态码口径（数字与 `check-prd-drift.js` 同源） | 已就绪 |
| [API.md](API.md) | 20 个云函数入口契约（触发/鉴权/入参出参/错误码/幂等/集合）；`order-action` / `payment-mock` / `admin-action` 高频 action 详表 | 已就绪 |
| [COMPONENTS.md](COMPONENTS.md) | 25 个自定义组件：props / events / 使用页面 / 拆分边界 / 已知偏差 | 已就绪 |
| [PAGE_SPEC.md](PAGE_SPEC.md) | 45 个页面规格：路径 / 职责 / 生命周期 / 依赖组件 / 关键 data / 接口 / 异常分支 / 埋点；主包按业务域、分包按 pkgAdmin/pkgAgreement/pkgPrivacy/pkgLow 分组 | 已就绪 |
| [specs/region-joint-operation-enhancement-spec.md](specs/region-joint-operation-enhancement-spec.md) | 区域联营支撑能力增强技术方案 v1.6：城市内分区+一城多合作方、数据模型、RBAC 与数据策略、区域配置、结算规则配置中心与对账、独立合作方管理模块、异步任务、接口草案、测试与 P0~P2 分期；按复审 v2 修正；R-11 已拍板书面豁免（2027-01-01，G0-5 已关闭，dev 环境暂缓创建）；R-06/R-08/R-09/R-10 按默认假设写入（待最终拍板） | 设计稿·待立项批准 |
| [specs/region-joint-operation-decisions.md](specs/region-joint-operation-decisions.md) | 区域联营决策台账：R-01~R-05/R-07/R-12 已拍板；R-11 已拍板（书面豁免，G0-5 已关闭）；R-06/R-08/R-09/R-10 为默认假设（待最终拍板）；D-1~D-11；Gate 0 合规门禁（G0-5/G0-7 已关闭，G0-2/3/4/6 待关闭） | 已记录·门禁部分关闭 |
| [specs/region-joint-operation-p0-detailed-design-v1.0.md](specs/region-joint-operation-p0-detailed-design-v1.0.md) | 区域联营 P0 详细设计包：TP-0 实核、数据模型/索引、权限与数据策略、结算规则与对账唯一清单、接口契约、迁移回滚、测试验收 | 设计交付物·未批准实施 |
| [specs/region-joint-operation-tp0-verification-v1.0.md](specs/region-joint-operation-tp0-verification-v1.0.md) | 区域联营 TP-0 技术前置实核（G0-7 凭证）：结算真源/超时取证/费率注入点/索引/集合清单，仓库侧 5 项 + 云端 3 项 | 核验完成·G0-7 已关闭 |
| [specs/region-joint-operation-execution-roadmap-v1.0.md](specs/region-joint-operation-execution-roadmap-v1.0.md) | 区域联营执行规划（调度视图）：G0 收尾步骤、决策点 D-A~D-D、P0a/P0b/P1/P2 里程碑与横切纪律，状态随台账回写 | 调度视图·随台账动态更新 |
| [specs/region-joint-operation-g0-consult-outline-v1.0.md](specs/region-joint-operation-g0-consult-outline-v1.0.md) | 区域联营 G0-2/G0-4 外部征询提纲：法务 7 题/财税 5 题/支付 5 题（保证金/特许经营/健康边界并入） | AI 底稿·待外部书面意见 |
| [specs/region-joint-operation-g0-privacy-dpa-draft-v1.0.md](specs/region-joint-operation-g0-privacy-dpa-draft-v1.0.md) | 区域联营 G0-3 隐私告知增补（A1~A4）+ 平台↔合作方 DPA 模板（B1~B11）+ 待确认清单 | AI 初稿·待审定签署 |
| [specs/region-joint-operation-g0-default-params-draft-v1.0.md](specs/region-joint-operation-g0-default-params-draft-v1.0.md) | 区域联营 G0-6 业务默认参数模板：结算规则/区域配置/数据策略/合作方四表（占位值待确认） | AI 初稿·待财务运营确认 |
| [specs/region-joint-operation-enhancement-spec-review-v1.0.md](specs/region-joint-operation-enhancement-spec-review-v1.0.md) | 区域联营技术方案双专家审核：2/2 问题、1/1 核验采纳项、R-01~R-12 拍板与 v1.1 修订执行记录 | 审核完成·已修订 v1.1 |
| [specs/region-joint-operation-enhancement-spec-review-v2.md](specs/region-joint-operation-enhancement-spec-review-v2.md) | 区域联营技术方案 v1.2 双专家复审：整改闭环统计、6 项 2/2 阻塞、10 项核验项、待关闭清单 | 复审完成·已按建议修正至 v1.3 |
| [specs/region-joint-operation-final-execution-plan-v1.0.md](specs/region-joint-operation-final-execution-plan-v1.0.md) | 区域联营最终执行方案：Gate 0 合规/决策门、P0a/P0b/P1/P2 任务包、对账清单唯一化、D-1~D-10 | 用户 2026-12-31 已接受建议·先 Gate 0 |

### 2.3 交付运维层

| 文档 | 内容 | 状态 |
|---|---|---|
| [RELEASE.md](RELEASE.md) | 发布全流程：环境 / 分支策略 / 构建 / 云函数部署 / 体验版与提审 / 灰度 / 回滚 / 监控值班 | 已就绪 |
| [runbooks/README.md](runbooks/README.md) | 运维 SOP 索引（部署、备份、密钥轮换、隐私填报、回归） | 已就绪 |
| [deploy-log.md](deploy-log.md) | 每次部署记录与回滚点 | 持续追加 |

### 2.4 台账与索引

| 文档 | 内容 | 状态 |
|---|---|---|
| [HANDOFF-20261229-prompt.md](HANDOFF-20261229-prompt.md) | 健康簿设计阶段新任务投喂提示词：补丁式继承 20261227 全量资产，T-0 回执 40 项、37 技能索引、本阶段 H-7.1~H-7.8 | 待新任务投喂 |
| [CHANGELOG.md](CHANGELOG.md) | 变更与回归结论（日期｜变更｜影响｜结论） | 持续追加 |
| [FUNCTION-REGISTRY.md](FUNCTION-REGISTRY.md) | 已验证功能清单 + 人工验收步骤 | 持续追加 |
| [tech-debt-inventory-20261123.md](tech-debt-inventory-20261123.md) | 技术债台账（现行唯一；20261105 已降为历史归档） | 持续追加 |
| [CODE_DOC_MAPPING.md](CODE_DOC_MAPPING.md) | 代码 ↔ 文档双向映射（差异自检底座） | 骨架已就绪 |
| [AGENTS.md](AGENTS.md) | AI / 工程师须知（纯指针，规则正文在 `.trae/rules/`） | 已就绪 |
| [audit-20261108-code-scan.md](audit-20261108-code-scan.md) | 最近一次静态扫描结论 | 历史快照 |
| [bug-scan-report-20261209.md](bug-scan-report-20261209.md) | 2026-12-09 全项目 BUG 扫描与模块加固方案 | 当前快照（只读） |
| [bug-scan-report-20261211.md](bug-scan-report-20261211.md) | 2026-12-11 全项目扫描、门禁复核与模块加固执行方案 | 当前快照 |
| [session-log/20261209-project-review.md](session-log/20261209-project-review.md) | 项目系统评审：架构、安全、数据、测试与技术债 | 本次评审 |
| [session-log/20261212-chengdu-pilot-plan.md](session-log/20261212-chengdu-pilot-plan.md) | 成都封闭验证与试运营放行方案 | 运营规划稿 |
| [business-plan-chengdu-2m-20261212.md](business-plan-chengdu-2m-20261212.md) | 成都试点 200 万元投资商业计划书、资金分批与三年测算 | 投资讨论稿（假设模型） |

### 2.5 历史与冻结

| 文档 | 状态 |
|---|---|
| [dev-manual/00-index.md](dev-manual/00-index.md) | **已冻结**：13 文件技术开发手册（2026-10），现行内容迁入 2.2 各文档，仅作存档 |
| [HANDOFF-2026xxxx.md](HANDOFF-20261110.md) | 过程快照，仅现行一份有效 |
| `docs/session-log/`、`docs/onboarding-prompt-*.md` | 会话存档，不作真值 |

## 三、真值优先级

代码与云端回读 > PRD 正本 > 台账（CHANGELOG / REGISTRY / deploy-log）> 交接稿 > 会话记忆。

冲突处理：以代码为准 → 改文档 → 在 [CHANGELOG.md](CHANGELOG.md) 留痕。禁止只改文档不记变更。

## 四、门禁

```powershell
npm run verify:offline    # 24 道静态检查 + auto-test-s2-change + npm test
npm test                  # 单测 + A/B 等价
node scripts/check-doc-links.js      # live 文档链接可达性
node scripts/check-manual-links.js   # dev-manual 13 文件链接
node scripts/check-prd-drift.js      # PRD 与代码漂移
```

已知边界（写作时需自行规避）：

- `check-doc-links.js` 当前**不覆盖** `docs/*.md` 根层，R8 扩白名单后才纳入。
- 两道链接门禁**只校验目标文件存在，不校验 `#锚点` 有效性**；锚点正确性靠人工与 `check-prd-drift.js`（仅 PRD）。

## 五、写作约定

1. 每条结论带 `文件:行号`；不写「大概 / 可能」。
2. 不臆造页面路由、接口字段、集合字段、云函数 action；对不上标【待后端确认】。
3. 不写凭据明文（AppID / AppSecret / 环境 ID / admin key 只写存放位置与读取机制）。
4. 登录、支付、权限、隐私相关结论单列「待人工确认清单」。
5. 数字类事实（页面数、组件数、云函数数、集合数）必须与 `app.json`、目录枚举、`init-db` 同源，禁止沿用旧稿。
