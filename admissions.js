/* admissions.js | Phase 4 Step 2 - Admissions management
   Lists admission applications (search, filters, pages), shows full details, and lets an admin
   change the status and add notes. Every request is checked by the database (RLS): it only works
   for a logged-in user whose profile role is 'admin'. */
(async function () {
  'use strict';

  const UI = window.AdminUI;
  const session = await UI.initPage();
  if (!session) return;

  const db = window.schoolDb;
  const $ = UI.$, el = UI.el;
  const PAGE_SIZE = 10;
  const STATUSES = [['pending', 'Pending'], ['under_review', 'Under Review'], ['accepted', 'Accepted'], ['rejected', 'Rejected']];
  const statusLabel = function (v) { const f = STATUSES.filter(function (s) { return s[0] === v; })[0]; return f ? f[1] : v; };
  const GENDER = { female: 'Female', male: 'Male', other: 'Other' };

  const state = { page: 1, search: '', status: '', cls: '', sort: 'desc', total: 0, req: 0 };
  const tableWrap = $('table-wrap'), countText = $('count-text'), pager = $('pager');
  const dialog = $('detail-dialog'), dialogBody = $('detail-body');

  function filtersActive() { return !!(state.search || state.status || state.cls); }

  // ---------- list ----------
  function showSkeleton() {
    tableWrap.replaceChildren();
    for (let i = 0; i < 5; i++) tableWrap.append(el('div', { class: 'skeleton skel-row' }));
    tableWrap.setAttribute('aria-busy', 'true');
  }

  function showState(title, text, buttonText, onClick) {
    tableWrap.setAttribute('aria-busy', 'false');
    tableWrap.replaceChildren(el('div', { class: 'state' }, el('h3', { text: title }), el('p', { text: text }),
      buttonText ? el('button', { class: 'btn btn-ghost btn-sm', type: 'button', onclick: null, 'data-act': 'state' }, buttonText) : null));
    const b = tableWrap.querySelector('[data-act="state"]');
    if (b) b.addEventListener('click', onClick);
  }

  function renderRows(rows) {
    const head = el('thead', null, el('tr', null,
      ['Student', 'Class', 'Guardian', 'Phone', 'Email', 'Submitted', 'Status', ''].map(function (h) { return el('th', { scope: 'col', text: h }); })));
    const body = el('tbody');
    rows.forEach(function (r) {
      const viewBtn = el('button', { class: 'btn btn-ghost btn-sm', type: 'button', 'aria-label': 'View details for ' + r.student_name }, 'View');
      viewBtn.addEventListener('click', function () { openDetail(r.id, viewBtn); });
      body.append(el('tr', null,
        el('td', { class: 'strong', 'data-label': 'Student', text: r.student_name }),
        el('td', { 'data-label': 'Class', text: r.applying_class }),
        el('td', { class: 'clip', 'data-label': 'Guardian', text: r.father_name }),
        el('td', { 'data-label': 'Phone', text: r.guardian_phone }),
        el('td', { class: 'clip', 'data-label': 'Email', title: r.email, text: r.email }),
        el('td', { 'data-label': 'Submitted', text: UI.formatDate(r.created_at) }),
        el('td', { 'data-label': 'Status' }, el('span', { class: 'badge ' + r.status, text: statusLabel(r.status) })),
        el('td', { class: 'act' }, viewBtn)));
    });
    tableWrap.setAttribute('aria-busy', 'false');
    tableWrap.replaceChildren(el('table', { class: 'data' }, el('caption', { class: 'sr-only', text: 'Admission applications' }), head, body));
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
    state.search = ''; state.status = ''; state.cls = ''; state.page = 1;
    $('f-search').value = ''; $('f-status').value = ''; $('f-class').value = '';
    load();
  }

  async function load() {
    const myReq = ++state.req;
    showSkeleton(); pager.replaceChildren(); countText.textContent = 'Loading...';

    let q = db.from('admissions')
      .select('id, student_name, applying_class, father_name, guardian_phone, email, status, created_at', { count: 'exact' });
    if (state.status) q = q.eq('status', state.status);
    if (state.cls) q = q.eq('applying_class', state.cls);
    if (state.search) {
      const p = '%' + state.search + '%';
      q = q.or(['student_name', 'father_name', 'email', 'guardian_phone'].map(function (c) { return c + '.ilike.' + p; }).join(','));
    }
    q = q.order('created_at', { ascending: state.sort === 'asc' })
         .range((state.page - 1) * PAGE_SIZE, state.page * PAGE_SIZE - 1);

    const res = await q;
    if (myReq !== state.req) return;                          // a newer request replaced this one

    if (res.error) {
      console.error('[Admin] admissions load failed:', res.error);
      countText.textContent = '';
      showState('We could not load applications', UI.friendlyDbError(res.error), 'Try again', load);
      return;
    }
    state.total = res.count || 0;
    if (!res.data.length && state.total > 0 && state.page > 1) { state.page = Math.ceil(state.total / PAGE_SIZE); load(); return; }

    countText.textContent = state.total + (state.total === 1 ? ' application' : ' applications') + (filtersActive() ? ' found' : ' in total');
    if (!res.data.length) {
      if (filtersActive()) showState('No matching applications', 'Try a different search or clear the filters.', 'Clear filters', clearFilters);
      else showState('No applications yet', 'New applications from the website will appear here.');
      return;
    }
    renderRows(res.data);
    renderPager();
  }

  // ---------- details dialog ----------
  let openFrom = null;
  async function openDetail(id, opener) {
    openFrom = opener || null;
    dialogBody.replaceChildren(el('div', { class: 'state' }, el('div', { class: 'spin', 'aria-hidden': 'true' }), el('p', { text: 'Loading details...' })));
    $('detail-title').textContent = 'Application details';
    if (!dialog.open) dialog.showModal();

    const { data, error } = await db.from('admissions').select('*').eq('id', id).maybeSingle();
    if (error || !data) {
      if (error) console.error('[Admin] admission detail failed:', error);
      dialogBody.replaceChildren(el('div', { class: 'state' }, el('h3', { text: 'Could not load this application' }),
        el('p', { text: error ? UI.friendlyDbError(error) : 'It may have been removed.' })));
      return;
    }

    let reviewer = '';
    if (data.reviewed_by) {
      const r = await db.from('profiles').select('full_name, email').eq('id', data.reviewed_by).maybeSingle();
      if (r.data) reviewer = (r.data.full_name || '').trim() || r.data.email || '';
    }
    renderDetail(data, reviewer);
  }

  function row(label, value, cls, id) { return [el('dt', { text: label }), el('dd', { class: cls || null, id: id || null }, value)]; }

  function renderDetail(a, reviewer) {
    $('detail-title').textContent = a.student_name;
    const phoneLink = el('a', { href: 'tel:' + a.guardian_phone.replace(/[^+0-9]/g, ''), text: a.guardian_phone });
    const mailLink = el('a', { href: 'mailto:' + a.email, text: a.email });
    const list = el('dl', { class: 'details' },
      row('Status', el('span', { class: 'badge ' + a.status, id: 'detail-badge', text: statusLabel(a.status) })),
      row('Applying class', a.applying_class), row('Date of birth', UI.formatDateOnly(a.date_of_birth)),
      row('Gender', GENDER[a.gender] || a.gender), row("Father's name", a.father_name),
      row('Guardian phone', phoneLink), row('Email', mailLink), row('Address', a.address, 'pre'),
      row('Previous school', a.previous_school || 'Not provided'),
      row('Additional information', a.additional_info || 'None', 'pre'),
      row('Submitted', UI.formatDate(a.created_at, true)),
      row('Reviewed', a.reviewed_at ? UI.formatDate(a.reviewed_at, true) + (reviewer ? ' by ' + reviewer : '') : 'Not reviewed yet', null, 'detail-reviewed'));

    // status + notes form
    const select = el('select', { id: 'edit-status', name: 'status' },
      STATUSES.map(function (s) { return el('option', { value: s[0], selected: s[0] === a.status }, s[1]); }));
    const notes = el('textarea', { id: 'edit-notes', name: 'admin_notes', maxlength: '2000' });
    notes.value = a.admin_notes || '';
    const saveBtn = el('button', { class: 'btn btn-primary btn-sm', type: 'submit' }, 'Save changes');
    const msg = el('div', { class: 'alert', role: 'alert', hidden: true });
    const form = el('form', { novalidate: true },
      el('div', { class: 'field' }, el('label', { for: 'edit-status', text: 'Application status' }), select),
      el('div', { class: 'field' }, el('label', { for: 'edit-notes', text: 'Internal notes (not visible to the family)' }), notes),
      msg, el('div', { class: 'actions' }, saveBtn));

    let saving = false;
    form.addEventListener('submit', async function (e) {
      e.preventDefault();
      if (saving) return;
      msg.hidden = true;
      if (!STATUSES.some(function (s) { return s[0] === select.value; })) { msg.className = 'alert no'; msg.textContent = 'Choose a valid status.'; msg.hidden = false; return; }
      if (notes.value.length > 2000) { msg.className = 'alert no'; msg.textContent = 'Notes must be 2000 characters or fewer.'; msg.hidden = false; return; }
      saving = true; saveBtn.disabled = true;
      saveBtn.replaceChildren(el('span', { class: 'spinner', 'aria-hidden': 'true' }), 'Saving...');

      // Only status and admin_notes can be changed (database column permissions). The reviewer and
      // review time are filled in by a database trigger, so they cannot be faked from the browser.
      const upd = await db.from('admissions')
        .update({ status: select.value, admin_notes: notes.value.trim() || null })
        .eq('id', a.id)
        .select('status, admin_notes, reviewed_by, reviewed_at')
        .maybeSingle();

      saving = false; saveBtn.disabled = false; saveBtn.textContent = 'Save changes';
      if (upd.error || !upd.data) {
        // No error but no row = the database refused silently (RLS). Treat it as a failure.
        if (upd.error) console.error('[Admin] admission update failed:', upd.error);
        msg.className = 'alert no';
        msg.textContent = upd.error ? UI.friendlyDbError(upd.error) : 'The change was not saved. You may not have permission.';
        msg.hidden = false;
        return;
      }
      $('detail-badge').className = 'badge ' + upd.data.status;
      $('detail-badge').textContent = statusLabel(upd.data.status);
      if (upd.data.reviewed_at) {                             // reviewer + time were just set by the database trigger
        const me = (session.profile.full_name || '').trim() || session.profile.email || '';
        $('detail-reviewed').textContent = UI.formatDate(upd.data.reviewed_at, true) + (upd.data.reviewed_by === session.user.id && me ? ' by ' + me : '');
      }
      UI.toast('Application updated.', 'ok');
      load();                                                 // refresh the list in the background
    });

    dialogBody.replaceChildren(list, el('hr'), el('h3', { text: 'Review' }), form);
  }

  function closeDialog() { if (dialog.open) dialog.close(); }
  $('detail-close').addEventListener('click', closeDialog);
  dialog.addEventListener('click', function (e) { if (e.target === dialog) closeDialog(); });   // click on the dark backdrop
  dialog.addEventListener('close', function () { if (openFrom && document.contains(openFrom)) openFrom.focus(); });

  // ---------- filters ----------
  $('f-search').addEventListener('input', UI.debounce(function (e) { state.search = UI.cleanSearch(e.target.value); state.page = 1; load(); }, 350));
  $('f-status').addEventListener('change', function (e) { state.status = e.target.value; state.page = 1; load(); });
  $('f-class').addEventListener('change', function (e) { state.cls = e.target.value; state.page = 1; load(); });
  $('f-sort').addEventListener('change', function (e) { state.sort = e.target.value; state.page = 1; load(); });
  $('f-clear').addEventListener('click', clearFilters);
  $('filters').addEventListener('submit', function (e) { e.preventDefault(); });

  load();
})();