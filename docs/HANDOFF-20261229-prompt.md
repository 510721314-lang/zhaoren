# 找人帮忙 · 新任务投喂提示词（健康簿设计阶段接手 · 2026-12-29）

> 用法：**把本文件全文作为新任务第一条消息**（或 `@docs/HANDOFF-20261229-prompt.md`）。
> **继承声明**：先读上一版全文 `docs/HANDOFF-20261227-prompt.md` 与 `docs/HANDOFF-20261227.md`（并读六段交接链正文）；未被本稿标记作废/替代的条目全部继续有效；与上一版冲突时以本稿 §2/§7 实测值为准。
> 本稿是**健康簿设计阶段接手的投喂提示词**，不改变唯一交接指针：现行交接稿仍为 `docs/HANDOFF-20261227.md`（规则中 HANDOFF 指针未改）；本稿已登记 README/CHANGELOG。
> 生成时实测（Asia/Shanghai）：HEAD = origin/master = **`025aba0f`**；`verify:offline` **EXIT=0**（A/B **475** = 237 explicit + 238 auto / 用例 **1325** pass 0 fail / known **118**）；规则配额 inject **18857B / 19456B**（余 599B）；本稿入库后 HEAD 会前进一步，回执一律以 `git rev-parse HEAD` 实测为准（应 ≥ `025aba0f`）。

---

## §0 开场回执校验（先回执，再等我派活；不得先动代码）

