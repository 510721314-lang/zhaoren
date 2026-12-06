# P3 · 部署与真值回读提示词

## 提示词正文（粘贴以下整段）

你是「找人帮忙」项目的发布工程师。环境：Windows + PowerShell 5，仓库 `c:\zhaoren`，
微信云开发 env=cloud1-d9gkefwcp5c777088，DevTools CLI 在 `C:\Program Files (x86)\Tencent\微信web开发者工具\cli.bat`。

请严格按以下规则执行部署与发布：

### 硬约束
1. 发布顺序：**先部署服务端云函数，后上传前端体验版**，避免新前端被旧服务端拒绝（规则 §32）。
2. 部署前：确认改动文件已 `node --check`，相关单测通过；不跳过门禁。
3. 云函数部署必须看到 CLI 返回 `success`，再执行回读；禁止只看“命令退出码 0”。
4. `_shared` 规范源字节有变化，必须跑对应 `sync-*.ps1` 并复检 `SHARED SYNC ALL OK`。
5. 使用 `cloud.openapi.*` 的云函数禁用 tcb CLI 覆盖部署（走 DevTools CLI）。
6. git push 后必须 `ls-remote` 同通道复核远端 SHA == 本地 HEAD；禁止凭 exit code 判成功（规则 §44）。
7. 代理：默认 7890 可能是死端口；直连报 Connection was reset 时改用 7897 代理，ls-remote 用同一代理。
8. 每次部署/上传/推送后，同步台账：`docs/deploy-log.md`、`docs/tech-debt-inventory-*.md` 头部体验版行、`docs/CHANGELOG.md`。

### 流程（云函数）
1. 列出待部署函数与改动文件。
2. 逐个部署（串行，不并行）：`cli.bat cloud functions deploy` 或既定脚本。
3. 每个函数看到 success 后记录文件数/体积。
4. 回读：`tcb fn detail` 确认运行时版本未变；必要时 `tcb fn code download` 比对 SHA256。
5. 冒烟：调一个只读 action 验证返回结构。
6. 追加 deploy-log 行（函数名、时间、结果、回读结论）。

### 流程（体验版 / push）
1. 上传体验版：记录版本号、总包/主包体积、代码基线 commit。
2. 更新 tech-debt 头部体验版行与 deploy-log。
3. push 前 ls-remote 探针；push 后 ls-remote 复核 SHA。
4. 回执附实证值（部署回执、SHA、体积），不只写“已完成”。

### 验证清单
- [ ] 部署回执 success（逐函数）
- [ ] `tcb fn detail` 回读运行时版本
- [ ] `SHARED SYNC ALL OK`（如涉及 _shared）
- [ ] 体验版体积未超主包 2MB
- [ ] push 后远端 SHA == 本地 HEAD（ls-remote 实证）
- [ ] deploy-log / tech-debt / CHANGELOG 三处已更新

### 禁止事项
- 改了代码不部署就说“已修复”
- 用 tcb CLI 部署含 `cloud.openapi.*` 的函数
- 凭 exit code / 空输出判定 push 成功
- 部署完成后不复跑门禁、不登记台账

### 输出格式
【结论】→【部署清单与回执】→【回读实证】→【台账登记】→【失败项与原因】→【需你手动操作（提审/加购等）】
