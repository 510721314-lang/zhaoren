// 定时器心跳日检（P3-50，2026-12-06 立项）
// 背景：order-timer 曾因 hasTime 调 SCF context 异常崩溃，静默停摆 21 天（HANDOFF E-6.83）。
// 判据：admin_config.global.error_scan_heartbeat_at（order-timer 每轮无条件写）距今 > 阈值即 FAIL。
// 模式：默认严格（读不到心跳即 FAIL，供 npm run verify / check:heartbeat）；
//       --offline 宽容（读不到仅 WARN，供 verify:offline 这类离线链使用，不阻断）。
const { execTcbCommands } = require('./tcb-exec');

const THRESHOLD_MIN_DEFAULT = 30;

// 纯函数：便于单测，不触网
function judge(beatAt, now, thresholdMin = THRESHOLD_MIN_DEFAULT) {
  const t = Number(beatAt) || 0;
  if (!t) return { ok: false, reason: 'missing', ageMin: null };
  const ageMin = (now - t) / 60000;
  return { ok: ageMin <= thresholdMin, reason: ageMin <= thresholdMin ? 'fresh' : 'stale', ageMin };
}

function readHeartbeat() {
  const r = execTcbCommands([{
    TableName: 'admin_config',
    CommandType: 'COMMAND',
    Command: JSON.stringify({ find: 'admin_config', filter: { _id: 'global' }, projection: { error_scan_heartbeat_at: 1 } })
  }]);
  if (r.status !== 0) return null;
  const row = (r.parsed || [])[0];
  if (!row) return null;
  const v = row.error_scan_heartbeat_at;
  const n = (v && typeof v === 'object') ? Number(v.$numberLong || v.$numberInt || 0) : Number(v || 0);
  return n || null;
}

function main() {
  const offline = process.argv.includes('--offline');
  const thArg = process.argv.find((a) => a.startsWith('--threshold-min='));
  const thresholdMin = thArg
    ? (Number(thArg.split('=')[1]) || THRESHOLD_MIN_DEFAULT)
    : (Number(process.env.HEARTBEAT_THRESHOLD_MIN) || THRESHOLD_MIN_DEFAULT);

  const beat = readHeartbeat();
  if (!beat) {
    if (offline) {
      console.log('[WARN] TIMER-HEARTBEAT skip: 无法读取心跳（离线/凭据不可用）');
      return 0;
    }
    console.error('[FAIL] TIMER-HEARTBEAT missing: 无法读取 admin_config.global.error_scan_heartbeat_at');
    return 1;
  }

  const r = judge(beat, Date.now(), thresholdMin);
  const at = new Date(beat).toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai' });
  if (!r.ok) {
    console.error(`[FAIL] TIMER-HEARTBEAT stale: 最后心跳 ${at}，距今 ${r.ageMin.toFixed(1)} 分钟 > 阈值 ${thresholdMin} 分钟（order-timer 可能停摆）`);
    return 1;
  }
  console.log(`TIMER-HEARTBEAT OK: 最后心跳 ${at}，距今 ${r.ageMin.toFixed(1)} 分钟（阈值 ${thresholdMin}）`);
  return 0;
}

if (require.main === module) process.exit(main());

module.exports = { judge, THRESHOLD_MIN_DEFAULT };
