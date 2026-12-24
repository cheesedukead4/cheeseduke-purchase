/*
 * 夥伴交接看板（PBHandover）
 * ---------------------------------------------------------------
 * 交接看板上交辦給「我」的任務。由後端代為讀寫（金鑰只在後端），這裡只負責拿資料、暫存和通知畫面更新。
 * 標題、內容、預交日、完成狀態都以交接看板為準；不存進看板自己的行程或工作項目。
 *   state()          { on, me: 夥伴名稱, url: 個人頁, write: 金鑰能不能寫, tasks, at, more, err, loading }
 *                    tasks：[{ id, title, text, due, done, from, feedback, fromNote, files }]
 *   load(fresh)      更新（fresh = 不用後端 3 分鐘的快取）    set(id, { done } 或 { due })  寫回交接看板
 *   on(fn)  畫面更新    clear()  登出時清掉這台裝置的暫存
 * 後端：雲端後端/Code.gs 的 hbList／hbTask（設定用 hbStatus／hbSave／hbMap／hbStop，畫面在 app.js 的人員頁）
 */
(function (root) {
  'use strict';
  var KEY = 'pb_handover', EVERY = 5 * 60000, IDLE = 30 * 60000;
  var subs = [], seq = 0, tried = 0, who = '', st = blank();

  function blank() { return { on: false, me: '', url: '', write: true, tasks: [], at: 0, more: false, err: '', loading: false }; }
  function email() { return root.PBAuth ? PBAuth.email() : ''; }
  function emit() { subs.forEach(function (f) { try { f(st); } catch (e) { console.error(e); } }); }
  function save() {
    try {
      if (st.on) localStorage.setItem(KEY, JSON.stringify({ email: who, me: st.me, url: st.url, write: st.write, tasks: st.tasks, at: st.at, more: st.more }));
      else localStorage.removeItem(KEY);
    } catch (e) {}
  }
  // 換了登入的人：先換成他上次的暫存（沒有就清空），不會看到別人的任務
  function sync() {
    if (who === email()) return;
    who = email(); seq++; tried = 0; st = blank();
    try { var o = JSON.parse(localStorage.getItem(KEY) || 'null'); if (o && who && o.email === who && Array.isArray(o.tasks)) st = Object.assign(blank(), o, { on: true }); } catch (e) {}
  }
  function take(j) {
    st = j.on ? { on: true, me: j.me, url: j.url, write: j.write !== false, tasks: j.tasks || [], at: j.at || Date.now(), more: !!j.more, err: '', loading: false } : blank();
    save();
  }
  function explain(e) {
    if (navigator.onLine === false) return '目前離線';
    return e && e.code ? e.message : '連不到雲端，請稍後再試';
  }
  function load(fresh) {
    sync();
    if (!who) return Promise.resolve(st);
    var n = ++seq; tried = Date.now(); st.loading = true; if (st.on) emit();
    return PBAuth.api('hbList', fresh ? { fresh: true } : {}).then(function (j) {
      if (n !== seq) return st;   // 等待的途中又更新過，或剛寫回看板：這份可能是舊的
      take(j); emit(); return st;
    }, function (e) {
      if (n !== seq) return st;
      st.loading = false;
      if (e && e.code === 'unknown_action') st = blank(); else st.err = explain(e);   // 後端還沒更新：當作沒有這個功能
      emit(); return st;
    });
  }
  function set(id, patch) {
    var n = ++seq;
    return PBAuth.api('hbTask', Object.assign({ taskId: id }, patch)).then(function (j) { if (who === email()) { seq++; take(j); emit(); } return st; }, function (e) {
      if (n === seq) { st.loading = false; if (e && e.code === 'read_only') { st.write = false; save(); } if (e && (e.code === 'not_found' || e.code === 'not_changed')) load(true); emit(); }
      throw new Error(explain(e));
    });
  }
  function clear() { seq++; st = blank(); try { localStorage.removeItem(KEY); } catch (e) {} }
  // 開著的時候每 5 分鐘更新；沒有連動的人 30 分鐘才問一次
  function tick() {
    if (document.visibilityState === 'hidden' || navigator.onLine === false || !email()) return;
    if (who !== email() || Date.now() - tried > (st.on ? EVERY : IDLE)) load();
  }
  document.addEventListener('visibilitychange', tick);
  root.addEventListener('online', tick);
  setInterval(tick, 60000);
  if (root.PBAuth) { PBAuth.ready.then(function () { sync(); emit(); load(); }); PBAuth.on(function () { if (who !== email()) { sync(); emit(); load(); } }); }

  root.PBHandover = { state: function () { return st; }, load: load, set: set, clear: clear, on: function (f) { subs.push(f); } };
})(window);
