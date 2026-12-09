// scripts/verify-attest.test.js · E-6.66 链外探针
// 防假通过：一律以子进程退出码判胜负，不解析不到输出就算通过。
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const SCRIPT = path.join(__dirname, 'verify-attest.js');

function tmpFile(name) {
  return path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'attest-')), name);
}

function run(args, env) {
  const r = spawnSync(process.execPath, [SCRIPT, ...args], {
    env: { ...process.env, ...env },
    encoding: 'utf8',
    timeout: 30000
  });
  // 防假通过：status 必须为明确数字（超时/信号退出为 null）
  assert.strictEqual(typeof r.status, 'number', `子进程未正常退出：status=${r.status} signal=${r.signal}`);
  return r;
}

test('verify-attest: --write 后同 HEAD 校验通过', () => {
  const file = tmpFile('ok.json');
  const env = { ATTEST_FILE: file, ATTEST_HEAD: 'abc1234' };
  const w = run(['--write'], env);
  assert.strictEqual(w.status, 0, w.stderr);
  const c = run([], env);
  assert.strictEqual(c.status, 0, c.stderr);
  assert.match(c.stdout, /ATTEST OK/);
});

test('verify-attest: 凭证 exitCode 非 0 → FAIL', () => {
  const file = tmpFile('bad.json');
  fs.writeFileSync(file, JSON.stringify({ exitCode: 1, at: new Date().toISOString(), head: 'abc1234' }));
  const c = run([], { ATTEST_FILE: file, ATTEST_HEAD: 'abc1234' });
  assert.strictEqual(c.status, 1);
  assert.match(c.stderr, /exitCode=1/);
});

test('verify-attest: HEAD 不一致 → FAIL', () => {
  const file = tmpFile('head.json');
  fs.writeFileSync(file, JSON.stringify({ exitCode: 0, at: new Date().toISOString(), head: 'old0000' }));
  const c = run([], { ATTEST_FILE: file, ATTEST_HEAD: 'new9999' });
  assert.strictEqual(c.status, 1);
  assert.match(c.stderr, /HEAD=old0000 与当前 HEAD=new9999/);
});

test('verify-attest: 凭证超过 24h → FAIL', () => {
  const file = tmpFile('stale.json');
  const old = new Date(Date.now() - 25 * 3600 * 1000).toISOString();
  fs.writeFileSync(file, JSON.stringify({ exitCode: 0, at: old, head: 'abc1234' }));
  const c = run([], { ATTEST_FILE: file, ATTEST_HEAD: 'abc1234' });
  assert.strictEqual(c.status, 1);
  assert.match(c.stderr, /过期/);
});

test('verify-attest: 凭证文件缺失 → FAIL', () => {
  const file = tmpFile('missing.json');
  const c = run([], { ATTEST_FILE: file, ATTEST_HEAD: 'abc1234' });
  assert.strictEqual(c.status, 1);
  assert.match(c.stderr, /凭证文件不存在/);
});
