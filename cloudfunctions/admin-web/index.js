// @VERIFIED 2026-10-13 已真机验证：admin-web 登录(X-Admin-Token 12h)+SPA 静态服务+proxy admin-action+分组级保存（依据：project_memory L93, L273-276）
// admin-web HTTP 云函数 · Web 管理后台后端代理层
// 鉴权: admin_config.admin_web_key (后续商用升级 token+HMAC)
// 职责: 静态文件服务 (Vue SPA) + 鉴权 → proxy admin-action → 返回 JSON
// ⚠️ CloudBase HTTP 网关 3s 硬限, 必须在 2.5s 内返回否则网关 504
const cloud = require('wx-server-sdk');
cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });
const db = cloud.database();
const _ = db.command;
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
// (P2-6 重做, 2026-10-19) admin_login / admin_logout 本地直调 —— 引 _shared/admin-login.js 的本地副本(由 sync-admin-login.ps1 维护)
const { admin_login: adminLoginShared, admin_logout: adminLogoutShared } = require('./admin-login');
// (复核整改 2026-10-19) 审计镜像需要: 与 admin-action 同构, P2 级事件镜像写 audit_log
const { writeAudit } = require('./audit');

// C-P3-4(2026-12-04): CORS Allow-Origin 从 '*' 收敛为白名单反射。
// 生产前端与网关同域, 同源请求不受 CORS 影响; 白名单仅服务本地 dev / 远程调试等跨域源。
// 自定义域名若绑定到本网关则同源, 无需在此登记; 仅非网关源的跨域调用方需加入。
const { AsyncLocalStorage } = require('async_hooks');
const _corsAls = new AsyncLocalStorage();
const CORS_ALLOW_METHODS = 'GET,POST,OPTIONS';
const CORS_ALLOW_HEADERS = 'Content-Type,X-Admin-Key,X-Admin-Token';
const CORS_ALLOWED_ORIGINS = [
  'https://cloud1-d9gkefwcp5c777088-1482004365.ap-shanghai.app.tcloudbase.com',
  'http://localhost:5173',
];
// origin 由 main 入口经 AsyncLocalStorage 注入, 跨 await 不丢失、并发请求不串扰
// @VERIFIED 2026-12-04 已云端验证：C-P3-4 CORS Allow-Origin 白名单反射(白名单内反射 origin + Vary:Origin, 白名单外/无 Origin 不返回), 消除 '*' 任意源跨域读面（依据：FUNCTION-REGISTRY #239）
function corsHeaders() {
  const origin = String(_corsAls.getStore() || '').trim();
  const h = { 'Access-Control-Allow-Methods': CORS_ALLOW_METHODS, 'Access-Control-Allow-Headers': CORS_ALLOW_HEADERS };
  if (origin && CORS_ALLOWED_ORIGINS.indexOf(origin) >= 0) {
    h['Access-Control-Allow-Origin'] = origin;
    h['Vary'] = 'Origin';
  }
  return h;
}

// [2026-11-24 W3 评审修复] 网关护栏 3000→15000: 函数超时实际 20s(实测 tcb fn detail), 原 2.5s 代理窗口在
// admin-action 冷启动/慢查询下对浏览器误报 504——而请求已在后端跑完并落库(实证: config_history 4 条成功
// 留痕但前端全部报 504, 用户误判「无法保存」循环重试)。放宽至 15s 仍留 5s 余量防挂死。
const GATEWAY_HARD_TIMEOUT_MS = 15000;
const SAFE_MARGIN_MS = 500;
const PROXY_TIMEOUT_MS = GATEWAY_HARD_TIMEOUT_MS - SAFE_MARGIN_MS; // 14500ms

// ── 静态文件服务 ──
const PUBLIC_DIR = path.join(__dirname, 'public'); // 常规布局: /var/user/public/
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js':   'application/javascript; charset=utf-8',
  '.css':  'text/css; charset=utf-8',
  '.svg':  'image/svg+xml',
  '.json': 'application/json; charset=utf-8',
  '.ico':  'image/x-icon',
  '.map':  'application/json; charset=utf-8',
};
// 可安全按 utf-8 读取的文本扩展名；其余为二进制，网关不支持 base64 下发(isBase64Encoded:true 会 400)，显式拒绝避免静默损坏
const TEXT_EXTS = new Set(['.html', '.js', '.css', '.svg', '.json', '.map', '.txt']);