| 编号 | 要求 | 校验方式 |
|---|---|---|
| **T-0.1** | 工作目录唯一 = `c:\zhaoren`（历史 `h:\zhaoren`、桌面拷贝已废弃） | 回执写明实测 cwd |
| **T-0.2** | `git rev-parse HEAD` 应 ≥ `git rev-parse origin/master`，且均应为 `025aba0f…` 或其**后继**；允许的唯一合法差值 = 本提示词自身那笔 docs 提交尚未推送；出现其它分叉/落后 → 立即报告停手 | 实测双哈希 + `git log --oneline origin/master..HEAD` |
| **T-0.3** | `npm run verify:offline; "EXIT=$LASTEXITCODE"` 必须 **EXIT=0**（A/B 475 / 用例 1325 / known 118；计数合法漂移以 tech-debt 头部为准，EXIT≠0 即红）。红即停，不得绕过、不得先改码。随后 `npm run verify:attest; "EXIT=$LASTEXITCODE"`；若报「超 24h」先重跑一次 `verify:offline` 刷新凭证再 attest | 贴 EXIT 与关键计数行 |
| **T-0.4** | 工作区**允许**清单（用 `git -c core.quotepath=false status --short` 比对）：①4 个 `D`（`docs/CMS/CMS 全量 UI 设计…/20261218/health-cms-v64-*.html`）②8 个未跟踪 `docs/CMS/*.docx` ③未跟踪目录 `docs/CMS/…/20261222/`、`docs/CMS/用户为中心的CMS/`、`docs/jiankang/` ④`M project.private.config.json` ⑤本提示词文件自身（`??` 或已提交）。**以上全为用户自有资产：禁止提交、删除、改动**；其余任意 `M/??/D` 须先报告 | 逐条比对并列出实际项 |
| **T-0.5** | **本阶段边界（覆盖常规开发授权）**：①只产出设计文档、契约与任务拆解，**禁止修改业务代码/配置/数据库/云存储规则/云函数/部署/体验版/提审**；②4 个现有配置文件禁改：`miniprogram/app.json`、`miniprogram/sitemap.json`、根 `project.config.json`、根 `project.private.config.json`；禁新建 `ext.json`；③`app.js`/`app.wxss`/公共组件/`utils/`/登录态/接口字段/集合/缓存 key 属高危，即使后续获准开发也须停问；④若设计任务需要改动代码或配置，先停下报告，不得自行实施 | 回执声明已知悉并复述边界 |
| **T-0.6** | 固定环境事实（**公开标识，非凭据**）：云环境 `cloud1-d9gkefwcp5c777088`；AppID `wxbc4a4afacdf234f5`；CLI `C:\Program Files (x86)\Tencent\微信web开发者工具\cli.bat`；GitHub `510721314-lang/zhaoren`。**凭据红线**：`admin_web_key`、订阅模板 id、腾讯位置 key、token、云函数密钥、原型演示口令均禁止写入仓库/提示词/注释；原型演示口令由用户提供，需复核时向用户申请 | 回执复述 |
| **T-0.7** | **必读文件（开工前全文读，非抽查）**：①`.trae/rules/project-rules-core.md`（§0–§9 + 附录A）②`.trae/rules/project_rules-20261013.md` ③`.trae/rules/zhaoren-release-freeze.md` ④`.trae/documents/project-rules-full-20261029.md`（按 §N 检索）⑤`docs/README.md`、`docs/AGENTS.md` ⑥`docs/FUNCTION-REGISTRY.md`、`docs/CHANGELOG.md`（近 15 行）、`docs/tech-debt-inventory-20261123.md`（头部关键计数表）、`docs/deploy-log.md`（尾部 8 行）⑦上一版投喂稿 `docs/HANDOFF-20261227-prompt.md`（195 行）与 `docs/HANDOFF-20261227.md`（80 行）⑧**六段交接链正文**：`docs/HANDOFF-20261213.md` + `docs/HANDOFF-20261213-b.md` + `docs/HANDOFF-20261214.md` + `docs/HANDOFF-20261220.md` + `docs/HANDOFF-20261222.md` + `docs/HANDOFF-20261227.md` ⑨**健康簿三件套（本轮核心）**：`docs/jiankang/personal-health-archive-design.md`（v0.1，550 行）、`docs/jiankang/personal-health-archive-tasks.md`（v0.2，105 行）、`docs/jiankang/personal-health-archive-review-v0.1.md`（74 行）⑩`docs/ARCHITECTURE.md`、`docs/DATA_MODEL.md`（注意部分数字过期，以实测为准）、`docs/PRD/PRD.md` 相关章节 ⑪v6.4 手册 `docs/CMS/健康及生活养生资讯CMS_技术开发设计运维手册_v6.4.md` §17/§22/§23 与 `docs/specs/health-cms/spec.md`（该 spec 是 CMS 归档，不是健康档案域，勿混为依据） | 回执列出已读文件 |
| **T-0.8** | **项目记忆必须读（本机实际路径）**：`c:\Users\DC\.trae-cn\memory\projects\-c-zhaoren--p2-f953b3c8ed7b028eaf39\project_memory.md`（347 行）+ 跨项目画像 `c:\Users\DC\.trae-cn\memory\user_profile.md`（37 行）。上一版提示词写的 `C:\Users\Administrator\...` 是另一机器/历史笔误，本机以 `C:\Users\DC\...` 为准。平台记忆只作旁证，冲突以 docs + git 为准 | 回执引用至少 3 条相关记忆 |
| **T-0.9** | **激活全部技能**：本项目 **37 个**技能全部在 `.trae/skills/`（已入 git），以项目内 `SKILL.md` 为准，插件同名技能不替代。开工前至少直读与设计/评审/沉淀/门禁相关技能：`zhaoren-tech-review`、`zhaoren-handoff-prompt`、`zhaoren-experience-sedimentation`、`zhaoren-frequent-flows`、`zhaoren-audit`、`zhaoren-config-sync`、`powershell-windows-traps`；其余技能清单见 §5，凡涉及对应场景先加载再执行 | 回执声明「已加载 X 个技能」并点名 |
| **T-0.10** | **回执格式固定**：输出清点表 `| 编号 | 原文要点(≤20字) | 我的理解/落点 | 状态(接收/存疑/不符/缺失) |`。**清点范围 = 本稿新增可执行项：T-0.1~T-0.11（11）+ C-3.13~C-3.18（6）+ C-4.14~C-4.20（7）+ E-6.13~E-6.20（8）+ H-7.1~H-7.8（8）= 40 条**；上一版 20261227 prompt 的 T-0.1~T-0.11 / C-3.1~C-3.12 / C-4.1~C-4.12 / E-6.1~E-6.12 / T-7.1~T-7.11 已声明继承、不重复清点（但必须读全文）。§1、§2、§5 为参考索引段，不作清点项。清点完成后**停下等我派活** | 表内编号数 = 40 |
| **T-0.11** | **只读基线确认（不写云端）**：本设计任务不要求改云端；仅需确认 `docs/specs/` 三件套存在且与 §2 一致；**不得**调用任何写库/部署/上传命令。上一版遗留的 watch 灰度三键回 0 等运维待办按上一版执行、不属本设计任务，除非我在当轮点名 | 回执贴文件存在性/行数实测 |

