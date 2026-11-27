/* news.js | Phase 5A - News & Events management (admin)
   Create / edit / delete, publish / unpublish / draft, search, filter by type and status,
   featured image upload. Every request is checked by the database (RLS): admins only.
   Visitors only ever see rows where is_published = true. */
(async function () {
  'use strict';

  const UI = window.AdminUI, CRUD = window.AdminCrud, MEDIA = window.AdminMedia;
  const session = await UI.initPage();
  if (!session) return;

  const db = window.schoolDb;
  const $ = UI.$, el = UI.el;
  const PAGE_SIZE = 10;
  const TYPES = [['news', 'News'], ['event', 'Event']];
  const typeLabel = function (v) { return v === 'event' ? 'Event' : 'News'; };

  const state = { page: 1, search: '', type: '', status: '', total: 0, req: 0 };
  const tableWrap = $('table-wrap'), countText = $('count-text'), pager = $('pager');
  const formDlg = $('form-dialog'), formBody = $('form-body'), formTitle = $('form-title');
  const detailDlg = $('detail-dialog'), detailBody = $('detail-body'), detailTitle = $('detail-title');
  let lastFocus = null;

  const loadingBox = function (text) { return el('div', { class: 'state' }, el('div', { class: 'spin', 'aria-hidden': 'true' }), el('p', { text: text })); };
  const failBox = function (title, text) { return el('div', { class: 'state' }, el('h3', { text: title }), el('p', { text: text })); };
  const statusBadge = function (pub) { return el('span', { class: 'badge ' + (pub ? 'accepted' : 'read'), text: pub ? 'Published' : 'Draft' }); };
  const typeBadge = function (t) { return el('span', { class: 'badge ' + (t === 'event' ? 'under_review' : 'pending'), text: typeLabel(t) }); };
  function filtersActive() { return !!(state.search || state.type || state.status); }
  function timeText(t) { return t ? String(t).slice(0, 5) : ''; }
  function eventSummary(r) {
    if (r.type !== 'event') return '-';
    const bits = [r.event_date ? UI.formatDateOnly(r.event_date) : '', timeText(r.event_time), r.event_location || ''].filter(Boolean);
    return bits.join(' · ') || '-';
  }
  function toLocalInput(iso) {                              // ISO string -> value for <input type="datetime-local">
    if (!iso) return '';
    const d = new Date(iso);
    if (isNaN(d.getTime())) return '';
    const p = function (n) { return String(n).padStart(2, '0'); };
    return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()) + 'T' + p(d.getHours()) + ':' + p(d.getMinutes());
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
      ['Title', 'Type', 'Status', 'Published', 'Event details', 'Actions'].map(function (h) { return el('th', { scope: 'col', text: h }); })));
    const body = el('tbody');
    rows.forEach(function (r) {
      const viewBtn = el('button', { class: 'btn btn-ghost btn-sm', type: 'button', 'aria-label': 'View ' + r.title }, 'View');
      const editBtn = el('button', { class: 'btn btn-ghost btn-sm', type: 'button', 'aria-label': 'Edit ' + r.title }, 'Edit');
      const pubBtn = el('button', { class: 'btn btn-ghost btn-sm', type: 'button', 'aria-label': (r.is_published ? 'Unpublish ' : 'Publish ') + r.title }, r.is_published ? 'Unpublish' : 'Publish');
      const delBtn = el('button', { class: 'btn btn-danger-ghost btn-sm', type: 'button', 'aria-label': 'Delete ' + r.title }, 'Delete');
      viewBtn.addEventListener('click', function () { openDetail(r.id, viewBtn); });
      editBtn.addEventListener('click', function () { openForm(r.id, editBtn); });
      pubBtn.addEventListener('click', function () { togglePublish(r, pubBtn); });
      delBtn.addEventListener('click', function () { deleteItem(r, delBtn); });
      body.append(el('tr', null,
        el('td', { class: 'strong', 'data-label': 'Title' }, r.title, r.category ? el('div', { class: 'meta', style: 'font-weight:400;color:var(--grey);font-size:.82rem', text: r.category }) : null),
        el('td', { 'data-label': 'Type' }, typeBadge(r.type)),
        el('td', { 'data-label': 'Status' }, statusBadge(r.is_published)),
        el('td', { 'data-label': 'Published', text: r.published_at ? UI.formatDate(r.published_at) : '-' }),
        el('td', { class: 'clip', 'data-label': 'Event details', title: eventSummary(r), text: eventSummary(r) }),
        el('td', { class: 'act' }, el('div', { class: 'row-actions' }, viewBtn, editBtn, pubBtn, delBtn))));
    });
    tableWrap.setAttribute('aria-busy', 'false');
    tableWrap.replaceChildren(el('table', { class: 'data' }, el('caption', { class: 'sr-only', text: 'News and events' }), head, body));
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
    state.search = ''; state.type = ''; state.status = ''; state.page = 1;
    $('f-search').value = ''; $('f-type').value = ''; $('f-status').value = '';
    load();
  }

  async function load() {
    const myReq = ++state.req;
    showSkeleton(); pager.replaceChildren(); countText.textContent = 'Loading...';

    let q = db.from('news')
      .select('id, title, type, category, is_published, published_at, event_date, event_time, event_location, featured_image_path, created_at', { count: 'exact' });
    if (state.type) q = q.eq('type', state.type);
    if (state.status) q = q.eq('is_published', state.status === 'published');
    if (state.search) q = q.ilike('title', '%' + state.search + '%');
    q = q.order('created_at', { ascending: false }).range((state.page - 1) * PAGE_SIZE, state.page * PAGE_SIZE - 1);

    const res = await q;
    if (myReq !== state.req) return;
    if (res.error) {
      console.error('[Admin] news load failed:', res.error);
      countText.textContent = '';
      showState('We could not load news and events', UI.friendlyDbError(res.error), 'Try again', load);
      return;
    }
    state.total = res.count || 0;
    if (!res.data.length && state.total > 0 && state.page > 1) { state.page = Math.ceil(state.total / PAGE_SIZE); load(); return; }
    countText.textContent = state.total + (state.total === 1 ? ' item' : ' items') + (filtersActive() ? ' found' : ' in total');
    if (!res.data.length) {
      if (filtersActive()) showState('No matching items', 'Try a different search or clear the filters.', 'Clear filters', clearFilters);
      else showState('Nothing here yet', 'Click "Add news or event" to publish your first post.', 'Add news or event', function () { openForm(null, null); });
      return;
    }
    renderRows(res.data);
    renderPager();
  }

  // ---------- publish / unpublish ----------
  async function togglePublish(r, button) {
    button.disabled = true;
    const res = await db.from('news').update({ is_published: !r.is_published }).eq('id', r.id).select('id, is_published').maybeSingle();
    if (res.error || !res.data) {
      if (res.error) console.error('[Admin] publish toggle failed:', res.error);
      UI.toast(res.error ? CRUD.saveError(res.error) : 'The change was not saved. You may not have permission.', 'no');
      button.disabled = false;
      return;
    }
    UI.toast(res.data.is_published ? 'Published. Visitors can now see it.' : 'Unpublished. It is now a draft.', 'ok');
    load();
  }

  // ---------- add / edit form ----------
  async function openForm(id, opener) {
    lastFocus = opener || null;
    formTitle.textContent = id ? 'Edit news or event' : 'Add news or event';
    formBody.replaceChildren(id ? loadingBox('Loading...') : el('span'));
    if (!formDlg.open) formDlg.showModal();
    let item = null;
    if (id) {
      const r = await db.from('news').select('*').eq('id', id).maybeSingle();
      if (r.error || !r.data) {
        if (r.error) console.error('[Admin] news load failed:', r.error);
        formBody.replaceChildren(failBox('Could not load this item', r.error ? UI.friendlyDbError(r.error) : 'It may have been deleted.'));
        return;
      }
      item = r.data;
    }
    renderForm(item);
  }

  function renderForm(n) {
    const v = n || { type: 'news', is_published: false };
    const F = {
      title:  CRUD.field({ id: 'n-title', label: 'Title', required: true, maxlength: 200, value: v.title, full: true }),
      type:   CRUD.field({ id: 'n-type', label: 'Type', required: true, type: 'select', value: v.type, options: TYPES }),
      cat:    CRUD.field({ id: 'n-cat', label: 'Category (optional)', maxlength: 60, value: v.category, help: 'For example "Sports" or "Exams".' }),
      status: CRUD.field({ id: 'n-status', label: 'Status', required: true, type: 'select', value: v.is_published ? 'published' : 'draft', options: [['draft', 'Draft (hidden from visitors)'], ['published', 'Published (visible to visitors)']] }),
      pubdate: CRUD.field({ id: 'n-pubdate', label: 'Publication date (optional)', type: 'datetime-local', value: toLocalInput(v.published_at), help: 'Leave empty to use the moment it is published.' }),
      edate:  CRUD.field({ id: 'n-edate', label: 'Event date', required: true, type: 'date', value: v.event_date }),
      etime:  CRUD.field({ id: 'n-etime', label: 'Event time (optional)', type: 'time', value: v.event_time ? String(v.event_time).slice(0, 5) : '' }),
      eloc:   CRUD.field({ id: 'n-eloc', label: 'Event location (optional)', maxlength: 200, value: v.event_location, full: true }),
      body:   CRUD.field({ id: 'n-body', label: 'Content', required: true, type: 'textarea', rows: 8, maxlength: 10000, value: v.description, full: true, help: 'Line breaks are kept on the website.' })
    };
    const picker = MEDIA.imagePicker({ id: 'n-image', label: 'Featured image (optional)', currentPath: v.featured_image_path, help: 'JPG, PNG, WebP or GIF, up to 5 MB.' });
    const eventFields = [F.edate.wrap, F.etime.wrap, F.eloc.wrap];
    const syncType = function () { const ev = F.type.input.value === 'event'; eventFields.forEach(function (w) { w.hidden = !ev; }); };
    F.type.input.addEventListener('change', syncType); syncType();

    const msg = el('div', { class: 'alert', role: 'alert', hidden: true });
    const saveBtn = el('button', { class: 'btn btn-primary', type: 'submit' }, n ? 'Save changes' : 'Save');
    const cancelBtn = el('button', { class: 'btn btn-ghost', type: 'button' }, 'Cancel');
    cancelBtn.addEventListener('click', function () { formDlg.close(); });
    const grid = el('div', { class: 'form-grid' });
    ['title', 'type', 'cat', 'status', 'pubdate', 'edate', 'etime', 'eloc', 'body'].forEach(function (k) { grid.append(F[k].wrap); });
    grid.append(picker.wrap);
    const form = el('form', { novalidate: true }, grid, msg, el('div', { class: 'actions' }, saveBtn, cancelBtn));

    function validate() {
      let ok = true;
      const fail = function (k, t) { F[k].setError(t); ok = false; };
      Object.keys(F).forEach(function (k) { F[k].setError(''); });
      picker.setError('');
      const title = F.title.input.value.trim();
      if (title.length < 3) fail('title', 'Enter a title (at least 3 characters).'); else if (title.length > 200) fail('title', 'Use 200 characters or fewer.');
      if (!TYPES.some(function (t) { return t[0] === F.type.input.value; })) fail('type', 'Choose News or Event.');
      if (F.cat.input.value.trim().length > 60) fail('cat', 'Use 60 characters or fewer.');
      const body = F.body.input.value.trim();
      if (!body) fail('body', 'Content is required.'); else if (body.length > 10000) fail('body', 'Use 10000 characters or fewer.');
      if (F.pubdate.input.value && isNaN(new Date(F.pubdate.input.value).getTime())) fail('pubdate', 'Enter a valid date and time.');
      if (F.type.input.value === 'event') {
        if (!F.edate.input.value) fail('edate', 'Event date is required for events.');
        if (F.eloc.input.value.trim().length > 200) fail('eloc', 'Use 200 characters or fewer.');
      }
      const file = picker.getFile();
      if (file) { const p = MEDIA.validate(file); if (p) { picker.setError(p); ok = false; } }
      return ok;
    }

    let saving = false;
    form.addEventListener('submit', async function (e) {
      e.preventDefault();
      if (saving) return;
      msg.hidden = true;
      if (!validate()) { const bad = form.querySelector('.bad'); if (bad) bad.focus(); return; }

      const isEvent = F.type.input.value === 'event';
      const payload = {
        title: F.title.input.value.trim(), description: F.body.input.value.trim(), type: F.type.input.value,
        category: F.cat.input.value.trim() || null, is_published: F.status.input.value === 'published',
        event_date: isEvent ? F.edate.input.value : null,
        event_time: isEvent && F.etime.input.value ? F.etime.input.value : null,
        event_location: isEvent ? (F.eloc.input.value.trim() || null) : null
      };
      if (F.pubdate.input.value) payload.published_at = new Date(F.pubdate.input.value).toISOString();   // otherwise the database fills it in on first publish

      saving = true; saveBtn.disabled = true;
      saveBtn.replaceChildren(el('span', { class: 'spinner', 'aria-hidden': 'true' }), 'Saving...');
      const done = function () { saving = false; saveBtn.disabled = false; saveBtn.textContent = n ? 'Save changes' : 'Save'; };
      const fail = function (t) { msg.className = 'alert no'; msg.textContent = t; msg.hidden = false; };

      // 1) image first (if a new one was chosen)
      const file = picker.getFile();
      let newPath = null;
      if (file) {
        const up = await MEDIA.upload(file, 'news');
        if (up.error) { done(); console.error('[Admin] image upload failed:', up.error); fail('The image could not be uploaded: ' + UI.friendlyDbError(up.error)); return; }
        newPath = up.path; payload.featured_image_path = newPath;
      } else if (picker.removeRequested()) {
        payload.featured_image_path = null;
      }

      // 2) the record
      const res = await (n ? db.from('news').update(payload).eq('id', n.id) : db.from('news').insert(payload)).select('id').maybeSingle();
      if (res.error || !res.data) {
        if (newPath) await MEDIA.remove(newPath);          // do not leave an unused file behind
        done();
        if (res.error) console.error('[Admin] news save failed:', res.error);
        fail(res.error ? CRUD.saveError(res.error) : 'It was not saved. You may not have permission.');
        return;
      }

      // 3) tidy up the replaced / removed image
      if (n && n.featured_image_path && (newPath || picker.removeRequested())) await MEDIA.remove(n.featured_image_path);

      done();
      formDlg.close();
      UI.toast(n ? 'Changes saved.' : (payload.is_published ? 'Published.' : 'Saved as a draft.'), 'ok');
      load();
    });

    formBody.replaceChildren(form);
    F.title.input.focus();
  }

  // ---------- delete ----------
  async function deleteItem(r, opener) {
    const ok = await CRUD.confirmAction({
      title: 'Delete this ' + typeLabel(r.type).toLowerCase() + '?',
      message: '"' + r.title + '" will be permanently deleted. This cannot be undone.',
      detail: r.is_published ? 'It is published, so it will disappear from the public website. Its featured image will also be removed.' : 'Its featured image will also be removed.',
      confirmText: 'Delete'
    });
    if (!ok) { if (opener && document.contains(opener)) opener.focus(); return; }
    const res = await db.from('news').delete().eq('id', r.id).select('id');
    if (res.error) { console.error('[Admin] news delete failed:', res.error); UI.toast(CRUD.saveError(res.error), 'no'); return; }
    if (!res.data || !res.data.length) { UI.toast('It was not deleted. You may not have permission.', 'no'); return; }
    if (r.featured_image_path) { const rm = await MEDIA.remove(r.featured_image_path); if (rm.error) console.error('[Admin] image cleanup failed:', rm.error); }
    UI.toast('Deleted.', 'ok');
    load();
  }

  // ---------- details ----------
  async function openDetail(id, opener) {
    lastFocus = opener || null;
    detailTitle.textContent = 'Details';
    detailBody.replaceChildren(loadingBox('Loading details...'));
    if (!detailDlg.open) detailDlg.showModal();
    const r = await db.from('news').select('*').eq('id', id).maybeSingle();
    if (r.error || !r.data) {
      if (r.error) console.error('[Admin] news details failed:', r.error);
      detailBody.replaceChildren(failBox('Could not load this item', r.error ? UI.friendlyDbError(r.error) : 'It may have been deleted.'));
      return;
    }
    const n = r.data;
    detailTitle.textContent = n.title;
    const row = function (l, v, cls) { return [el('dt', { text: l }), el('dd', { class: cls || null }, v)]; };
    const rows = [row('Type', typeBadge(n.type)), row('Status', statusBadge(n.is_published)), row('Category', n.category || '-'),
      row('Publication date', n.published_at ? UI.formatDate(n.published_at, true) : 'Not published yet')];
    if (n.type === 'event') {
      rows.push(row('Event date', n.event_date ? UI.formatDateOnly(n.event_date) : '-'), row('Event time', timeText(n.event_time) || 'Not set'), row('Location', n.event_location || 'Not set'));
    }
    rows.push(row('Created', UI.formatDate(n.created_at, true)), row('Last updated', UI.formatDate(n.updated_at, true)), row('Content', n.description, 'pre'));
    const parts = [];
    if (n.featured_image_path) parts.push(el('img', { class: 'img-preview', src: MEDIA.url(n.featured_image_path), alt: 'Featured image', style: 'margin:0 0 1rem' }));
    parts.push(el.apply(null, ['dl', { class: 'details' }].concat(rows)));       // each row is a [dt, dd] pair
    if (n.is_published) parts.push(el('a', { class: 'btn btn-ghost btn-sm', href: '../news-detail.html?id=' + encodeURIComponent(n.id), target: '_blank', rel: 'noopener' }, 'View on the website'));
    detailBody.replaceChildren.apply(detailBody, parts);
  }

  // ---------- dialogs, filters, buttons ----------
  function wireDialog(dlg, closeBtn) {
    closeBtn.addEventListener('click', function () { dlg.close(); });
    dlg.addEventListener('click', function (e) { if (e.target === dlg) dlg.close(); });
    dlg.addEventListener('close', function () { if (lastFocus && document.contains(lastFocus)) lastFocus.focus(); });
  }
  wireDialog(formDlg, $('form-close'));
  wireDialog(detailDlg, $('detail-close'));
  $('add-btn').addEventListener('click', function (e) { openForm(null, e.currentTarget); });
  $('f-search').addEventListener('input', UI.debounce(function (e) { state.search = UI.cleanSearch(e.target.value); state.page = 1; load(); }, 350));
  $('f-type').addEventListener('change', function (e) { state.type = e.target.value; state.page = 1; load(); });
  $('f-status').addEventListener('change', function (e) { state.status = e.target.value; state.page = 1; load(); });
  $('f-clear').addEventListener('click', clearFilters);
  $('filters').addEventListener('submit', function (e) { e.preventDefault(); });

  load();
})();
