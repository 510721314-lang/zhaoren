// miniprogram/utils/order-evidence.js · 订单详情「履约留痕」采集/上传服务模块
// 拆分阶段2b(2026-10-16): 原 order-detail.js @VERIFIED 方法逐字迁出(用户书面批准, 方案 §8.2 前置3); 接收 page
// 设计: 只搬不改逻辑; 禁 getApp()/globalData(方案 §5.8); 页面 order-detail.js 留同名薄代理, 全部调用点零改
// 迁出源: order-detail.js _collectStartEvidence(现 L700) / _uploadStartPhotos(现 L747) / _uploadEvidenceOne(现 L802)
// ⚠ 全文件唯一 wx.cloud.uploadFile 直接调用点在 uploadEvidenceOne 内(方案 §5.5: 组件化后上传仍须留页面侧, 本阶段约定不变)

const { addrOf } = require('./geo-wx.js');
// 2026-10-27: 定位统一收口 getLocationSafe(8s 必收敛, 超时按失败处理, 防 Promise 悬空)
const { getLocationSafe } = require('./location.js');

// 2026-12-09 拍摄凭证改造: 仅相机 / 至少 2 张、最多 3 张 / 先预览后确认 / 水印失败禁上传
const MIN_PHOTOS = 2;
const MAX_PHOTOS = 3;

// 秒级时间(水印用): YYYY-MM-DD HH:mm:ss
function fmtTime(ts) {
  const d = new Date(Number(ts) || Date.now());
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
}

// 仅相机采集(禁相册); 返回 tempFiles 数组; null=用户取消/失败
function chooseCamera(count) {
  return new Promise((resolve) => {
    wx.chooseMedia({
      count,
      mediaType: ['image'],
      sizeType: ['compressed'],
      sourceType: ['camera'],
      camera: 'back',
      success: (res) => resolve(res.tempFiles || []),
      fail: () => resolve(null)
    });
  });
}

// 至少 2 张: 首次最多连拍 3 张, 不足逐张补拍; 满 2 张询问是否补第 3 张
async function capturePhotos() {
  const files = [];
  const first = await chooseCamera(MAX_PHOTOS);
  if (first === null) return { ok: false };
  files.push(...first.slice(0, MAX_PHOTOS));
  while (files.length < MIN_PHOTOS) {
    const one = await chooseCamera(1);
    if (one === null || !one.length) return { ok: false };
    files.push(one[0]);
  }
  if (files.length === MIN_PHOTOS) {
    const more = await new Promise((resolve) => {
      wx.showModal({
        title: `已拍摄 ${MIN_PHOTOS} 张`,
        content: '是否再补拍第 3 张？',
        confirmText: '补拍',
        cancelText: '完成',
        success: (r) => resolve(!!r.confirm),
        fail: () => resolve(false)
      });
    });
    if (more) {
      const third = await chooseCamera(1);
      if (third && third.length) files.push(third[0]);
    }
  }
  return { ok: true, files: files.slice(0, MAX_PHOTOS) };
}

// 采集草稿(定位+地址+拍摄), 不叠水印不上传; 页面预览确认后再调 uploadEvidenceDraft
function collectEvidenceDraft(page, serverAt, stage, presetLoc) {
  return new Promise((resolve) => {
    const withLoc = (loc) => {
      const at = Number(serverAt) || Date.now();
      const afterAddr = async (addr) => {
        try {
          const cap = await capturePhotos();
          if (!cap.ok) {
            wx.showToast({ title: '需拍摄 2 张，请检查相机权限', icon: 'none' });
            resolve(null);
            return;
          }
          resolve({ files: cap.files, loc, addr, at, stage: stage || 'start' });
        } catch (e) {
          console.error('[evidence capture]', e);
          wx.showToast({ title: '采集失败,请重试', icon: 'none' });
          resolve(null);
        }
      };
      // 页面已取过地址时直接复用, 避免重复逆地理请求
      if (loc.address) { afterAddr(loc.address); return; }
      addrOf(loc.latitude, loc.longitude).then(afterAddr).catch(() => {
        wx.showToast({ title: '定位解析失败,请重试', icon: 'none' });
        resolve(null);
      });
    };
    if (presetLoc) { withLoc(presetLoc); return; }
    getLocationSafe().then((r) => {
      if (!r.ok) {
        wx.showToast({ title: '开始履约需授权定位, 请开启后重试', icon: 'none' });
        resolve(null);
        return;
      }
      withLoc(r);
    });
  });
}