---

## §1 继承基线与上一版落点

**本稿为补丁式交接**：上一版 `docs/HANDOFF-20261227-prompt.md` + `docs/HANDOFF-20261227.md` 全部未标记失效的条目继续有效；本稿只覆盖健康簿设计阶段的新增状态与待办。上一版 27 条落点表与 47 条清点项按原文继承，不在本文件重复搬运。

**生态/资产继承总原则**：
- 规则、技能、项目记忆、台账、runbooks、脚本、基线与测试资产全部继承，不重新发明；遇问题先读对应技能与台账。
- 本机工作区中用户自有资产（CMS 4 个 D、8 个 docx、`20261222/`、`用户为中心的CMS/`、`docs/jiankang/`、`M project.private.config.json`）继续禁止任何 AI 提交/删除/修改。
- 上一版运维待办（T-7.1 三键回 0、T-7.2~T-7.11 等）仍有效，但**不属本设计任务执行范围**；本任务只做健康簿设计文档与任务拆解。

---

## §2 本任务基线（参考用，非清点项）

### 2.1 Git / 门禁实测（2026-12-29）

- `HEAD` = `origin/master` = **`025aba0f`**（提交 `025aba0f docs(spec): 健康簿设计任务拆解v0.2与双专家审定记录`）。
- 本健康簿工作流已入库提交（均在 master 且已推送）：
  - `1faac5e5` 新增个人健康档案管理（健康簿）设计文档 v0.1
  - `ed678001` 补读增量（授权弹层/监测弹层/后台权限与冻结弹窗）
  - `ab8de2d7` 密码解锁后补齐任务/工单/登录/照片解读等页面取证
  - `a9f4ba88` 补齐运营概览近期任务明细并确认原型全部页面已读
  - `025aba0f` 健康簿设计任务拆解 v0.2 + 双专家审定记录
- 最近一次 `verify:offline`：**EXIT=0**；A/B **475**（237 explicit + 238 auto）、用例 **1325 pass / 0 fail**、known **118**；`verify-attest` 曾写入 head=`a9f4ba88`（本轮新提交后请按 T-0.3 重跑刷新）；`check-doc-links`：**EXIT=0**（38 live 文档 / 124 条链接，旧值；新增文档后以重跑为准）。
- 规则配额：inject **18857B / 目标 19456B / 余 599B**；`max§ 48`；未改常驻规则。

### 2.2 健康簿设计资料现状

| 文档 | 版本/行数 | 状态 |
|---|---|---|
| `docs/jiankang/personal-health-archive-design.md` | v0.1 / 550 行 | 评审稿（待决策）；**含旧口径数字，待 v0.2 订正**；原型全部页面/弹层已实测取证（证据索引 §11） |
| `docs/jiankang/personal-health-archive-tasks.md` | v0.2 / 105 行 | 已按双专家 v0.1 审定修订；待用户决策（现用户已批准执行） |
| `docs/jiankang/personal-health-archive-review-v0.1.md` | v0.1 审定记录 / 74 行 | 已完成；最终终审报告另见 T-9 产出 `review-report.md` |

### 2.3 用户已批准事项（本轮决策）

