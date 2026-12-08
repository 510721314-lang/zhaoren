// DevTools 自启动 + 自动化端口 + 编译就绪轮询
// 供 smoke-pages.js / smoke-flows.js 等 e2e 测试复用
const { spawn, execSync } = require('child_process');
const path = require('path');
const { devtools } = require('../../scripts/load-env.cjs');

const PORT = devtools.autoPort || 9420;

// IDE server 端口随 DevTools 版本变化（旧版 33306，本机新版 28023）。
// 优先读 .env 的 WX_SERVICE_PORT；未配置时按候选列表探测，命中即用。
const IDE_PORT_CANDIDATES = Array.from(new Set([
  ...(devtools.servicePort ? [devtools.servicePort] : []),
  28023, 33306,   // 2026-12-08: .env 配置可能与实际 IDE 端口不一致，保留实测候选，避免误判未启动
]));

function isListening(port) {
  try {
    execSync(`netstat -ano | findstr ":${port}.*LISTENING"`, { encoding: 'utf8' });
    return true;
  } catch (_) { return false; }
}

function detectIdePort() {
  for (const p of IDE_PORT_CANDIDATES) { if (isListening(p)) return p; }
  return null;
}

async function waitForPort(port, label, maxSec) {
  for (let i = 0; i < maxSec; i++) {
    if (isListening(port)) { console.log(`  [${i}s] ${label} :${port} 已监听`); return true; }
    process.stdout.write('.');
    await new Promise(r => setTimeout(r, 1000));
  }
  return false;
}

// 启动 DevTools GUI（如未运行）+ 开启自动化端口
async function startDevTools() {
  const ideExe = path.join(path.dirname(devtools.cliPath), '微信开发者工具.exe');
  let idePort = detectIdePort();
  if (!idePort) {
    console.log('启动 DevTools GUI ...');
    spawn(ideExe, [], { detached: true, stdio: 'ignore' }).unref();
    for (let i = 0; i < 30 && !idePort; i++) {
      idePort = detectIdePort();
      if (!idePort) { process.stdout.write('.'); await new Promise(r => setTimeout(r, 1000)); }
    }
    if (!idePort) throw new Error(`DevTools IDE server 未在 30s 内启动（候选端口: ${IDE_PORT_CANDIDATES.join('/')}）`);
    console.log(`  IDE server :${idePort} 已监听`);
  } else {
    console.log(`DevTools 已在运行 (${idePort})`);
  }
  console.log('开启自动化端口 ...');
  // 2026-12-08 冷启动实测：直接 `cli auto` 可能 40s 不开 9420；先 `cli open` 打开项目再 auto 可稳定起端口
  const runCli = (args, label) => new Promise((resolve, reject) => {
    const cli = `"${devtools.cliPath}"`;
    const p = spawn(cli, args, { shell: true, stdio: ['pipe', 'pipe', 'pipe'] });
    let out = '';
    p.stdout.on('data', d => { out += d.toString(); });
    p.stderr.on('data', d => { out += d.toString(); });
    p.on('error', reject);
    p.on('exit', code => {
      if (code !== 0) reject(new Error(`${label} 退出码 ${code}: ${out.slice(-300)}`));
      else resolve(out);
    });
  });
  console.log('打开项目 ...');
  try {
    await runCli(['open', '--project', devtools.projectPath], 'cli open');
  } catch (e) {
    console.log(`  cli open 失败（${e.message.slice(0, 80)}），继续尝试 auto`);
  }
  await new Promise(r => setTimeout(r, 1500));
  const runCliAuto = () => runCli(
    ['auto', '--project', devtools.projectPath, '--auto-port', String(PORT)], 'cli auto'
  );
  try {
    await runCliAuto();
  } catch (firstErr) {
    console.log(`  cli auto 首次失败（${firstErr.message.slice(0, 80)}），2s 后重试 ...`);
    await new Promise(r => setTimeout(r, 2000));
    try {
      await runCliAuto();
    } catch (_secondErr) {
      console.log('  cli auto 重试仍失败，降级：以 auto 端口是否监听为准');
    }
  }
  if (!await waitForPort(PORT, 'auto port', 60)) {
    throw new Error(`自动化端口 ${PORT} 未在 60s 内开启`);
  }
}

// 连接后轮询 currentPage 直到成功（等编译完成）
async function waitForReady(mp, maxSec) {
  for (let i = 0; i < maxSec; i++) {
    try {
      const p = await mp.currentPage();
      if (p) { console.log(`  [${i}s] 编译完成，首页=${p.path}`); return true; }
    } catch (_) {}
    process.stdout.write('.');
    await new Promise(r => setTimeout(r, 1000));
  }
  return false;
}

module.exports = { PORT, startDevTools, waitForReady };