// 静态文件索引: 请求路径('/index.html'、'/assets/xx.js') → 运行时绝对路径
// 兼容两种部署布局:
//   1) 正常目录布局  public/index.html → /var/user/public/index.html
//   2) DevTools Windows 打包把嵌套条目拍平为反斜杠文件名(public\index.html / public\assets\xx.js),
//      运行时文件直接躺在函数根下, 文件名里带字面量反斜杠 —— 按 'public/' 前缀去映射回请求路径
const STATIC_MAP = {};
function buildStaticMap() {
  const put = (key, abs) => { if (!STATIC_MAP[key]) STATIC_MAP[key] = abs; };
  const walkDir = (base, relPrefix) => {
    let ents;
    try { ents = fs.readdirSync(base, { withFileTypes: true }); } catch (e) { return; }
    for (const it of ents) {
      const abs = path.join(base, it.name);
      if (it.isDirectory()) walkDir(abs, relPrefix + '/' + it.name);
      else put(relPrefix + '/' + it.name, abs);
    }
  };
  if (fs.existsSync(PUBLIC_DIR)) walkDir(PUBLIC_DIR, '');
  let ents;
  try { ents = fs.readdirSync(__dirname, { withFileTypes: true }); } catch (e) { return; }
  for (const it of ents) {
    if (it.isFile() && it.name.indexOf('\\') >= 0) {
      const rel = '/' + it.name.replace(/\\/g, '/'); // '/public/index.html' → '/index.html'
      const key = rel.indexOf('/public') === 0 ? rel.slice('/public'.length) : rel;
      put(key, path.join(__dirname, it.name));
    }
  }
}
buildStaticMap();

function serveStatic(urlPath) {
  let clean;
  try { clean = decodeURIComponent(String(urlPath).split('?')[0]); } catch (e) { clean = String(urlPath); }
  let norm = clean === '/' ? '/index.html' : clean;
  if (!norm.startsWith('/')) norm = '/' + norm;
  const hasExt = path.extname(norm).length > 0;
  if (!hasExt && !norm.endsWith('/')) norm += '/index.html';
  if (norm.endsWith('/')) norm += 'index.html';

  let abs = STATIC_MAP[norm];
  // SPA fallback: 非静态资源路径(无扩展名/目录)未命中 → 回退 index.html
  if (!abs && !hasExt) abs = STATIC_MAP['/index.html'];
  if (!abs) return { statusCode: 404, headers: { ...corsHeaders() }, body: 'not found: ' + urlPath };
  try {
    if (!fs.statSync(abs).isFile()) return { statusCode: 404, headers: { ...corsHeaders() }, body: 'not found: ' + urlPath };
    const ext = path.extname(abs).toLowerCase();
    const contentType = MIME[ext] || 'application/octet-stream';
    if (!TEXT_EXTS.has(ext)) {
      return { statusCode: 415, headers: { ...corsHeaders(), 'Content-Type': 'text/plain; charset=utf-8' }, body: 'binary asset not supported via admin-web gateway: ' + ext };
    }
    return { statusCode: 200, headers: { ...corsHeaders(), 'Content-Type': contentType }, body: fs.readFileSync(abs, 'utf-8') };
  } catch (e) {
    return { statusCode: 404, headers: { ...corsHeaders() }, body: 'not found: ' + urlPath };
  }
}

function makeJson(data, statusCode = 200) {
  return { statusCode, headers: { ...corsHeaders(), 'Content-Type': 'application/json; charset=utf-8' }, body: JSON.stringify(data) };
}

// 2026-11-15 F6(评审修复): 502 兜底统一 —— 错误细节进云函数日志(console.error), 响应只回通用文案不泄内部实现
function failJson(code, e) {
  console.error(`[admin-web] ${code}`, (e && (e.stack || e.message)) || e);
  return makeJson({ ok: false, code, msg: '服务暂不可用，请稍后重试' }, 502);
}

// ── proxy 工具 ──
function withTimeout(promise, ms) {
  return Promise.race([
    promise,
    new Promise((_, reject) => setTimeout(() => reject(new Error('proxy_timeout_' + ms)), ms))
  ]);
}

// 2026-11-19 用量治理: admin_config 进程内 5min 缓存(与 admin-action _readProxyKey 同模式), 降 DbRead
let _cachedCfg = null;
let _cfgCacheUntil = 0;
const CFG_TTL_MS = 5 * 60 * 1000;       // 命中缓存 5 分钟
const CFG_FAIL_TTL_MS = 10 * 1000;      // 读失败只短缓存, 便于恢复
async function loadConfig() {
  const now = Date.now();
  if (_cachedCfg !== null && now < _cfgCacheUntil) return _cachedCfg;
  try {
    const cfg = (await db.collection('admin_config').doc('global').get()).data;
    _cachedCfg = cfg || {};
    _cfgCacheUntil = now + CFG_TTL_MS;
    return _cachedCfg;
  } catch (e) {
    _cachedCfg = {};
    _cfgCacheUntil = now + CFG_FAIL_TTL_MS;
    return {};
  }
}

function checkAuth(cfg, key) {
  if (!key) return { ok: false, msg: 'missing_key' };
  if (!cfg.admin_web_key) return { ok: true, bootstrap: true };
  if (cfg.admin_web_key !== key) return { ok: false, msg: 'bad_key' };
  return { ok: true };
}

// 批4.2: 会话令牌校验(复用 admin_action 签发的 admin_web_sessions, 12h)。
// 令牌有效 → 放行(账号密码登录链路, 无需每次携带长期静态 key); 无效 → 调用方回退 key 校验。
async function loadSession(token) {
  if (!token) return null;
  try {
    const r = await db.collection('admin_web_sessions').doc(token).get();
    return r && r.data ? r.data : null;
  } catch (e) { return null; }
}
function sessionValid(sess) {
  return !!(sess && sess.is_deleted !== true && (sess.expires_at || 0) > Date.now());
}