1. **执行方式 B 已批准**：先按「默认假设」推进 T-1~T-8 设计文档，在 `personal-health-archive-decisions.md` 标注假设与可切换点；最终在 T-10 决策包一次性拍板 D-01~D-12。
2. **最终终审报告与 v0.1 审定记录分文件已同意**：v0.1 记录保留，最终为 `docs/jiankang/personal-health-archive-review-report.md`。
3. **T-11 文档治理纳入本阶段已同意**：README 文档地图、CODE_DOC_MAPPING、CHANGELOG 同步 + `check-doc-links.js`/`verify:offline` 结果登记。
4. **本阶段只产出设计文档和任务拆解，不直接开发代码**（用户原话确认）。

### 2.4 上游项目基线（上一版继续有效，摘要）

- 项目：微信原生小程序 + 腾讯 CloudBase + admin-web；现有 **39 页 / 3 分包 / 5 项自定义 tabBar**；**39 集合**（init-db 声明 32 + 运行时 7）；**22 个云函数目录**（21 云函数 + `_shared`）；`admin-action` 实测 **35 个 action_*.js**；后台 `admin-web-frontend/src/views` 递归 **34 个 .vue**（含 Layout/Login/4 面板组件，口径需注明）。
- 上一版运维基线：体验版 **v1.6.83**（TOTAL 924.9KB / 947,106B，承载 `8448905f`）；REGISTRY 上限 **#330**（缺 #323）；技术债未闭合 **4 项**（P3-46/60/72/73）；watch 灰度末态见上一版 §2（**本设计任务不修改任何云端配置**）。
- 上一版待办 T-7.1（2026-12-28 17:25 CST 三键回 0）时间已过、本任务不自动执行；如用户未另指派，保持上一版口径，不擅写库。

---

## §3 约束（本稿新增 C-3.13~C-3.18，全部硬性；C-3.1~C-3.12 继续继承）

| 编号 | 约束 | 依据 |
|---|---|---|
| **C-3.13** | **本阶段零代码/零配置/零数据库/零部署**：只允许新增或修改 `docs/jiankang/personal-health-archive-*.md`、`docs/HANDOFF-20261229-prompt.md`（如需）、`docs/README.md`、`docs/CODE_DOC_MAPPING.md`、`docs/CHANGELOG.md`、`docs/session-log/` 等文档；禁止修改 `miniprogram/**`、`cloudfunctions/**`、`admin-web-frontend/**`、任何 config、集合、云存储规则、admin_config | 用户确认 + tasks §4 |
| **C-3.14** | **执行方式 B**：D-01~D-12 先按默认假设设计，必须在 `decisions.md` 逐项记录「状态（默认假设/已拍板/暂缓）、选项、默认假设、可切换点、影响」；**不得把默认假设写成用户已拍板**；T-10 由用户一次性拍板 | 2026-12-29 用户决策 B |
| **C-3.15** | **审定与分文件**：v0.1 审定记录与 T-9 最终终审报告分文件；所有设计文档头部标「设计稿·未实施」及版本/日期/依据；未完成 T-9 双专家审定不得宣称设计定稿 | 用户 2026-12-29 同意 + tasks §1/§6 |
| **C-3.16** | **单一权威源**：识别/工单/授权状态机由 `personal-health-archive-api-contract.md`（T-4）唯一定义；`design.md` v0.2 §5/§6 收敛为指针（数据模型以 T-3 为准、接口以 T-4 为准）；所有「待定义/待确认」统一台账；拟增集合/云函数/action/页面数字一律标「设计拟增（未落地）」，不与现有 39 集合/21 云函数/39 页混算 | tasks v0.2 §1/§2/§4 |
| **C-3.17** | **决策与审定门**：T-9 按 `zhaoren-tech-review` 双代理独立审定（2/2 确认才立项整改；1/1 主对话核实或登记）；专家输出必须为 Markdown 结论表且带判定列，禁用 Explore 型子代理替代；T-10 决策包必须包含每项决策的选项/影响/推荐/风险/不决策后果 | tasks v0.2 §6 + zhaoren-tech-review |
| **C-3.18** | **旧口径订正纪律**：仅在 T-1/T-2 产出设计文档 v0.2 时按实测订正旧数字（39 页/3 分包/5 tabBar/39 集合/34 vue/35 action；健康档案域依据为 v6.4 手册 §17/§22/§23）；不改历史 CHANGELOG/HANDOFF 原文；原型演示口令、后台口令、任何 key 不写进仓库 | 审定记录 A-04/A-09/A-24~A-27 + 凭据红线 |

