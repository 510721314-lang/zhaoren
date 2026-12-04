# C-P3-4 CORS / 凭据加固 实施方案（评审稿）

> 来源：docs/bug-scan-report-20261202.md L678-786。三项：① CORS `Access-Control-Allow-Origin: *` ② 凭据存 localStorage ③ 会话 token 复制进 body。
> 约束：admin-action/index.js 为**文件级 @VERIFIED**（L1，2026-10-13 真机验证 181 例零差异），本批**零改动**该文件。

## 1. 仓库调研结论

### 1.1 调用链路（已核实）
- `admin-web` 是 CloudBase HTTP 网关云函数：既服务前端静态 dist（`/` → serveStatic），又代理 `/api` → `admin-action`（`index.js:579`）。
- **生产**：前端 dist 部署在网关 `public/` 目录，页面与 `/api` **同域**（`cloud1-d9gkefwcp5c777088-1482004365.ap-shanghai.app.tcloudbase.com`），同源请求，**不需要 CORS**。
- **本地 dev / 远程桌面 / 手机浏览器**：前端 vite（`localhost:5173`，`vite.config.js:12`）直连远程网关，**跨域**，依赖 CORS 放行。`admin.js:34` 的 BASE_URL 直接是 PROD_ROOT，未走 vite proxy。
- 鉴权双通道：`X-Admin-Key`（长期静态密钥，bootstrap/兜底）或 `X-Admin-Token`（账号会话，12h）。

### 1.2 三个子问题现状（精确到行）
| # | 位置 | 现状 | 风险 |
|---|---|---|---|
| ① | `cloudfunctions/admin-web/index.js:19`（`CORS_HEADERS` 常量）；被 `makeJson`(L102)、`OPTIONS`(L247)、`serveStatic`(L87/89/93/95/97) 共 7 处展开引用 | 所有响应返回 `Access-Control-Allow-Origin: *` | 任意源可跨域调用 /api；纵深防御缺失（虽凭据走 header 非 cookie，`*` 不会自动带凭据，但窃取 token 后可从任意源调用） |
| ② | `admin-web-frontend/src/api/admin.js:58,68`；`src/views/Login.vue:63-70` | `admin_token`/`admin_web_key`/`admin_role`/`admin_account` 存 localStorage | 同源 XSS 可读取（本轮扫描未发现可用 XSS；属加固项） |
| ③ | `admin.js:61-63`（token 写入 `body.__admin_token`）→ 网关 `index.js:579` 透传 → `admin-action/index.js:398` 读 `event.__admin_token` 解析 RBAC 角色 | token 同时在 header 和 body | token 进入请求体，可能被云函数访问日志/审计 body 记录 |
| ③附 | `admin-web/index.js:302-311`（C-P0-1 修复） | 强制 `body.__admin_token === header X-Admin-Token`，防低权省略 body token 让 admin-action 落默认 R1 提权 | 若改 token 来源，此校验需同步调整 |

### 1.3 测试侧约束
- `cloudfunctions/_shared/admin-web.entry.test.js:53` 断言 `headers['Access-Control-Allow-Origin'] === '*'`。改 CORS 后此断言必失败，需同步更新为白名单反射逻辑断言。
- 该文件在 `_shared/` 下：需确认是否为 sync 规范源（若字节变化需跑 `sync-*.ps1` 复检）。初判为测试文件非规范源，落笔前再核实。

---

## 2. 方案选型（分批次，本批做 A，B 另立项）

### 方案 A（本批推荐）：子问题① + 子问题③ —— 低/中风险，零碰 @VERIFIED

#### A1. CORS `*` → 白名单 Origin 反射
- `admin-web/index.js`：`CORS_HEADERS` 常量 → 函数 `corsHeaders(reqOrigin)`：
  - 若 `reqOrigin` 在白名单 → 返回 `Access-Control-Allow-Origin: <reqOrigin>` + `Vary: Origin`
  - 白名单外 → **不返回** `Access-Control-Allow-Origin`（浏览器拦截跨域 JS 读响应，达到收敛目的；同源请求不受影响）
- 白名单来源（优先级）：`admin_config.cors_allow_origins`（运行时可配数组，默认空）∪ 代码兜底常量 `[生产域名, 'http://localhost:5173']`。自定义域名/其他调试源可后台加配置，无需改代码。
- 覆盖全部 7 处引用：`makeJson`、`OPTIONS`、`serveStatic` 的 5 处。
- 同步更新 `_shared/admin-web.entry.test.js:53` 断言。

#### A2. token 出 body → 网关唯一注入
- `admin.js:61-63`：**删除** `config.data.__admin_token = token`，token 只保留在 header `X-Admin-Token`。
- `admin-web/index.js:579`：`proxyData` 注入 `__admin_token: token`（网关 `L275-286` 已 `loadSession` 校验过的会话 token），覆盖前端可能传来的任何值。
- `admin-web/index.js:302-311`：**移除** C-P0-1 body/header 一致性校验。
  - 安全性论证（等价或更强）：旧校验防"低权省略 body token → admin-action 落默认 R1 提权"。新方案下，无论前端 body 传什么，网关都用自己校验过的真实会话 token 覆盖注入；`admin-action:398` 收到的 `__admin_token` 必为网关可信值，解析出真实角色，**不可能落默认 R1**。网关成为唯一可信注入点，提权面消除。
  - 静态 key 模式（无 token）：`proxyData.__admin_token = ''` → admin-action `adminToken=''` → `operatorRole='R1'`（默认），与当前行为完全一致 ✓。
  - `admin_login`/`admin_logout` 本地直调不走 proxy，不受影响 ✓。