// (P2-6 重做) admin-login 本地直调 helpers · 与 admin-action 侧同构(admin_login 免鉴权直调, 不再 proxy 到 admin-action)
function hashAdminPassword(password, salt) {
  return crypto.createHash('sha256').update(salt + password + salt).digest('hex');
}
async function ensureAdminColls() {
  try { await db.createCollection('admin_accounts'); } catch (e) { /* 已存在则忽略 */ }
  try { await db.createCollection('admin_web_sessions'); } catch (e) { /* 已存在则忽略 */ }
}
function col(name) { return db.collection(name); }
async function logEvent(level, type, openid, payload) {
  const now = Date.now();
  try {
    await db.collection('platform_event').add({ data: {
      level, type, openid: openid || 'unknown', payload: payload || {},
      created_at: now, updated_at: now, is_deleted: false
    }});
  } catch (e) { /* 告警写失败不影响主流程 */ }
  // (复核整改 2026-10-19) 与 admin-action logEvent 同构: P2 级镜像写 audit_log(审计留痕),
  // 保证 admin-web 本地直调后「登录成功」等 P2 事件仍入审计链(action='admin_'+type)
  if (level === 'P2') {
    try {
      const pl = payload || {};
      const detail = {};
      Object.keys(pl).forEach((k) => {
        const v = pl[k];
        if (v === undefined || v === null) return;
        detail[k] = (typeof v === 'object') ? JSON.stringify(v) : v;
      });
      await writeAudit(db, { d: function () {} }, {
        openid: openid || '', role: 'admin', category: 'business',
        action: 'admin_' + type,
        target_type: 'platform_event', target_id: '',
        detail, result: 'ok', client_ip: '', device: 'admin-web', at: now
      });
    } catch (e) { /* 审计镜像失败不影响主流程 */ }
  }
}

// P0② 网关鉴权失败告警: 鉴权拒绝时写 platform_event(P2, type=gateway_bad_key), 供 order-timer errorScan 巡检项④聚合。
// 调用方 await 本函数(见鉴权块): 保证事件落库后响应, 避免运行时回收导致写入截断; 内部 try/catch 吞异常, 不影响 401 响应。
// 注意: 绝不把提交的 key 本身写入事件(payload 仅 reason/path), 防密钥泄密。
async function recordGatewayBadKey(reason, req) {
  try {
    const now = Date.now();
    await db.collection('platform_event').add({ data: {
      level: 'P2', type: 'gateway_bad_key', openid: 'gateway',
      payload: { reason, path: (req && req.path) || '' },
      created_at: now, updated_at: now, is_deleted: false
    }});
  } catch (e) { /* 告警写失败不影响鉴权响应 */ }
}

// 评审修复(2026-11-19 P3): 网关留痕写库内存限频 —— 防公网脚本高频打 401/登录失败刷 platform_event 放大用量。
// 内存窗口为尽力而为(多实例/冷启动各自计数, key 打满全量重置防内存放大), 不追求精确限流。
// N1(2026-11-19 同步专家审核): admin_login 免 key 端点失败逐次写 P1 admin_login_fail 同样可刷, 与 bad-key 共用工厂。
function makeRateLimiter(maxPerWindow, windowMs) {
  const hits = new Map(); // key -> [timestamps]
  return function limited(key) {
    const now = Date.now();
    const arr = (hits.get(key) || []).filter((t) => now - t < windowMs);
    if (arr.length >= maxPerWindow) { hits.set(key, arr); return true; }
    arr.push(now);
    hits.set(key, arr);
    if (hits.size > 1000) hits.clear();
    return false;
  };
}
const badKeyLimited = makeRateLimiter(5, 10 * 60 * 1000);     // bad-key 留痕: 5 条/10min·IP
const loginFailLimited = makeRateLimiter(5, 10 * 60 * 1000); // admin_login_fail 留痕: 5 条/10min·IP(N1)
// C7-b(2026-12-07): 登录 IP 级失败限流(内部安全债)——账号级锁之外再加一层来源 IP 闸,
// 防同一 IP 轮换账号撞库。仅计失败(login_bad/login_locked), 登录成功清零; 10 次/10min·IP。
// 内存计数为尽力而为(多实例/冷启动各自计数), 与上方留痕限频同口径。
const LOGIN_IP_MAX_FAIL = 10;
const LOGIN_IP_WINDOW_MS = 10 * 60 * 1000;
const loginIpFails = new Map(); // ip -> [失败时间戳]
function loginIpBlocked(ip) {
  const now = Date.now();
  const arr = (loginIpFails.get(ip) || []).filter((t) => now - t < LOGIN_IP_WINDOW_MS);
  if (arr.length) loginIpFails.set(ip, arr); else loginIpFails.delete(ip);
  return arr.length >= LOGIN_IP_MAX_FAIL;
}
function loginIpFail(ip) {
  const now = Date.now();
  const arr = (loginIpFails.get(ip) || []).filter((t) => now - t < LOGIN_IP_WINDOW_MS);
  arr.push(now);
  loginIpFails.set(ip, arr);
  if (loginIpFails.size > 1000) loginIpFails.clear();
}
function loginIpPass(ip) { loginIpFails.delete(ip); }
function clientIpOf(req) {
  const h = (req && req.headers) || {};
  // C-P3-5: CloudBase 网关统一从 X-Real-IP 读取客户端源 IP, 云开发接入下由网关链路写入,
  // 客户端无法控制该取值(官方文档: 自定义域名 → 关于客户端源 IP)。
  // 优先级: X-Real-IP(可信) > X-Original-Forwarded-For(网关保留的原始链) > X-Forwarded-For(兜底, 可伪造)
  const real = String(h['x-real-ip'] || '').trim();
  if (real) return real;
  const orig = String(h['x-original-forwarded-for'] || '').split(',')[0].trim();
  if (orig) return orig;
  return String(h['x-forwarded-for'] || '').split(',')[0].trim() || 'unknown';
}