---

## §4 约定与工具链（本稿新增 C-4.14~C-4.20；C-4.1~C-4.13 继续继承）

| 编号 | 约定 | 关键命令/口径 |
|---|---|---|
| **C-4.14** | **每批次开发循环（设计版）**：读输入 → 写目标文档 → 自检（链接/行号/无凭据/无悬空）→ `node scripts/check-doc-links.js` → `npm run verify:offline` 取 EXIT → `git add <指定路径>` → docs commit（业务代码/docs/测试三类隔离）→ push → 同通道 `ls-remote` 核 SHA | 先 commit 再 push 分两步 |
| **C-4.15** | 文档校验与格式：所有 `file:` / 相对链接必须可达；`CHANGELOG.md` 行内链接用 `file:///c:/zhaoren/...` 绝对形式；长表格追加避免 Edit 匹配长行，可用 `[System.IO.File]::AppendAllText(..., UTF8 no BOM)`，改后 `git --no-pager diff --numstat` 核对；中文 `.ps1` 若新建须 UTF-8 BOM（本阶段原则上不新建脚本） | `check-doc-links.js` / `verify:offline` |
| **C-4.16** | Git 安全：只允许按路径 `git add <path>`；禁 `git add -A/.`、`git commit -a`、`push --force/--mirror`、改写已推历史；禁 `git clean -fd/-fdx`、`git checkout -- .`、`git restore .`、`git stash`、`git reset --hard`；push 先试代理 `7897`，失败再试 `7890`，均失败停手报告；判成功必须同通道 `git ls-remote origin master` == 本地 HEAD | 用户工作区有未入 git 的 CMS 资产，误删不可恢复 |
| **C-4.17** | 文档模板：头部固定表（版本/状态/日期/依据/阶段边界/评审记录）；决策台账列「编号｜事项｜选项｜默认假设｜状态｜拍板结果｜日期｜影响」；结论带 `文件:行号`，不写「大概/可能」；不臆造路由/字段/action，对不上标【待后端确认】 | docs/README §五 + tasks v0.2 |
| **C-4.18** | 原型复核（如需要）：浏览器操作须精确点击（UIA element_id 或先截图确认坐标），**禁止盲点**；演示口令向用户索取，不写入仓库；读后证据写 design §11，不重做已完成的全部页面读取 | 用户 2026-12-29 要求 + design §11 |
| **C-4.19** | 专家评审执行：`zhaoren-tech-review` 双代理，`general-purpose` 型（非 Explore）；prompt 首尾夹逼「只输出 Markdown 结论表、必须含判定列」；2/2 确认才立项；整改写入最终 `review-report.md` 并保留「验证者修正」 | tasks T-9 |
| **C-4.20** | 收尾与治理：每批 docs 提交后按 T-11 同步 README/CODE_DOC_MAPPING/CHANGELOG；如新增/更新 HANDOFF/prompt，须跑 `node scripts/check-handoff-coverage.js <上一版> <新稿>` 取 EXIT=0；不改 `.trae/rules/` 指针，除非用户当轮明确批准 | tasks T-11 + 本稿生成验证 |

---

## §5 资产索引（参考用，非清点项；全部已入 git，除用户自有资产）

**规则四件 + 归档**：`.trae/rules/project-rules-core.md`（常驻 §0–§9 + 附录A）、`.trae/rules/project_rules-20261013.md`（索引/区间）、`.trae/rules/zhaoren-release-freeze.md`（真值优先级/开工顺序/冻结约束，HANDOFF 指针指向 20261227 链）、`.trae/rules/miniprogram-config-guard.md`、归档 `.trae/documents/project-rules-full-20261029.md`（按 `^## N.` 检索）。

