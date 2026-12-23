/*
 * 簽核與請款：把「公司簽呈與簽核系統」（cheeseduke-invoice）嵌在看板的「簽核」頁（PBSignoff）
 * ---------------------------------------------------------------
 * 使用者 2026-12-23：「我不要再跳過去請款系統，要在這邊就可以完成簽核跟所有在系統裡面採購需要接收及簽核的步驟」
 * 做法：同網域 iframe，網址帶 ?embed=board，對方收起自己的標題列和選單，由這裡畫分頁。
 *   簽核規則、權限、資料都是簽核系統自己處理，看板不讀寫任何單據，只收「登入的人、待處理件數、可用的表單」。
 * 登入：簽核系統用自己的 Google 登入（30 天），和看板分開；第一次在這一頁裡登入即可。
 * 對方那一頭：簽核系統的 js/board-embed.js（訊息 cd:'invoice-embed'，v:1）與 js/from-purchase.js。要改就兩邊一起改。
 */
(function (root) {
  'use strict';
  var URL_ = ((root.PB_LINKS || {}).invoice || '').trim();
  var AUTH_KEY = 'inv_auth';            // 簽核系統的登入狀態（只看有沒有，不讀內容）
  var DONE_POS = '採購';                // 簽核途中由「採購」這個職位接手的表單，分頁直接列出來
  var el = {}, frame = null, st = null, page = 'inbox', pendingPay = '', visible = false, listeners = [], loadTimer = 0;

  var enabled = function () { return !!URL_; };
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function signedIn() { try { return !!localStorage.getItem(AUTH_KEY); } catch (e) { return false; } }
  function api() { try { return frame && frame.contentWindow && frame.contentWindow.BoardEmbed; } catch (e) { return null; } }
  function count() { return st && st.ready ? (st.inbox || 0) + (st.approval || 0) : 0; }
  function emit() { listeners.forEach(function (f) { try { f(count(), st); } catch (e) { console.error(e); } }); }

  function load(hash) {
    if (!enabled() || !el.box) return;
    st = null;
    if (frame) frame.remove();
    frame = document.createElement('iframe');
    frame.className = 'so-frame'; frame.title = '公司簽呈與簽核系統';
    frame.setAttribute('allow', 'camera; clipboard-write; identity-credentials-get');
    frame.src = URL_ + '?embed=board' + (hash || '');
    el.box.appendChild(frame);
    clearTimeout(loadTimer);
    loadTimer = setTimeout(function () { if (!st) paint(true); }, 20000);
    size(); paint();
  }
  function ensure() { if (!frame) load(); }

  // ---------- 分頁 ----------
  function tabs() {
    var forms = (st.forms || []).filter(function (f) { return !f.closed; });
    var mine = forms.filter(function (f) { return f.pos === DONE_POS; }), t = [{ id: 'inbox', label: '待我處理', n: st.inbox }];
    mine.forEach(function (f) { t.push({ id: 'form:' + f.key, label: f.name, n: f.n }); });
    if (st.canInvoice) t.push({ id: 'form:invoice', label: '請款', n: st.approval });
    t.push({ id: 'mine', label: '我的申請' });
    if (st.canFinance) t.push({ id: 'mod:finance', label: '財務整合' });
    return { main: t, more: forms.filter(function (f) { return f.pos !== DONE_POS; }) };
  }
  var INVOICE_PAGES = ['entry', 'ceoentry', 'list', 'approval', 'executive', 'batch'];
  function current() { var p = st && st.page || page; return INVOICE_PAGES.indexOf(p) >= 0 ? 'form:invoice' : p === 'finance' ? 'mod:finance' : p; }
  function paint(slow) {
    if (!el.tabs) return;
    if (!st) {
      el.tabs.innerHTML = ''; el.who.innerHTML = '';
      el.note.innerHTML = slow ? '<div class="banner warn">簽核系統還沒有回應，可能是網路慢。<button class="btn sm" type="button" data-so="reload">重新載入</button></div>' : '<p class="hint">簽核系統載入中…</p>';
      return;
    }
    if (!st.ready) {
      el.tabs.innerHTML = ''; el.who.innerHTML = '';
      el.note.innerHTML = st.waitingLogin ? '<div class="banner">第一次使用，請在下面用 Google 登入簽核系統一次；之後 30 天內不用再登入。按了沒反應的話，<button class="btn sm" type="button" data-so="newtab">改在新分頁登入</button></div>' : '<p class="hint">簽核系統載入中…</p>';
      return;
    }
    var t = tabs(), cur = current();
    el.tabs.innerHTML = t.main.map(function (x) {
      return '<button type="button" data-sopage="' + esc(x.id) + '" aria-pressed="' + (x.id === cur) + '">' + esc(x.label) + (x.n ? ' <span class="badge">' + x.n + '</span>' : '') + '</button>';
    }).join('') + (t.more.length ? '<select id="soMore" aria-label="其他公司表單"><option value="">其他表單…</option>' + t.more.map(function (f) { var id = 'form:' + f.key; return '<option value="' + esc(id) + '"' + (id === cur ? ' selected' : '') + '>' + esc(f.name) + (f.n ? '（' + f.n + '）' : '') + '</option>'; }).join('') + '</select>' : '');
    var u = st.user || {}, me = String((root.PBAuth && PBAuth.email && PBAuth.email()) || '').toLowerCase(), other = me && u.email && me !== String(u.email).toLowerCase();
    el.who.innerHTML = '簽核身分：<b>' + esc(u.name) + '</b>' + (u.positions ? '（' + esc(u.positions) + '）' : u.roleName ? '（' + esc(u.roleName) + '）' : '') + ' <button type="button" class="link" data-so="signout">換帳號</button>';
    el.note.innerHTML = other ? '<div class="banner warn">看板和簽核系統登入的帳號不同：這裡簽核、送出的單據會記在「' + esc(u.name) + '」名下。不對的話請按「換帳號」。</div>' : '';
  }

  // iframe 高度：剛好填滿標題列以下、手機底部選單以上，捲動留在裡面
  function size() {
    if (!frame || !visible) return;
    var nav = document.querySelector('.tabs'), fixed = nav && getComputedStyle(nav).position === 'fixed' ? nav.offsetHeight : 0;
    var top = el.box.getBoundingClientRect().top + root.scrollY;
    frame.style.height = Math.max(420, Math.floor(root.innerHeight - top - fixed - 8)) + 'px';
  }

  function go(p) {
    page = p || 'inbox'; ensure();
    var a = api(); if (a && st && st.ready) a.open(page);
    paint();
  }

  // 帶入叫貨單：資料已經在 localStorage，這裡只傳一次性代碼
  function pay(code) {
    page = 'form:invoice';
    var a = api();
    if (a && st && st.ready) { a.payRequest(code); return; }
    pendingPay = code; load('#from-purchase=' + code);   // 還沒載入或還沒登入：代碼放在網址，登入後對方自己帶入
  }

  function onMessage(e) {
    if (e.origin !== location.origin || !frame || e.source !== frame.contentWindow) return;
    var d = e.data; if (!d || d.cd !== 'invoice-embed' || d.v !== 1) return;
    var was = st && st.ready; st = d; clearTimeout(loadTimer);
    if (st.ready && !was) {
      if (pendingPay) pendingPay = '';                                    // 對方正在用網址裡的代碼帶入，不要切走
      else if (visible || page !== 'inbox') { var a = api(); if (a) a.open(page); }
      else { var b = api(); if (b) b.open('inbox'); }
    }
    if (st.ready && st.page && was) page = current();
    paint(); size(); emit();
  }

  function onClick(e) {
    var p = e.target.closest('[data-sopage]'); if (p) return go(p.dataset.sopage);
    var b = e.target.closest('[data-so]'); if (!b) return;
    if (b.dataset.so === 'reload') return load();
    if (b.dataset.so === 'newtab') { root.open(URL_, '_blank', 'noopener'); return; }
    if (b.dataset.so === 'signout') { if (confirm('要登出簽核系統，換另一個帳號嗎？\n（看板的登入不受影響；還沒存的內容會不見）')) signOut(); }
  }
  function signOut() { var a = api(); return a && st && st.ready ? Promise.resolve(a.signOut()) : Promise.resolve(); }
  // 看板登出時一起登出簽核系統（共用電腦：下一個人不能沿用前一個人的簽核身分）。最多等 4 秒，最後一定把登入狀態清掉
  function logoutAll() {
    if (!enabled() || !signedIn()) return Promise.resolve();
    return Promise.race([signOut().catch(function () {}), new Promise(function (r) { setTimeout(r, 4000); })])
      .then(function () { try { localStorage.removeItem(AUTH_KEY); } catch (e) {} });
  }

  function init(o) {
    el = { box: o.box, tabs: o.tabs, note: o.note, who: o.who };
    if (!enabled()) return;
    root.addEventListener('message', onMessage);
    root.addEventListener('resize', size);
    o.root.addEventListener('click', onClick);
    o.root.addEventListener('change', function (e) { if (e.target.id === 'soMore' && e.target.value) go(e.target.value); });
    // 在別的分頁登入（或登出）簽核系統：這裡跟著重新載入。
    // iframe 自己登入、登出也會觸發，所以等 2 秒，看它的狀態是不是已經跟上，跟上了就不用動
    root.addEventListener('storage', function (e) {
      if (e.key !== AUTH_KEY || !frame) return;
      setTimeout(function () { var has = signedIn(); if (st && (has ? st.waitingLogin : st.ready)) load(pendingPay ? '#from-purchase=' + pendingPay : ''); }, 2000);
    });
    // 這台裝置登入過簽核系統：看板開好之後在背景載入，「簽核」頁籤才有待處理件數
    if (signedIn()) setTimeout(function () { if (!frame) load(); }, 4000);
  }
  function show(on) { visible = !!on; if (visible) { ensure(); paint(); size(); setTimeout(size, 300); } }

  root.PBSignoff = { enabled: enabled, init: init, show: show, open: go, pay: pay, signOut: signOut, logoutAll: logoutAll, count: count, onChange: function (f) { listeners.push(f); } };
})(window);