// ── 主入口 ──
exports.main = async (event, context) => {
  const req = event && event.requestContext ? event : { headers: {}, query: {} };
  // C-P3-4: 把请求 Origin 存入 AsyncLocalStorage, 供 corsHeaders() 反射白名单; 跨 await 不串扰
  const _origin = String((req.headers && req.headers.origin) || '').trim();
  return _corsAls.run(_origin, async () => {
  const pathname = req.path || '/';
  const method = (req.httpMethod || 'GET').toUpperCase();

  // CORS preflight
  if (method === 'OPTIONS') return { statusCode: 204, headers: corsHeaders() };

  // 健康检查(无需鉴权)
  if (pathname === '/health') return makeJson({ ok: true, ts: Date.now(), timeout_ms: PROXY_TIMEOUT_MS });

  // 🟢 静态文件: 所有 GET / 非 /api 路径 → serveStatic
  if (method === 'GET' && !pathname.startsWith('/api')) {
    return serveStatic(pathname);
  }

  // ── 以下为 /api POST 代理逻辑 ──
  if (pathname !== '/api' || method !== 'POST') {
    return makeJson({ ok: false, code: 'not_found' }, 404);
  }

  const cfg = await loadConfig();
  // T-27.5: TCB HTTP 网关可能以 Buffer / base64(isBase64Encoded=true) 形态传 body，
  // 非字符串时需先解码再解析，否则 req.body.action 取不到 → 恒 no_action
  let reqBodyStr = '';
  if (typeof req.body === 'string') {
    reqBodyStr = req.body;
    if (req.isBase64Encoded) {
      try { reqBodyStr = Buffer.from(reqBodyStr, 'base64').toString('utf8'); } catch (e) { reqBodyStr = ''; }
    }
  } else if (Buffer.isBuffer(req.body)) {
    reqBodyStr = req.body.toString('utf8');
  }
  let body = {};
  try { body = reqBodyStr ? JSON.parse(reqBodyStr) : (req.body || {}); } catch(e) {}

  const action = body.action;
  if (!action) return makeJson({ ok: false, code: 'no_action' }, 400);

  // 鉴权(批4.2): 优先级 会话令牌 X-Admin-Token > 登录端点放行 > 静态 key X-Admin-Key。
  // 令牌有效 → 账号密码登录链路放行(无需每次携带长期 key); admin_login 本身免 key(由 admin_action 校验账号密码);
  // 其余回退静态 key(密钥模式 + 首次建钥 bootstrap)。三者皆不满足 → 401。
  let sessionRole = null; // C-P0-2: null=静态 key 模式(视为 R1); 非空=会话账号角色, 供本地高危分支 R1 守卫
  let _proxyToken = ''; // C-P3-4: 已校验会话令牌, 由网关唯一注入下游 __admin_token (前端不再传 body token)
  {
    const token = (req.headers['x-admin-token'] || '').trim();
    const key = (req.headers['x-admin-key'] || '').trim(); // 评审F5: 移除 qs.key 回退(密钥禁走 URL, 防落网关日志/浏览器历史); 前端已确认仅用 header
    let authOk = false;
    if (token) {
      const sess = await loadSession(token);
      authOk = sessionValid(sess);
      if (authOk) _proxyToken = token; // C-P3-4: 会话有效即记录, 供 proxyData 注入下游
      // C-P0-2 修复(2026-12-03): 会话有效时解析账号角色, 供本地高危分支 R1 守卫; 查不到给 R3(守卫将拒)
      if (authOk && sess) {
        const accR = await db.collection('admin_accounts').where({ account: sess.account || '', is_deleted: _.neq(true) }).limit(1).get().catch(() => ({ data: [] }));
        sessionRole = (accR.data && accR.data[0] && accR.data[0].role) || 'R3';
      }
    }
    if (!authOk && action === 'admin_login') authOk = true; // 登录端点: admin_action 校验账号密码
    if (!authOk) {
      const auth = checkAuth(cfg, key);
      if (!auth.ok) {
        // 评审修复: 限频窗口内跳过留痕写入(仍返回 401), 防刷库放大用量
        if (!badKeyLimited(clientIpOf(req))) await recordGatewayBadKey(auth.msg, req);
        return makeJson({ ok: false, code: auth.msg }, 401);
      }
      // 2026-11-10 修复(安全): key 未初始化时 bootstrap 分支原放行任意非空 key 的全部动作;
      // 现收紧为仅允许一次性 generate_admin_web_key, 其余动作一律拒绝(保留首次部署自举能力)
      if (auth.bootstrap && action !== 'generate_admin_web_key') {
        await recordGatewayBadKey('key_not_initialized', req);
        return makeJson({ ok: false, code: 'key_not_initialized' }, 401);
      }
    }
    // C-P3-4(2026-12-04): 移除 C-P0-1 的 body/header token 一致性校验。
    // 原校验依赖前端在 body 注入 __admin_token, 现改为网关唯一注入 proxyData.__admin_token (见下),
    // body 即便被伪造也会被覆盖, 提权面消除; admin_login / 静态 key 模式注入空串, admin-action 落默认口径。
  }

  // 管理员身份(admin_openids[0]): 供本地直调登录的审计口径使用(与原 proxy 路径经 admin-action 解析的身份一致)
  const adminOpenid = (cfg.admin_openids && cfg.admin_openids[0]) || null;
  // C-P0-2 修复(2026-12-03): 网关本地高危分支仅 R1 可执行; sessionRole=null(静态 key 模式)视为 R1 放行
  const guardR1 = async (act) => {
    if (sessionRole && sessionRole !== 'R1') {
      await logEvent('P1', 'role_forbidden', adminOpenid, { action: act, role: sessionRole });
      return makeJson({ ok: false, code: 'role_forbidden', msg: '无权限执行此操作(需 超管 角色)' }, 403);
    }
    return null;
  };

  // (P2-6 重做, 2026-10-19) admin_login / admin_logout 本地直调 · 绕过 proxy admin-action,
  // 避免 admin-web 与 admin-action 双云函数冷启动叠加超网关 3s 硬限(原 504 根因)
  if (action === 'admin_login') {
    // N1(2026-11-19 同步专家审核): admin_login_fail 留痕限频门 —— 仅拦截 P1 admin_login_fail 事件写库,
    // 登录成功/其他事件留痕不受影响; 登录结果(响应码)不因限频变化, 爆破防护仍由 admin-login.js 锁定链承担
    const rip = clientIpOf(req);
    // C7-b: 窗口内失败达阈值直接拒绝, 不再进入账号查询/验密, 降低撞库成本
    if (loginIpBlocked(rip)) return makeJson({ ok: false, code: 'login_ip_locked', msg: '登录尝试过于频繁，请10分钟后再试' }, 429);
    const gatedLogEvent = (level, type, openid, payload) => {
      if (type === 'admin_login_fail' && loginFailLimited(rip)) return Promise.resolve();
      return logEvent(level, type, openid, payload);
    };
    try {
      const r = await adminLoginShared({
        event: body, openid: adminOpenid,
        ensureAdminColls, col, _, hashAdminPassword, crypto, logEvent: gatedLogEvent,
        log: { w: console.warn, d: console.log }   // P3-1 批1 审核修正: 原空函数吞掉 admin-login 6 处留痕(2026-11-17)
      });
      // C7-b: 仅失败计数; 成功即清零该 IP 的失败窗口
      if (r && r.ok) loginIpPass(rip);
      else if (r && (r.code === 'login_bad' || r.code === 'login_locked')) loginIpFail(rip);
      return makeJson(r);
    } catch (e) { return failJson('login_error', e); }
  }
  if (action === 'admin_logout') {
    try {
      // P3-1(2026-11-03): 传入最小日志口, 使 admin_logout 会话置删失败可留痕(原实现无 log)
      const r = await adminLogoutShared({ event: body, col, log: { d: function (m) { console.log(m); } } });
      return makeJson(r);
    } catch (e) { return failJson('logout_error', e); }
  }

  // Bootstrap generate_admin_web_key → init-db 直调 (无鉴权)
  // 身份取 admin_openids[0]，不再硬编码；空则拒绝(不留死兜底)
  if (action === 'generate_admin_web_key') {
    { const g = await guardR1(action); if (g) return g; }
    const oid = adminOpenid || '';
    if (!oid) return makeJson({ ok: false, code: 'no_admin_openid', msg: '后台未初始化管理员' }, 400);
    const proxyData = { ...body, mock_openid: oid, __admin_web_proxy: true, _admin_web_proxy_openid: oid, _admin_web_proxy_key: cfg.admin_web_key || '' };
    // C-P2-4(2026-12-03): 首次建钥死锁 —— key 为空时 init-db 代理校验 fail-closed 恒返回 null。
    // 仅在 bootstrap 态(key 为空; L285 已保证仅放行 generate_admin_web_key)注入受控标记,
    // init-db 在 stored 为空时认代理 openid; key 一旦生成此旁路自动失效。
    if (!cfg.admin_web_key) proxyData.__bootstrap_first_key = true;
    try {
      const r = await cloud.callFunction({ name: 'init-db', data: proxyData });
      return makeJson(r.result || { ok: false, code: 'no_result' });
    } catch (e) { return failJson('init_db_error', e); }
  }

  // init_db → init-db 通用代理 (鉴权通过, init-db 内部有 admin_openids 门控)
  // ⚠️ action 字段名冲突: admin-web 用 action 判断路由, init-db 也用 action 找具体动作
  //    所以 init_db proxy 的真实 init-db action 放在 __init_db_action 里
  if (action === 'init_db') {
    { const g = await guardR1(action); if (g) return g; }
    const realAction = body.__init_db_action || 'quick_check';
    const proxyData = { ...body, action: realAction, __admin_web_proxy: true, _admin_web_proxy_openid: adminOpenid, _admin_web_proxy_key: cfg.admin_web_key || '', mock_openid: adminOpenid || '' };
    delete proxyData.__init_db_action;
    try {
      const r = await withTimeout(cloud.callFunction({ name: 'init-db', data: proxyData }), PROXY_TIMEOUT_MS);
      return makeJson(r.result || { ok: false, code: 'no_result' });
    } catch (e) { return failJson('init_db_error', e); }
  }

  // 种子数据代理: 调用 zz-seed-orders (run / cleanup / count / simulate / cleanup_sim / count_sim / service_orders / night_orders)
  // 云函数间调用 OPENID 为空, 用固定 seed openid 标识(幂等+清理用)
  if (action === 'seed_run' || action === 'seed_cleanup' || action === 'seed_count'
      || action === 'seed_simulate' || action === 'seed_cleanup_sim' || action === 'seed_count_sim'
      || action === 'seed_service_orders' || action === 'seed_night_orders' || action === 'seed_cleanup_seed_orders'
      || action === 'seed_backfill_matched' || action === 'seed_scene_demands' || action === 'seed_fix_sdm_city') {
    { const g = await guardR1(action); if (g) return g; }
    const SEED_MAP = {
      seed_run: 'run', seed_cleanup: 'cleanup', seed_count: 'count',
      seed_simulate: 'simulate', seed_cleanup_sim: 'cleanup_sim', seed_count_sim: 'count_sim',
      seed_service_orders: 'service_orders', seed_night_orders: 'night_orders',
      seed_cleanup_seed_orders: 'cleanup_seed_orders', seed_backfill_matched: 'backfill_matched',
      seed_scene_demands: 'scene_demands', seed_fix_sdm_city: 'fix_sdm_city'
    };
    const seedAction = SEED_MAP[action];
    const seedOpenid = body.seed_openid || 'seed_admin';
    // 2026-10-12 评审整改 P0: zz-seed-orders 已改 fail-closed 鉴权, 云函数间调用无 OPENID,
    // 故代理须携共享密钥握手(与本文件其他 proxy 分支口径一致)。缺此键 → zz-seed-orders 返 seed_forbidden。
    const seedData = { action: seedAction, mock_openid: seedOpenid, __admin_web_proxy: true, _admin_web_proxy_key: cfg.admin_web_key || '' };
    if (seedAction === 'run' && body.per) seedData.per = body.per;
    if (seedAction === 'service_orders' || seedAction === 'night_orders' || seedAction === 'cleanup_seed_orders' || seedAction === 'scene_demands') {
      if (body.partner_openid) seedData.partner_openid = body.partner_openid;
      if (body.count) seedData.count = body.count;
      if (seedAction === 'night_orders' && body.with_orders === false) seedData.with_orders = false;
      if (seedAction === 'night_orders' && body.cleanup === true) seedData.cleanup = true;
      if (seedAction === 'scene_demands') {
        if (body.per) seedData.per = body.per;
        if (body.per_sub === true) seedData.per_sub = true;
        if (body.owner_openid) seedData.owner_openid = body.owner_openid;
        if (body.owner_city) seedData.owner_city = body.owner_city;
        if (body.exclude_scenes) seedData.exclude_scenes = body.exclude_scenes;
        if (body.cleanup === true) seedData.cleanup = true;
        // 2026-10-17: 新增透传 —— 圆心/半径(米)/固定履约日/履约时段/总条数上限
        if (body.owner_location) seedData.owner_location = body.owner_location;
        if (body.radius_m) seedData.radius_m = body.radius_m;
        if (body.force_date) seedData.force_date = body.force_date;
        if (Array.isArray(body.hours)) seedData.hours = body.hours;
        if (body.limit) seedData.limit = body.limit;
      }
      if (seedAction === 'fix_sdm_city' && body.city) seedData.city = body.city;
    }
    try {
      const r = await withTimeout(cloud.callFunction({ name: 'zz-seed-orders', data: seedData }), PROXY_TIMEOUT_MS);
      return makeJson(r.result || { ok: false, code: 'no_result' });
    } catch (e) {
      if (e && e.message && e.message.startsWith('proxy_timeout_')) {
        return makeJson({ ok: false, code: 'gateway_timeout', action, hint: '网关响应慢, 请稍后重试', timeout_ms: PROXY_TIMEOUT_MS }, 504);
      }
      return failJson('proxy_error', e);
    }
  }

  // 打赏数据探活: 指令单 tip_total_fen 与 pay_transaction 流水(二分"未打赏 vs 数据不一致"), 受 X-Admin-Key 保护
  if (action === 'order_probe_tip') {
    { const g = await guardR1(action); if (g) return g; }
    try {
      const oid = String(body.order_id || '');
      const oidOk = /^[a-f0-9]{32}$/i.test(oid);
      // 按双方 openid 反查该用户有打赏的订单(用于定位"打赏过但看不到明细")
      const openid = String(body.openid || '');
      if (!oidOk && !openid) return makeJson({ ok: false, code: 'bad_param', msg: '需要 order_id(32位) 或 openid' });
      let rows = [];
      if (oidOk) {
        const o = await db.collection('order_main').doc(oid).get().catch(() => null);
        if (o && o.data) rows = [o.data];
      } else {
        const r = await db.collection('order_main').where(_.or([
          { user_openid: openid }, { partner_openid: openid }
        ]).and({ tip_total_fen: _.gt(0), is_deleted: _.neq(true) })).orderBy('updated_at', 'desc').limit(10).get().catch(() => ({ data: [] }));
        rows = r.data || [];
      }
      // 2026-11-15 F8(评审修复): 逐单串行查流水(N+1)改并行, 缩短 3s 超时窗口内耗时
      const out = await Promise.all(rows.map(async (o) => {
        const txs = await db.collection('pay_transaction').where({ order_id: o._id, type: 'tip', is_deleted: _.neq(true) }).orderBy('created_at', 'asc').limit(100).get().catch(() => ({ data: [] }));
        return {
          _id: o._id, order_no: o.order_no || '', status: o.status || '',
          user_openid: o.user_openid || '', partner_openid: o.partner_openid || '',
          tip_total_fen: o.tip_total_fen || 0, updated_at: o.updated_at || null,
          tip_count: (txs.data || []).length,
          tips: (txs.data || []).map((t) => ({ pay_no: t.pay_no, amount_fen: t.amount_fen, note: t.note || '', created_at: t.created_at }))
        };
      }));
      // C-P1-2: 探活分支补全量审计留痕(R1 谁/何时/查了什么), writeAudit 自吞异常不阻断主流程
      await writeAudit(db, { d: function () {} }, { openid: adminOpenid || '', role: 'admin', category: 'business', action: 'order_probe_tip', target_type: 'order_main', target_id: oid, detail: { openid, order_count: out.length }, result: 'ok', client_ip: '', device: 'admin-web', at: Date.now() });
      return makeJson({ ok: true, data: { orders: out } });
    } catch (e) {
      return failJson('probe_error', e);
    }
  }

  // 网关模拟身份直调 payment-mock tip_list(云函数间 OPENID 为空 → mock_openid 生效), 二分权限/数据问题
  if (action === 'fn_probe_tip_list') {
    { const g = await guardR1(action); if (g) return g; }
    const oid = String(body.order_id || '');
    if (!/^[a-f0-9]{32}$/i.test(oid) || !body.mock_openid) {
      return makeJson({ ok: false, code: 'bad_param', msg: '需要 order_id(32位) 与 mock_openid' });
    }
    try {
      const r = await withTimeout(cloud.callFunction({
        name: 'payment-mock',
        data: { action: 'tip_list', order_id: oid, mock_openid: String(body.mock_openid) }
      }), PROXY_TIMEOUT_MS);
      // C-P1-2: mock_openid 保留(prod 已被 payment-mock @VERIFIED 门控失效), 但记入审计全量追溯
      await writeAudit(db, { d: function () {} }, { openid: adminOpenid || '', role: 'admin', category: 'business', action: 'fn_probe_tip_list', target_type: 'pay_transaction', target_id: oid, detail: { order_id: oid, mock_openid: String(body.mock_openid) }, result: 'ok', client_ip: '', device: 'admin-web', at: Date.now() });
      return makeJson(r.result || { ok: false, code: 'no_result' });
    } catch (e) {
      return failJson('fn_probe_error', e);
    }
  }

  // 运维回填: 历史打赏流水补 partner_openid/scene(幂等)。直查 DB 绕开 payment-mock 身份门控(prod 下 mock_openid 失效)
  if (action === 'fn_migrate_tip_partner') {
    { const g = await guardR1(action); if (g) return g; }
    try {
      const cursor = await db.collection('pay_transaction').where({
        type: 'tip', status: 'success', partner_openid: _.exists(false)
      }).limit(100).get();
      let fixed = 0;
      for (const t of (cursor.data || [])) {
        let order = null;
        try { order = (await db.collection('order_main').doc(t.order_id).get()).data; } catch (e) { order = null; }
        if (!order) continue;
        await db.collection('pay_transaction').doc(t._id).update({
          data: { partner_openid: order.partner_openid || '', scene: order.scene || '' }
        }).catch(() => {});
        fixed++;
      }
      // 甲方案A2(2026-11-14 双专家2/2立项): fn_migrate 写操作补审计留痕(T-9.14 缺陷③唯一剩余面)
      // —— writeAudit 内部自吞异常不阻断主流程; 返回体结构不变, 向后兼容
      await writeAudit(db, { d: function () {} }, {
        openid: adminOpenid || '', role: 'admin', category: 'business',
        action: 'fn_migrate_tip_partner', target_type: 'pay_transaction', target_id: '',
        detail: { fixed: fixed, scanned: (cursor.data || []).length },
        result: 'ok', client_ip: '', device: 'admin-web', at: Date.now()
      });
      return makeJson({ ok: true, data: { fixed } });
    } catch (e) {
      // 甲方案A2(2026-11-14): 失败路径同样留痕(result:'fail'), 与成功路径同链归因
      await writeAudit(db, { d: function () {} }, {
        openid: adminOpenid || '', role: 'admin', category: 'business',
        action: 'fn_migrate_tip_partner', target_type: 'pay_transaction', target_id: '',
        detail: { err: String((e && e.message) || e) },
        result: 'fail', client_ip: '', device: 'admin-web', at: Date.now()
      });
      return failJson('fn_migrate_error', e);
    }
  }

  // 排查探活: 网关视角(云函数间调用 OPENID 为空 → home-action 走游客视角, 不做耍伴级过滤)拉广场列表,
  // 用于二分「服务端数据 vs 前端展示」问题; 受 X-Admin-Key 保护
  if (action === 'home_probe_square') {
    { const g = await guardR1(action); if (g) return g; }
    try {
      const r = await withTimeout(cloud.callFunction({ name: 'home-action', data: { action: 'square', limit: Math.min(Number(body.limit) || 20, 50) } }), PROXY_TIMEOUT_MS);
      // C-P1-2: 探活分支补全量审计留痕
      await writeAudit(db, { d: function () {} }, { openid: adminOpenid || '', role: 'admin', category: 'business', action: 'home_probe_square', target_type: 'home_action', target_id: '', detail: { limit: Math.min(Number(body.limit) || 20, 50) }, result: 'ok', client_ip: '', device: 'admin-web', at: Date.now() });
      return makeJson(r.result || { ok: false, code: 'no_result' });
    } catch (e) {
      return failJson('home_probe_error', e);
    }
  }
  // 排查探活: 直查 system_notice / audit_log 集合(改期通知回归排查)
  if (action === 'home_probe_system_notice') {
    { const g = await guardR1(action); if (g) return g; }
    try {
      const t = String(body.type || 'modify_confirm');
      const hours = Math.min(Number(body.hours) || 48, 24 * 30);
      const since = Date.now() - hours * 3600000;
      const r = await db.collection('system_notice').where({
        type: t, created_at: _.gte(since)
      }).orderBy('created_at', 'desc').limit(10).get();
      // C-P1-2: 探活分支补全量审计留痕
      await writeAudit(db, { d: function () {} }, { openid: adminOpenid || '', role: 'admin', category: 'business', action: 'home_probe_system_notice', target_type: 'system_notice', target_id: '', detail: { type: t, hours, count: r.data.length }, result: 'ok', client_ip: '', device: 'admin-web', at: Date.now() });
      return makeJson({ ok: true, data: { type: t, hours, count: r.data.length, list: r.data.map((n) => ({ order_id: n.order_id, to_openid: n.to_openid, read: !!n.read, created_at: n.created_at, title: n.title })) } });
    } catch (e) {
      return failJson('probe_notice_error', e);
    }
  }
  if (action === 'home_probe_modify_audit') {
    { const g = await guardR1(action); if (g) return g; }
    try {
      const hours = Math.min(Number(body.hours) || 48, 24 * 30);
      const since = Date.now() - hours * 3600000;
      const r = await db.collection('audit_log').where({
        action: _.in(['order_modify_apply', 'order_modify_confirm', 'order_modify_reject']),
        created_at: _.gte(since)
      }).orderBy('created_at', 'desc').limit(10).get();
      // C-P1-2: 探活分支补全量审计留痕
      await writeAudit(db, { d: function () {} }, { openid: adminOpenid || '', role: 'admin', category: 'business', action: 'home_probe_modify_audit', target_type: 'audit_log', target_id: '', detail: { hours, count: r.data.length }, result: 'ok', client_ip: '', device: 'admin-web', at: Date.now() });
      return makeJson({ ok: true, data: { hours, count: r.data.length, list: r.data.map((a) => ({ action: a.action, openid: a.openid, role: a.role, target_id: a.target_id, result: a.result, created_at: a.created_at })) } });
    } catch (e) {
      return failJson('probe_audit_error', e);
    }
  }

  // proxy admin-action: 带 2.5s 超时保护 + 超时降级
  // C-P3-4: 网关唯一注入 __admin_token (已校验), 置于 ...body 之后以覆盖客户端可能伪造的同名字段
  // @VERIFIED 2026-12-04 已云端验证：C-P3-4 token 由网关唯一注入下游(前端不再传 body token), body 伪造 __admin_token 被覆盖无效, 消除提权面（依据：FUNCTION-REGISTRY #239）
  const proxyData = { ...body, __admin_web_proxy: true, _admin_web_proxy_openid: adminOpenid, _admin_web_proxy_key: cfg.admin_web_key || '', __admin_token: _proxyToken };
  try {
    const r = await withTimeout(cloud.callFunction({ name: 'admin-action', data: proxyData }), PROXY_TIMEOUT_MS);
    return makeJson(r.result || { ok: false, code: 'no_result' });
  } catch (e) {
    if (e && e.message && e.message.startsWith('proxy_timeout_')) {
      return makeJson({
        ok: false, code: 'gateway_timeout',
        action, hint: '网关响应慢, 请稍后重试',
        timeout_ms: PROXY_TIMEOUT_MS
      }, 504);
    }
    return failJson('proxy_error', e);
  }
  });
};