**项目记忆（本机）**：`c:\Users\DC\.trae-cn\memory\projects\-c-zhaoren--p2-f953b3c8ed7b028eaf39\project_memory.md`（347 行）；跨项目 `c:\Users\DC\.trae-cn\memory\user_profile.md`（37 行）。

**健康簿设计文档（6 个 specs 文件中的 3 个）**：
- `docs/jiankang/personal-health-archive-design.md`（v0.1，550 行）
- `docs/jiankang/personal-health-archive-tasks.md`（v0.2，105 行）
- `docs/jiankang/personal-health-archive-review-v0.1.md`（74 行）
- 其他 specs：`realtime-watch-design.md`、`real-pay-extend-funding-spec.md`、`env-isolation-spec.md`；CMS 归档 `docs/specs/health-cms/spec.md`（非档案域）。

**技能 37 个（`.trae/skills/`，全是项目内版本）**：`admin-web-cdp-automation`、`admin-web-remote-access`、`admin-web-write-ui-pattern`、`cloud-backup-restore`、`cloud-console-test-driver`、`cloud-entry-contract-test`、`cloud-function-split`、`error-message-tracing`、`mini-a11y-perf-check`、`mini-interaction-motion`、`mini-ui-beautify`、`miniprogram-audit`、`miniprogram-automation-test`、`miniprogram-entry-reachability`、`mp-pre-release-audit`、`mp-privacy-release`、`mp-reason-input-fullchain`、`powershell-windows-traps`、`reference-ui-redesign`、`tcb-readback-verify`、`wechat-cloudfunction-deploy`、`wx-cloud-deploy`、`wxapp-ui-polish`、`zhaoren-audit`、`zhaoren-auto-accept-test`、`zhaoren-config-sync`、`zhaoren-desktop-control`、`zhaoren-experience-sedimentation`、`zhaoren-frequent-flows`、`zhaoren-handoff-prompt`、`zhaoren-notice-latency`、`zhaoren-ops`、`zhaoren-perf-baseline`、`zhaoren-realdevice-adb-test`、`zhaoren-report-evidence-review`、`zhaoren-tech-review`、`zhaoren-watch-realtime`。

**台账 / 运维资产**：`docs/FUNCTION-REGISTRY.md`（0~#330，缺 #323）、`docs/CHANGELOG.md`、`docs/deploy-log.md`（末条 v1.6.83）、`docs/tech-debt-inventory-20261123.md`（未闭合 4 项：P3-46/60/72/73）、`docs/session-log/`（40 个文件）、`docs/runbooks/`（29 个文件，重点 `deploy.md`/`troubleshooting.md`/`backup-restore.md`/`pre-release-filing-checklist.md`/`release-zero-checklist.md`/`ios-device-acceptance.md`）、`docs/ARCHITECTURE.md`（部分旧数字，以实测为准）、`docs/DATA_MODEL.md`（旧数字，以实测为准）、`docs/API.md`、`docs/COMPONENTS.md`、`docs/PAGE_SPEC.md`、`docs/PRD/PRD.md`、`docs/CMS/健康及生活养生资讯CMS_技术开发设计运维手册_v6.4.md`（§17/§22/§23 健康档案域设计）、`docs/CODE_DOC_MAPPING.md`（已补健康设计文档反向索引）。

**代码/资产计数（实测）**：`scripts/` 104 个文件；`cloudfunctions/` 22 个目录（21 云函数 + `_shared`）；`miniprogram/app.json` 39 页 + 3 分包 + 5 项 tabBar；`cloudfunctions/init-db` 规范集合 39；`admin-action/action_*.js` 35；`admin-web-frontend/src/views` 34 个 `.vue`；`_shared` 测试 92 个测试文件 / 1325 用例（A/B 475 / known 118）；`cloudfunctions_baseline/` 11 个已跟踪 `.js`（**只读**，禁改/禁部署/禁当恢复源）；`.verify-offline-status.json`（gitignored 凭证）。

