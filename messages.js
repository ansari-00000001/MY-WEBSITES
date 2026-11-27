/* messages.js | Phase 5C - Contact messages (admin)
   View, search, filter (read / unread), open a message, mark read / unread, delete.
   Visitors can only INSERT messages (database rules); only admins can read or change them. */
(async function () {
  'use strict';

  const UI = window.AdminUI, CRUD = window.AdminCrud;
  const session = await UI.initPage();
  if (!session) return;

  const db = window.schoolDb;
  const $ = UI.$, el = UI.el;
  const PAGE_SIZE = 15;

  const state = { page: 1, search: '', status: '', total: 0, req: 0 };
  const tableWrap = $('table-wrap'), countText = $('count-text'), pager = $('pager');
  const detailDlg = $('detail-dialog'), detailBody = $('detail-body'), detailTitle = $('detail-title');
  let lastFocus = null;

  const loadingBox = function (text) { return el('div', { class: 'state' }, el('div', { class: 'spin', 'aria-hidden': 'true' }), el('p', { text: text })); };
  const failBox = function (title, text) { return el('div', { class: 'state' }, el('h3', { text: title }), el('p', { text: text })); };
  const readBadge = function (isRead) { return el('span', { class: 'badge ' + (isRead ? 'read' : 'unread'), text: isRead ? 'Read' : 'Unread' }); };
  function filtersActive() { return !!(state.search || state.status); }

  // ---------- totals ----------
  async function loadStats() {
    const out = await Promise.all([
      db.from('contact_messages').select('id', { count: 'exact', head: true }),
      db.from('contact_messages').select('id', { count: 'exact', head: true }).eq('is_read', false)
    ]);
    if (out[0].error || out[1].error) { console.error('[Admin] message totals failed:', out[0].error || out[1].error); return; }
    $('stat-total').textContent = String(out[0].count || 0);
    $('stat-unread').textContent = String(out[1].count || 0);
  }

  // ---------- list ----------
  function showSkeleton() {
    tableWrap.replaceChildren();
    for (let i = 0; i < 5; i++) tableWrap.append(el('div', { class: 'skeleton skel-row' }));
    tableWrap.setAttribute('aria-busy', 'true');
  }
  function showState(title, text, buttonText, onClick) {
    tableWrap.setAttribute('aria-busy', 'false');
    const box = el('div', { class: 'state' }, el('h3', { text: title }), el('p', { text: text }));
    if (buttonText) { const b = el('button', { class: 'btn btn-ghost btn-sm', type: 'button' }, buttonText); b.addEventListener('click', onClick); box.append(b); }
    tableWrap.replaceChildren(box);
  }

  function renderRows(rows) {
    const head = el('thead', null, el('tr', null,
      ['From', 'Subject', 'Email', 'Phone', 'Received', 'Status', 'Actions'].map(function (h) { return el('th', { scope: 'col', text: h }); })));
    const body = el('tbody');
    rows.forEach(function (r) {
      const viewBtn = el('button', { class: 'btn btn-ghost btn-sm', type: 'button', 'aria-label': 'Open message from ' + r.name }, 'Open');
      const readBtn = el('button', { class: 'btn btn-ghost btn-sm', type: 'button', 'aria-label': (r.is_read ? 'Mark unread: ' : 'Mark read: ') + r.name }, r.is_read ? 'Mark unread' : 'Mark read');
      const delBtn = el('button', { class: 'btn btn-danger-ghost btn-sm', type: 'button', 'aria-label': 'Delete message from ' + r.name }, 'Delete');
      viewBtn.addEventListener('click', function () { openDetail(r.id, viewBtn); });
      readBtn.addEventListener('click', function () { setRead(r.id, !r.is_read, readBtn, true); });
      delBtn.addEventListener('click', function () { deleteMessage(r, delBtn); });
      body.append(el('tr', null,
        el('td', { class: 'strong', 'data-label': 'From' }, r.is_read ? null : el('span', { class: 'dot', title: 'Unread' }), r.name),
        el('td', { class: 'clip', 'data-label': 'Subject', title: r.subject || '', text: r.subject || '(No subject)' }),
        el('td', { class: 'clip', 'data-label': 'Email', title: r.email, text: r.email }),
        el('td', { 'data-label': 'Phone', text: r.phone || '-' }),
        el('td', { 'data-label': 'Received', text: UI.formatDate(r.created_at, true) }),
        el('td', { 'data-label': 'Status' }, readBadge(r.is_read)),
        el('td', { class: 'act' }, el('div', { class: 'row-actions' }, viewBtn, readBtn, delBtn))));
    });
    tableWrap.setAttribute('aria-busy', 'false');
    tableWrap.replaceChildren(el('table', { class: 'data' }, el('caption', { class: 'sr-only', text: 'Contact messages' }), head, body));
  }

  function renderPager() {
    const pages = Math.max(1, Math.ceil(state.total / PAGE_SIZE));
    pager.replaceChildren();
    if (state.total <= PAGE_SIZE) return;
    const from = (state.page - 1) * PAGE_SIZE + 1, to = Math.min(state.page * PAGE_SIZE, state.total);
    const prev = el('button', { class: 'btn btn-ghost btn-sm', type: 'button', disabled: state.page <= 1 }, 'Previous');
    const next = el('button', { class: 'btn btn-ghost btn-sm', type: 'button', disabled: state.page >= pages }, 'Next');
    prev.addEventListener('click', function () { state.page--; load(); });
    next.addEventListener('click', function () { state.page++; load(); });
    pager.append(el('span', { text: 'Showing ' + from + '-' + to + ' of ' + state.total + ' (page ' + state.page + ' of ' + pages + ')' }), el('div', { class: 'btns' }, prev, next));
  }

  function clearFilters() {
    state.search = ''; state.status = ''; state.page = 1;
    $('f-search').value = ''; $('f-status').value = '';
    load();
  }

  async function load() {
    const myReq = ++state.req;
    showSkeleton(); pager.replaceChildren(); countText.textContent = 'Loading...';
    let q = db.from('contact_messages').select('id, name, email, phone, subject, is_read, created_at', { count: 'exact' });
    if (state.status) q = q.eq('is_read', state.status === 'read');
    if (state.search) {
      const p = '%' + state.search + '%';
      q = q.or('name.ilike.' + p + ',email.ilike.' + p + ',subject.ilike.' + p + ',message.ilike.' + p);
    }
    q = q.order('created_at', { ascending: false }).range((state.page - 1) * PAGE_SIZE, state.page * PAGE_SIZE - 1);
    const res = await q;
    if (myReq !== state.req) return;
    if (res.error) {
      console.error('[Admin] messages load failed:', res.error);
      countText.textContent = '';
      showState('We could not load messages', UI.friendlyDbError(res.error), 'Try again', load);
      return;
    }
    state.total = res.count || 0;
    if (!res.data.length && state.total > 0 && state.page > 1) { state.page = Math.ceil(state.total / PAGE_SIZE); load(); return; }
    countText.textContent = state.total + (state.total === 1 ? ' message' : ' messages') + (filtersActive() ? ' found' : ' in total');
    if (!res.data.length) {
      if (filtersActive()) showState('No matching messages', 'Try a different search or clear the filters.', 'Clear filters', clearFilters);
      else showState('No messages yet', 'Messages sent through the website contact form will appear here.');
      return;
    }
    renderRows(res.data);
    renderPager();
  }

  // ---------- read / unread ----------
  async function setRead(id, isRead, button, refresh) {
    if (button) button.disabled = true;
    const res = await db.from('contact_messages').update({ is_read: isRead }).eq('id', id).select('id, is_read').maybeSingle();
    if (res.error || !res.data) {
      if (res.error) console.error('[Admin] read status failed:', res.error);
      UI.toast(res.error ? CRUD.saveError(res.error) : 'The change was not saved. You may not have permission.', 'no');
      if (button) button.disabled = false;
      return false;
    }
    if (refresh) { UI.toast(isRead ? 'Marked as read.' : 'Marked as unread.', 'ok'); load(); }
    loadStats();
    return true;
  }

  // ---------- delete ----------
  async function deleteMessage(r, opener, afterClose) {
    const ok = await CRUD.confirmAction({
      title: 'Delete this message?',
      message: 'The message from "' + r.name + '" will be permanently deleted. This cannot be undone.',
      confirmText: 'Delete message'
    });
    if (!ok) { if (opener && document.contains(opener)) opener.focus(); return; }
    const res = await db.from('contact_messages').delete().eq('id', r.id).select('id');
    if (res.error) { console.error('[Admin] message delete failed:', res.error); UI.toast(CRUD.saveError(res.error), 'no'); return; }
    if (!res.data || !res.data.length) { UI.toast('It was not deleted. You may not have permission.', 'no'); return; }
    if (afterClose) afterClose();
    UI.toast('Message deleted.', 'ok');
    load(); loadStats();
  }

  // ---------- details (opening an unread message marks it as read) ----------
  async function openDetail(id, opener) {
    lastFocus = opener || null;
    detailTitle.textContent = 'Message';
    detailBody.replaceChildren(loadingBox('Loading message...'));
    if (!detailDlg.open) detailDlg.showModal();
    const r = await db.from('contact_messages').select('*').eq('id', id).maybeSingle();
    if (r.error || !r.data) {
      if (r.error) console.error('[Admin] message load failed:', r.error);
      detailBody.replaceChildren(failBox('Could not load this message', r.error ? UI.friendlyDbError(r.error) : 'It may have been deleted.'));
      return;
    }
    const m = r.data;
    if (!m.is_read) { const ok = await setRead(m.id, true, null, false); if (ok) { m.is_read = true; load(); } }
    renderDetail(m);
  }

  function renderDetail(m) {
    detailTitle.textContent = m.subject || '(No subject)';
    const row = function (l, v) { return [el('dt', { text: l }), el('dd', null, v)]; };
    const statusEl = readBadge(m.is_read);
    const toggle = el('button', { class: 'btn btn-ghost btn-sm', type: 'button' }, m.is_read ? 'Mark as unread' : 'Mark as read');
    toggle.addEventListener('click', async function () {
      const ok = await setRead(m.id, !m.is_read, toggle, false);
      if (ok) { m.is_read = !m.is_read; renderDetail(m); load(); }
    });
    const reply = el('a', { class: 'btn btn-primary btn-sm', href: 'mailto:' + m.email + '?subject=' + encodeURIComponent('Re: ' + (m.subject || 'Your message to the school')) }, 'Reply by email');
    const del = el('button', { class: 'btn btn-danger-ghost btn-sm', type: 'button' }, 'Delete');
    del.addEventListener('click', function () { deleteMessage(m, del, function () { detailDlg.close(); }); });
    detailBody.replaceChildren(
      el('dl', { class: 'details' },
        row('From', m.name), row('Email', el('a', { href: 'mailto:' + m.email, text: m.email })),
        row('Phone', m.phone ? el('a', { href: 'tel:' + m.phone.replace(/[^+0-9]/g, ''), text: m.phone }) : 'Not provided'),
        row('Received', UI.formatDate(m.created_at, true)), row('Status', statusEl)),
      el('div', { class: 'sec-head', style: 'margin-top:0' }, el('h3', { text: 'Message' })),
      el('div', { class: 'msg-text', text: m.message }),
      el('div', { class: 'actions' }, reply, toggle, del));
  }

  // ---------- dialogs, filters ----------
  $('detail-close').addEventListener('click', function () { detailDlg.close(); });
  detailDlg.addEventListener('click', function (e) { if (e.target === detailDlg) detailDlg.close(); });
  detailDlg.addEventListener('close', function () { if (lastFocus && document.contains(lastFocus)) lastFocus.focus(); });
  $('f-search').addEventListener('input', UI.debounce(function (e) { state.search = UI.cleanSearch(e.target.value); state.page = 1; load(); }, 350));
  $('f-status').addEventListener('change', function (e) { state.status = e.target.value; state.page = 1; load(); });
  $('f-clear').addEventListener('click', clearFilters);
  $('filters').addEventListener('submit', function (e) { e.preventDefault(); });

  loadStats();
  load();
})();