// 兼容旧调用(无预览): 采集+上传一步完成; 新页面走 collectEvidenceDraft + uploadEvidenceDraft
function collectStartEvidence(page, serverAt, stage) {
  return collectEvidenceDraft(page, serverAt, stage).then((draft) => (draft ? uploadEvidenceDraft(page, draft) : null));
}

// 叠水印并上传(2026-12-09): 水印 5 行(角色/订单号/地点/坐标±精度/秒级时间); 水印失败直接禁上传
async function uploadEvidenceDraft(page, draft) {
  const files = (draft && draft.files) || [];
  if (files.length < MIN_PHOTOS) {
    wx.showToast({ title: '需至少拍摄 2 张现场照片', icon: 'none' });
    return null;
  }
  const { watermark } = require('./photo-watermark.js');
  const orderNo = (page.data.order && page.data.order.order_no) || '';
  const roleText = draft.stage === 'finish' ? '耍伴·完成' : '耍伴·到场';
  const lat = Number(draft.loc.latitude);
  const lng = Number(draft.loc.longitude);
  const acc = Math.round(Number(draft.loc.accuracy) || 0);
  // 2026-12-09 用户确认: 5 行水印; 坐标对双方可见(图片双方共用 fileID)
  const lines = [
    roleText,
    `订单 ${orderNo}`,
    `地点 ${draft.addr || ''}`,
    `坐标 ${lat.toFixed(6)}, ${lng.toFixed(6)} (±${acc}m)`,
    `时间 ${fmtTime(draft.at)}`
  ];
  wx.showLoading({ title: '处理照片…', mask: true });
  try {
    // 先全部叠水印成功再上传; 任一张失败即中止(不传原图)
    const jobs = [];
    for (let i = 0; i < Math.min(files.length, MAX_PHOTOS); i++) {
      const tmp = files[i].tempFilePath;
      let out;
      try {
        out = await watermark(tmp, lines);
      } catch (e) {
        console.error('[evidence watermark]', e);
        wx.hideLoading();
        wx.showToast({ title: '水印失败，禁止上传', icon: 'none', duration: 3000 });
        return null;
      }
      const name = String(tmp).split('/').pop();
      const ext = String(name.split('.').pop() || 'jpg').toLowerCase();
      jobs.push({
        filePath: out,
        cloudPath: `${draft.stage || 'start'}-evidence/${page.__orderId}/${draft.at}-${i}.${ext}`,
        // 首张默认「周边环境」, 其余默认「局部」(服务端仅做归一化, 不强制比例)
        kind: i === 0 ? 'scene' : 'closeup',
        at: draft.at
      });
    }
    const photos = await Promise.all(jobs.map((j) => uploadEvidenceOne(j)));
    wx.hideLoading();
    return {
      photos,
      partner_location: {
        latitude: lat,
        longitude: lng,
        accuracy: acc,
        address: draft.addr,
        at: draft.at
      }
    };
  } catch (e) {
    // L1-1: 上传失败收敛为 null, 保证 loading 关闭并给出可读提示
    wx.hideLoading();
    console.error('[evidence upload]', e);
    const raw = (e && (e.errMsg || e.message)) || '';
    const title = raw ? `上传失败:${raw}` : '照片上传失败,请重试';
    wx.showToast({ title: title.length > 20 ? title.slice(0, 20) : title, icon: 'none', duration: 3000 });
    return null;
  }
}

// 兼容旧签名(page, files, ctx): 内部转 draft 走新链路(无预览)
function uploadStartPhotos(page, files, ctx) {
  return uploadEvidenceDraft(page, { files, loc: ctx.loc, addr: ctx.addr, at: ctx.at, stage: ctx.stage });
}

// 迁自 order-detail.js _uploadEvidenceOne(单张留痕照片上传: 单次 15s 超时; 失败自动重试 1 次(仅该张); 仍失败则 reject; 不依赖 page)
function uploadEvidenceOne(job) {
  const attempt = () => new Promise((resolve, reject) => {
    let settled = false;
    const timer = setTimeout(() => { if (!settled) { settled = true; reject(new Error('upload_timeout')); } }, 15000);
    wx.cloud.uploadFile({ cloudPath: job.cloudPath, filePath: job.filePath })
      .then((up) => { if (settled) return; settled = true; clearTimeout(timer); resolve(up); })
      .catch((err) => { if (settled) return; settled = true; clearTimeout(timer); reject(err); });
  });
  return attempt()
    .catch(() => attempt())
    .then((up) => ({ file_id: up.fileID, kind: job.kind, at: job.at }));
}

module.exports = { collectEvidenceDraft, uploadEvidenceDraft, collectStartEvidence, uploadStartPhotos, uploadEvidenceOne };