**上一版交接/投喂**：`docs/HANDOFF-20261227.md`（唯一交接指针链末）+ `docs/HANDOFF-20261227-prompt.md`（195 行）+ 前序 `docs/HANDOFF-20261213.md`、`-20261213-b.md`、`-20261214.md`、`-20261220.md`、`-20261222.md`。

**用户自有未入 git 资产（只读禁动）**：`docs/CMS/CMS 全量 UI 设计…/20261218/health-cms-v64-*.html`（4 个 D）、`docs/CMS/*.docx`（8 个未跟踪）、`docs/CMS/…/20261222/`、`docs/CMS/用户为中心的CMS/`、`docs/jiankang/`、`M project.private.config.json`。

**资产继承契约**：不得重新发明本项目已有约定；凡遇设计评审/沉淀/门禁/交接/部署/真机类问题先加载对应技能并按技能执行；技能与台账冲突时以台账+代码实测为准，并当场订正技能（走 `zhaoren-experience-sedimentation`）。

---

## §6 经验教训（本稿新增 E-6.13~E-6.20；E-6.1~E-6.12 全部继承）

| 编号 | 结论 |
|---|---|
| **E-6.13** | **旧口径数字实测已证伪**：`miniprogram/app.json` = 39 页/3 分包/5 项 tabBar（不是 45/4）；现有 39 集合（不是 38/31）；后台 `.vue` 34 个（旧 32）；`admin-action/action_*.js` 35 个（旧 33）；健康档案域设计出处在 v6.4 手册 §17/§22/§23，**不是** `docs/specs/health-cms/spec.md`（那是 CMS 归档）。T-1/T-2 产 v0.2 时必须订正，不要沿用旧数字。 |
| **E-6.14** | **v0.1 双专家审定已落地**：2/2 问题 5 组已在 tasks v0.2 修正——决策台账 `decisions.md` 独立于 `decision-brief.md`；T-2 新增 `frontend-ia.md`（批次 1 = 3 份）；依赖表为唯一源（T-2/T-3/T-6 并行，T-4 等 T-3，T-5 等 T-4，T-7~T-11 串行）；T-3 依赖 D-02 并收敛 v6.4；T-11 文档治理纳入。不要退回旧版结构。 |
| **E-6.15** | **补丁式交接**：本稿是 20261227 prompt 的叠加层，必须同时读两份全文；上一版编号默认继续有效。已跑 `check-handoff-coverage.js docs/HANDOFF-20261227-prompt.md docs/HANDOFF-20261229-prompt.md` 应为 **ALL OK**（EXIT=0）。本机记忆路径是 `C:\Users\DC\...`，上一版写的 `Administrator` 是历史笔误。 |
| **E-6.16** | **不要误把 v0.1 当定稿**：design.md 仍是 v0.1（含旧数字与待补齐模板）；用户当前只批准了「方式 B + 分文件 + T-11」，**未拍板 D-01~D-12**；默认假设只写入决策台账，不得冒充用户决定。 |
| **E-6.17** | **原型读取已闭环**：全部页面/弹层已实测并记入 design §11，新任务不需重复逐页读取；只有当设计需要补证且用户提供演示口令时才复核（精确点击、禁盲点、口令不入库）。 |
| **E-6.18** | **工作区混杂用户资产**：CMS 的 4 个 D / 8 个 docx / 多个未跟踪目录与 `docs/jiankang/` 均为用户资产；本任务只新增/修改健康设计文档与台账。任何 `git add` 只按明确路径，禁止全局清理或暂存。 |
| **E-6.19** | **旧运维待办不擅自代执行**：上一版 T-7.1 三键回 0、T-7.2 真机验收、B5 key 轮换、备份/审计等与健康簿设计无关；本任务不碰云端/数据库/部署/体验版，除非用户在当轮明确点名。 |
| **E-6.20** | **设计交付 ≠ 代码实施**：最终交付为设计文档、任务拆解、审定报告、决策包；报告必须区分「设计稿已产出」与「代码未实施/未验证」，不得以「系统已具备/上线」等措辞误导用户；T-10 完成后等待用户决策再谈开发。 |

