// 云开发环境 ID 唯一来源 · 全项目只允许此处出现环境 ID
// P3-60 阶段3 步骤2 (2026-12-10, spec docs/specs/env-isolation-spec.md): dev 本地覆盖机制——
//   本地建 envList.local.js (不入库) 即切 dev: module.exports = { CLOUD_ENV: '{{DEV_ENV_ID}}' };
//   无 local 文件 = prod (默认提交态); 体验版/正式版永远 prod (local 不进上传包)。
let CLOUD_ENV = 'cloud1-d9gkefwcp5c777088';
try {
  CLOUD_ENV = require('./envList.local.js').CLOUD_ENV;
} catch (e) { /* 无 local 覆盖 = prod */ }
module.exports = { CLOUD_ENV };
