/*
 * 行事曆照片（PBPhotos）
 * ---------------------------------------------------------------
 * 照片不放進行程資料（那會讓每次同步都變慢），另外存在雲端硬碟「採購工作看板_雲端資料／行事曆照片」，
 * 行程的 photos 欄位只記 [{ id, by, at }]。要看的時候才下載，看過的留在這台裝置（登出時清掉）。
 *   shrink(file)  縮到長邊 1600 以內的 JPEG（手機照片約 4MB → 0.3MB；重新存過，照片裡的拍攝地點不會跟著上傳）
 *   add(blob)     上傳，回傳照片編號    url(id)  取得可以顯示的網址    remove(id)  刪除（丟進雲端硬碟垃圾桶）
 * 後端：雲端後端/Code.gs 的 photoAdd／photoGet／photoDel
 */
(function (root) {
  'use strict';
  var MAX_SIDE = 1600, QUALITY = 0.8, CACHE = 'pb-photo-cache', MAX = 6;
  var urls = Object.create(null);   // 照片編號 -> Promise<blob 網址>

  function explain(e) {
    if (e && e.code === 'unknown_action') return new Error('雲端後端還沒更新，暫時不能用照片功能，請通知管理員');
    if (navigator.onLine === false) return new Error('目前離線，連上網路後才能使用照片');
    return e;
  }
  function decode(file) {
    return new Promise(function (resolve, reject) {
      var u = URL.createObjectURL(file), im = new Image();
      im.onload = function () { resolve({ im: im, done: function () { URL.revokeObjectURL(u); } }); };
      im.onerror = function () { URL.revokeObjectURL(u); reject(new Error('「' + (file.name || '照片') + '」讀不出來，請改用 JPG 或 PNG')); };
      im.src = u;
    });
  }
  async function shrink(file) {
    var d = await decode(file);
    try {
      var w = d.im.naturalWidth, h = d.im.naturalHeight, k = Math.min(1, MAX_SIDE / Math.max(w, h));
      var c = document.createElement('canvas'); c.width = Math.max(1, Math.round(w * k)); c.height = Math.max(1, Math.round(h * k));
      var x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height); x.drawImage(d.im, 0, 0, c.width, c.height);
      var b = await new Promise(function (r) { c.toBlob(r, 'image/jpeg', QUALITY); });
      if (!b) throw new Error('「' + (file.name || '照片') + '」處理失敗，請換一張');
      return b;
    } finally { d.done(); }
  }
  function toBase64(blob) {
    return new Promise(function (resolve, reject) {
      var r = new FileReader(); r.onload = function () { resolve(String(r.result).split(',')[1]); }; r.onerror = function () { reject(new Error('照片讀取失敗')); }; r.readAsDataURL(blob);
    });
  }
  function fromBase64(s) { var t = atob(s), a = new Uint8Array(t.length); for (var i = 0; i < t.length; i++) a[i] = t.charCodeAt(i); return new Blob([a], { type: 'image/jpeg' }); }
  function cacheReq(id) { return new Request(new URL('./__photo/' + encodeURIComponent(id), document.baseURI).href); }
  async function cached(id) { try { var c = await caches.open(CACHE), r = await c.match(cacheReq(id)); return r ? await r.blob() : null; } catch (e) { return null; } }
  async function keep(id, blob) { try { var c = await caches.open(CACHE); await c.put(cacheReq(id), new Response(blob, { headers: { 'Content-Type': 'image/jpeg' } })); } catch (e) {} }

  async function add(blob) {
    try {
      var j = await PBAuth.api('photoAdd', { data: await toBase64(blob) });
      await keep(j.id, blob);
      return j.id;
    } catch (e) { throw explain(e); }
  }
  function url(id) {
    if (!urls[id]) {
      urls[id] = (async function () {
        var b = await cached(id);
        if (!b) { try { b = fromBase64((await PBAuth.api('photoGet', { id: id })).data); } catch (e) { throw explain(e); } keep(id, b); }
        return URL.createObjectURL(b);
      })();
      urls[id].catch(function () { delete urls[id]; });   // 失敗的不留，下次打開再試
    }
    return urls[id];
  }
  async function remove(id) {
    if (urls[id]) { urls[id].then(function (u) { URL.revokeObjectURL(u); }, function () {}); delete urls[id]; }
    try { (await caches.open(CACHE)).delete(cacheReq(id)); } catch (e) {}
    return PBAuth.api('photoDel', { id: id });
  }
  // 登出：清掉這台裝置上看過的照片
  function clear() { Object.keys(urls).forEach(function (k) { delete urls[k]; }); return root.caches ? caches.delete(CACHE).catch(function () {}) : Promise.resolve(); }

  root.PBPhotos = { MAX: MAX, shrink: shrink, add: add, url: url, remove: remove, clear: clear };
})(window);
