/* common.js | Phase 4 Step 2 - helpers shared by the admin data pages (Admissions, Messages).
   Requires auth.js (window.AdminAuth) and supabase.js (window.schoolDb) to be loaded first. */
(function () {
  'use strict';

  const $ = function (id) { return document.getElementById(id); };

  // Safe element builder: text is added with textContent/createTextNode, never as HTML.
  function el(tag, attrs) {
    const node = document.createElement(tag);
    if (attrs) Object.keys(attrs).forEach(function (k) {
      const v = attrs[k];
      if (v === null || v === undefined || v === false) return;
      if (k === 'class') node.className = v;
      else if (k === 'text') node.textContent = v;
      else node.setAttribute(k, v === true ? '' : v);
    });
    for (let i = 2; i < arguments.length; i++) {
      [].concat(arguments[i]).forEach(function (c) {
        if (c === null || c === undefined || c === false) return;
        node.append(c.nodeType ? c : document.createTextNode(String(c)));
      });
    }
    return node;
  }

  function formatDate(iso, withTime) {
    if (!iso) return '-';
    const d = new Date(iso);
    if (isNaN(d.getTime())) return '-';
    let out = d.toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
    if (withTime) out += ', ' + d.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
    return out;
  }

  // For date-only values like "2018-05-10" (avoids the timezone shift of new Date('2018-05-10'))
  function formatDateOnly(text) {
    const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(text || '');
    if (!m) return '-';
    return new Date(+m[1], +m[2] - 1, +m[3]).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
  }

  function debounce(fn, ms) {
    let t;
    return function () { const a = arguments; clearTimeout(t); t = setTimeout(function () { fn.apply(null, a); }, ms); };
  }

  // Makes a search box value safe to put inside a Supabase .or(...) filter
  function cleanSearch(text) {
    return String(text || '').replace(/[,()*%\\"':;]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 60);
  }

  function toast(message, type) {
    let box = $('toasts');
    if (!box) { box = el('div', { id: 'toasts', 'aria-live': 'polite' }); document.body.append(box); }
    const t = el('div', { class: 'toast ' + (type || 'ok'), role: type === 'no' ? 'alert' : 'status', text: message });
    box.append(t);
    setTimeout(function () { t.remove(); }, 4500);
  }

  function friendlyDbError(error) {
    if (!navigator.onLine) return 'You appear to be offline. Check your internet connection and try again.';
    const code = error && error.code;
    const msg = ((error && error.message) || '').toLowerCase();
    if (code === '42501' || code === 'PGRST301' || msg.includes('permission denied') || msg.includes('row-level security')) return 'You do not have permission to do that.';
    if (code === 'PGRST303' || msg.includes('jwt expired')) return 'Your session has expired. Please sign in again.';
    if (msg.includes('failed to fetch') || msg.includes('network')) return 'We could not reach the server. Check your internet connection and try again.';
    return 'Something went wrong. Please try again.';
  }

  // Page start-up: verify admin, fill profile area, logout, mobile sidebar.
  async function initPage() {
    const session = await window.AdminAuth.requireAdmin();   // redirects away if not an admin
    if (!session) return null;

    const profile = session.profile;
    const name = (profile.full_name || '').trim() || profile.email || session.user.email || 'Admin';
    $('profile-name').textContent = name;
    $('profile-avatar').textContent = name.charAt(0).toUpperCase();

    document.querySelectorAll('[data-logout]').forEach(function (btn) {
      btn.addEventListener('click', async function () {
        if (btn.disabled) return;
        btn.disabled = true;
        await window.AdminAuth.logout();
      });
    });

    const sidebar = $('sidebar'), overlay = $('overlay'), menuBtn = $('menu-btn');
    function setSidebar(open) {
      sidebar.classList.toggle('open', open);
      overlay.classList.toggle('open', open);
      menuBtn.setAttribute('aria-expanded', open ? 'true' : 'false');
      if (open) sidebar.querySelector('a, button').focus();
      else if (document.activeElement && sidebar.contains(document.activeElement)) menuBtn.focus();
    }
    menuBtn.addEventListener('click', function () { setSidebar(!sidebar.classList.contains('open')); });
    overlay.addEventListener('click', function () { setSidebar(false); });
    document.addEventListener('keydown', function (e) { if (e.key === 'Escape') setSidebar(false); });

    return session;
  }

  window.AdminUI = { $: $, el: el, formatDate: formatDate, formatDateOnly: formatDateOnly, debounce: debounce,
    cleanSearch: cleanSearch, toast: toast, friendlyDbError: friendlyDbError, initPage: initPage };
})();