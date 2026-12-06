// 定时器心跳判据单测（P3-50）：纯函数 judge，不触网
const { test } = require('node:test');
const assert = require('node:assert');
const { judge, THRESHOLD_MIN_DEFAULT } = require('./check-timer-heartbeat');

const NOW = 1796547600000; // 固定时刻，避免时钟抖动

test('judge: 心跳 5 分钟内 → OK', () => {
  const r = judge(NOW - 5 * 60000, NOW, THRESHOLD_MIN_DEFAULT);
  assert.strictEqual(r.ok, true);
  assert.strictEqual(r.reason, 'fresh');
  assert.ok(Math.abs(r.ageMin - 5) < 0.001);
});

test('judge: 心跳 45 分钟前 → 超阈值 stale', () => {
  const r = judge(NOW - 45 * 60000, NOW, THRESHOLD_MIN_DEFAULT);
  assert.strictEqual(r.ok, false);
  assert.strictEqual(r.reason, 'stale');
  assert.ok(r.ageMin > THRESHOLD_MIN_DEFAULT);
});

test('judge: 缺心跳（0/空）→ missing', () => {
  assert.strictEqual(judge(0, NOW).ok, false);
  assert.strictEqual(judge(0, NOW).reason, 'missing');
  assert.strictEqual(judge(null, NOW).reason, 'missing');
});

test('judge: 恰好等于阈值 → 视为 OK（边界含等号）', () => {
  const r = judge(NOW - THRESHOLD_MIN_DEFAULT * 60000, NOW, THRESHOLD_MIN_DEFAULT);
  assert.strictEqual(r.ok, true);
});

test('judge: 自定义阈值生效', () => {
  assert.strictEqual(judge(NOW - 10 * 60000, NOW, 5).ok, false);
  assert.strictEqual(judge(NOW - 3 * 60000, NOW, 5).ok, true);
});