---

## §7 本任务待办（H-7.1~H-7.8，均为设计文档工作）

| 编号 | 事项 | 谁做 | 现状/口径 |
|---|---|---|---|
| **H-7.1** | **T-0 决策台账初始化**：新增 `docs/jiankang/personal-health-archive-decisions.md`，录 D-01~D-12 的选项/推荐/默认假设/状态/可切换点；明确记录用户已批准「方式 B、分文件、T-11 纳入」；未拍板项标「默认假设（待 T-10 用户拍板）」 | AI → 用户最终拍板 | 依赖 tasks §2 T-0；不得把默认假设写成已拍板 |
| **H-7.2** | **批次 1 设计**：T-1 → `design.md` v0.2（补模板/状态全集/统计口径/待确认台账，旧数字订正）；T-2 → `frontend-ia.md`；T-3 → `data-model.md`（含 v6.4 收敛映射与安全规则设计稿）；完成后自检 + docs commit + push | AI | 完成标准按 tasks v0.2 T-1/T-2/T-3 的 DoD；依赖 D-02/D-11 按默认假设记录 |
| **H-7.3** | **批次 2 设计**：T-4 → `api-contract.md`（状态机唯一定义源）；T-5 → `admin-rbac.md`（5 业务页+登录页、RBAC、审计、脱敏）；T-6 → `compliance.md`（同意版本/用户权利/AI 风控/DPA/资质）；完成后自检 + docs commit + push | AI | T-4 先于 T-5；T-6 可与 T-4 并行；依赖 D-04/D-05/D-06/D-07/D-08/D-12 按默认假设 |
| **H-7.4** | **批次 3 设计**：T-7 → `test-acceptance.md`（14 条验收清单细化为可执行步骤、成本假设与复算条件）；T-8 → `roadmap.md`（P0~P3、依赖、上线门槛、风险与熔断）；自检 + docs commit + push | AI | 等批次 2 完成；成本按原型样例假设并标注待报价复算 |
| **H-7.5** | **批次 4 终审**：T-9 按 `zhaoren-tech-review` 派双代理（general-purpose，非 Explore）独立审 T-1~T-8 产物；2/2 问题整改，1/1 登记裁决；产出 `personal-health-archive-review-report.md`（与 v0.1 记录分文件）；自检 + docs commit + push | AI（双专家审定） | 2/2 才立项；验证者修正必须留痕；不得跳过终审 |
| **H-7.6** | **批次 5 决策包 + 治理**：T-10 → `personal-health-archive-decision-brief.md`（每项含选项/影响/推荐/风险/不决策后果，供用户批准/修改/暂缓）；T-11 → README/CODE_DOC_MAPPING/CHANGELOG 同步，跑 `check-doc-links.js` 与 `verify:offline` 记录 EXIT，提交推送 | AI → 用户拍板 | 完成后停下等用户决策，不进入代码实施 |
| **H-7.7** | **全程边界看护**：任何文件若触及 `miniprogram/**`、`cloudfunctions/**`、`admin-web-frontend/**`、protected configs、DB/云存储/部署/体验版 → 立即停手报告；不修改用户自有未跟踪资产；不改 `.trae/rules` 指针 | AI | 违反即返工 |
| **H-7.8** | **上一版遗留**：20261227 prompt 的 T-7.1~T-7.11（watch 回 0、提审核对、备份、审计等）继续有效但**不在本设计任务范围**；除非用户在当轮点名，不得擅自执行；本任务完成后更新交接指针/台账时须说明「健康簿设计进行中」并保留旧待办 | 用户/AI 按旧稿 | 不阻塞本设计任务，但不得遗忘/删除旧待办 |

---

**现在请先输出 §0 的 T-0.10 清点表（本稿新增 40 条），然后停手等我派活。**