- **admin-action 零改动**：`event.__admin_token` 仍存在，仅来源从前端变为网关，解析逻辑不变，@VERIFIED 不受影响 ✓。

### 方案 B（后续批次，需先探针验证）：子问题② localStorage → HttpOnly Cookie
- 需先探针验证 **CloudBase HTTP 云函数能否 Set-Cookie**（平台可能过滤）。未验证前不立项。
- 改动面大：登录响应 Set-Cookie（HttpOnly; Secure; SameSite）、登出清 cookie、前端 `axios.withCredentials`、网关从 `req.headers.cookie` 读 token 替代 header。
- 本地 dev 跨域 cookie 需 `SameSite=None; Secure` + CORS `Allow-Credentials: true` + 具体 Origin（不能 `*`）——与 A1 白名单耦合。
- 若探针不通过，退化为轻量措施：缩短 token 有效期（12h→4h，降低窃取窗口）+ 密钥模式用完即清（`Login.vue:66` 账号登录后已清 key，可补登出时清）。
- **本批不做**，独立批次先探针。

---

## 3. 改动清单（方案 A）
| 文件 | 改动 | 行数估计 |
|---|---|---|
| `cloudfunctions/admin-web/index.js` | CORS_HEADERS→corsHeaders() 函数；7 处引用更新；proxyData 注入 `__admin_token`；移除 L302-311 校验 | ~30 行 |
| `admin-web-frontend/src/api/admin.js` | 删除 L61-63 body token 写入 | ~3 行 |
| `cloudfunctions/_shared/admin-web.entry.test.js` | 更新 L53 CORS 断言（`*` → 白名单反射）+ 补网关注入 token 断言 | ~15 行 |

≤3 文件，符合单次改动上限。

## 4. 依赖顺序（部署有先后，防 401）
1. **先部署 admin-web 网关**（支持网关注入 token + 新 CORS）——此时前端仍传 body token，网关注入会覆盖，C-P0-1 已移除不校验，旧前端仍兼容。
2. **再构建部署前端 dist**（不再传 body token）——此时网关已能注入，新前端正常。
3. 顺序反了会怎样：若先上前端（不传 body token）、网关还是旧版（仍校验 body===header）→ 旧网关发现 body token 为空 ≠ header → 返回 `token_mismatch` 401。所以**必须网关先、前端后**。

## 5. 验证（落库前门禁 + 部署后回归）
- **门禁**：`npm run verify:offline`（含更新后的 admin-web.entry.test）EXIT=0；Phase0 check-nightmask / check-ssot 绿。
- **部署后回归**（开发者工具 + 生产后台）：
  1. 生产后台（同源）：登录 → dashboard 加载 → 任意读 action（如 config_get）→ 任意写 action（如 config_set 测试项）→ 退出登录，全程无 401/CORS 报错。
  2. 本地 dev（跨域 localhost:5173）：npm run dev → 登录 → 调用任意 action，Network 无 CORS 拦截、无 token_mismatch。
  3. RBAC：用 R3 低权账号登录 → 调敏感 action（如 config_set）预期 `role_forbidden`，确认网关注入 token 后角色解析正确、未提权。
  4. 静态 key 模式：清除 token 仅留 key → 调用 action 预期 R1 全权限（与现状一致）。
  5. Network 抓包：确认请求体**不含** `__admin_token`，仅 header 有 `X-Admin-Token`。

## 6. 风险与处置
| 风险 | 等级 | 处置 |
|---|---|---|
| CORS 白名单遗漏自定义域名 → 后台跨域打不开 | 中 | 白名单可配（admin_config）+ 默认含已知生产域名/localhost；部署后立即用生产后台验证可访问；生产同源不受 CORS 影响（即使白名单漏配，同源仍通） |
| 移除 C-P0-1 校验引入提权 | 低（已论证消除） | 回归项 #3 用 R3 账号实测敏感 action 被拒，作为安全实证 |
| 部署顺序错 → 401 | 中 | §4 明确网关先、前端后；部署后立即冒烟 |
| `_shared` 测试文件改动触发 sync | 低 | 落笔前核实该 test 是否为 sync 规范源；若是则跑对应 sync-*.ps1 复检 |
| 改 admin-web 需重新部署 | — | DevTools CLI `--remote-npm-install` 上传部署；前端需 `npm run build` 后 dist 上传 public/ |

## 7. 待你决策的点
1. **是否批准方案 A（子问题①+③）本批落地？** 方案 B（Cookie）另立项先探针。
2. CORS 白名单：除生产域名 + localhost:5173 外，**是否有自定义域名/固定调试源**需要预置进默认白名单？（无则只放这两个，其余运行时 admin_config 追加）
3. token 有效期是否本批顺手缩短（12h→4h）？（属方案 B 退化措施，建议放 B 批次，本批不动）
