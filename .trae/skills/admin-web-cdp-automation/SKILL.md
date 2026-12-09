---
name: admin-web-cdp-automation
description: admin-web 后台 UI 自动化兜底——当 Computer Use 截图/UIA 失效（WGC content size changed、可访问性树截断、Edge 翻译扩展干扰）时，用独立 Edge 配置 + CDP 远程调试驱动页面完成写操作并取证. Use when 需要点击后台按钮/填弹窗/验证列表变化但桌面截图通道不可用，或要复跑纠纷裁决、配置修改等后台链路. Do not use for 小程序端 UI（走 miniprogram-automation-test / zhaoren-realdevice-adb-test）、纯接口级云函数验证（走 cloud-entry-contract-test）或无需 UI 的数据回读（走 tcb-readback-verify）.
---

# admin-web CDP 自动化（截图通道失效时的兜底）

> 2026-12-08 实战沉淀：Edge 翻译扩展 + WGC 捕获异常导致 Computer Use 读不到「裁决退款」弹窗；改用独立 Edge 配置 + CDP 完成 R2/R4 争议裁决退款（单条 REF 流水），拿到成功提示截图与云端回读。

## 0. 触发与边界

- 触发：后台写操作需要 UI 取证，但截图报 `capture_worker: WGC content size changed during capture`、UIA 树 1500ms 截断、或翻译扩展改写页面。
- 边界：只操作**指定单条**数据；删除/批量/审批类高危按钮先向用户确认。
- 安全：注入 `admin_web_key` 时**禁止打印明文**；脚本结束不落盘 key。测试用独立 profile，不碰用户日常 Edge 配置。

## 1. 为什么不用复制用户 profile

- Edge 158+ 默认 profile **拒绝** `--remote-debugging-port`；复制整个 `User Data` 可达 1.6GB 且可能因会话锁退出。
- 正解：全新空目录 profile + CDP 注入登录态（`admin_web_key` 存在 `admin_config.global`）。

## 2. 前提

```powershell
# ws 模块与 Edge 路径先探针
Test-Path c:\zhaoren\node_modules\ws
Test-Path "C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe"
```

## 3. 标准脚本骨架（必须单命令跑完全流程）

> 关键坑：Shell 启动的子进程随命令结束被回收 → **启动 Edge、等待端口、操作页面必须放在同一个 node 脚本**，拆成两次命令第二次必 `ECONNREFUSED`。

```js
const { spawn } = require('child_process');
const WebSocket = require('c:/zhaoren/node_modules/ws');
const { execTcbCommands } = require('c:/zhaoren/scripts/tcb-exec.js');
const SITE = 'https://cloud1-d9gkefwcp5c777088-1482004365.tcloudbaseapp.com/';

// 1) 读后台密钥（不打印）
function readKey() {
  const r = execTcbCommands([{ TableName: 'admin_config', CommandType: 'COMMAND',
    Command: JSON.stringify({ find: 'admin_config', filter: { _id: 'global' },
      projection: { admin_web_key: 1 }, limit: 1 }) }]);
  const out = r.stdout || ''; const s = out.indexOf('[');
  return (JSON.parse(out.slice(s, out.lastIndexOf(']') + 1))[0] || {}).admin_web_key || '';
}

// 2) 空 profile 启动 + 等 9222
spawn('C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', [
  `--user-data-dir=${'C:/Users/DC/AppData/Local/Temp/edge-cdp-fresh'}`,  // 先 rmSync 清空
  '--remote-debugging-port=9222', '--no-first-run', '--no-default-browser-check', SITE
], { detached: true, stdio: 'ignore' }).unref();
// 轮询 http://127.0.0.1:9222/json/version 40×500ms

// 3) 连页面 target（/json/list 里 type==='page' 且 url 含目标域）
// 4) 过 CloudBase 访问提示：等 3.8s 后点 #submitBtn（3s 倒计时，早点点不动）
// 5) 注入登录态并进目标页
await evalJS(`localStorage.setItem('admin_web_key', ${JSON.stringify(key)}); 'ok'`);
await send('Page.navigate', { url: SITE + '#/dispute' });
// 6) DOM 操作（Element Plus，见 §4）
// 7) Page.captureScreenshot 存证 → ws.close()
```

## 4. Element Plus DOM 操作范式

| 目标 | 表达式要点 |
|---|---|
| 定位表格行 | `document.querySelectorAll('.el-table__row')` + `innerText.includes('<订单号>')` |
| 点行内按钮 | 行内 `querySelectorAll('button')`，`innerText.includes('退款')` |
| 可见弹窗 | `.el-dialog` 里取 `offsetParent !== null` 的那个 |
| 填 textarea（Vue v-model） | 必须用原型 setter + `input` 事件：`Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value').set.call(ta, v); ta.dispatchEvent(new Event('input',{bubbles:true}))` |
| 点确认 | `.el-dialog__footer button` 中 `innerText.trim()==='确认'` |
| 成功判定 | `.el-message` 文案（如「已退款 ¥200.00 并通知双方」）+ 行消失 |
| 截图 | `Page.captureScreenshot {format:'png'}`，base64 写文件 |

- 备份：若列表 `rows=0` 且 `hasR4=false`，先点顶部「刷新」再等 3.5s 重查。
- 弹窗金额默认即为全额时不改；改金额需同样用 input setter + `input` 事件。

## 5. 截图/UIA 故障判别

- 先关 Edge 翻译（`edge://settings/languages` 关「让我选择翻译…」）——**但关闭翻译不一定修复 WGC**，2026-12-08 实证关后仍报同错。
- 结论：`WGC content size changed` 属窗口捕获通道问题（缩放/渲染），与页面语言无关；**不要反复重试 Computer Use**，直接切 CDP。

## 5.5 目标站点选择与本地兜底（2026-12-09 实证）

- **优先测本地，不硬啃线上测试域**：`*.tcloudbaseapp.com` 会插「页面访问提示」（按钮文案**「确定访问」**，不是旧文档的 `#submitBtn`，且倒计时未结束时点不动）。CDP 下点掉后仍可能复现提示页，浪费多轮。
- 正解：本地 Node 静态服务托管 `admin-web-frontend/dist`（已构建产物），CDP 打开 `http://127.0.0.1:5173/`——无访问提示、无 CORS、接口仍直打线上网关，断网/错误态验证完全等价：

```js
// 极简静态服务（无依赖）；SPA hash 路由只需 index.html
http.createServer((req, res) => {
  let p = decodeURIComponent(req.url.split('?')[0]);
  if (p === '/' || !path.extname(p)) p = '/index.html';
  fs.readFile(path.join(ROOT, p), (e, buf) => { /* 200 + MIME */ });
}).listen(5173, '127.0.0.1');
```

- **vite dev 在本机 OOM**（2026-12-09 实测 vite 8：`JavaScript heap out of memory`，exit 134）→ 不修环境，直接用 `dist` + 静态服务；若 `dist` 过期先 `npm run build`。
- 断网态模拟：CDP `Network.emulateNetworkConditions { offline: true }`，点「刷新」/「搜索」后 1.5s 内截图抓 `.el-message`。
- 本地首次打开会跳 `#/login`，注入 `admin_web_key` 后 `Page.navigate` 到目标 hash 即进页。

## 6. 收尾

- 云端回读：订单状态/流水号/备注/处置人（`order_main` + `pay_transaction`）。
- 关闭测试实例 Edge；为用户重新启动正常 Edge（`Start-Process msedge.exe -ArgumentList '--restore-last-session'`）。
- 台账落 `docs/session-log/` + `FUNCTION-REGISTRY` 对应条；测后按 `_id` 点名软删夹具。
