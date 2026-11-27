/* teachers.js | Phase 4 Step 3C - Teachers management
   Public profile data lives in "teachers"; private contact details live in "teacher_private"
   (a separate table that visitors can never read). Add, edit, delete (with confirmation), search,
   filter and view details. Every request is checked by the database (RLS): admins only. */
(async function () {
  'use strict';

  const UI = window.AdminUI, CRUD = window.AdminCrud;
  const session = await UI.initPage();
  if (!session) return;

  const db = window.schoolDb;
  const $ = UI.$, el = UI.el;
  const PAGE_SIZE = 10;
  const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  const PHONE_RE = /^[+0-9()\s-]{7,20}$/;

  const state = { page: 1, search: '', cls: '', vis: '', total: 0, req: 0 };
  let classOptions = [];                                   // [id, label] pairs for dropdowns
  const tableWrap = $('table-wrap'), countText = $('count-text'), pager = $('pager');
  const formDlg = $('form-dialog'), formBody = $('form-body'), formTitle = $('form-title');
  const detailDlg = $('detail-dialog'), detailBody = $('detail-body'), detailTitle = $('detail-title');
  let lastFocus = null;

  const loadingBox = function (text) { return el('div', { class: 'state' }, el('div', { class: 'spin', 'aria-hidden': 'true' }), el('p', { text: text })); };
  const failBox = function (title, text) { return el('div', { class: 'state' }, el('h3', { text: title }), el('p', { text: text })); };
  const className = function (c) { return c ? c.name + (c.section ? ' (' + c.section + ')' : '') : ''; };
  const todayText = (function () { const d = new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); })();
  function filtersActive() { return !!(state.search || state.cls || state.vis); }

  // ---------- classes for the dropdowns ----------
  async function loadClassOptions() {
    const r = await db.from('classes').select('id, name, section').order('display_order', { ascending: true }).order('name', { ascending: true }).limit(500);
    if (r.error) { console.error('[Admin] could not load classes:', r.error); return; }
    classOptions = (r.data || []).map(function (c) { return [c.id, className(c)]; });
    const sel = $('f-class');
    classOptions.forEach(function (o) { sel.append(el('option', { value: o[0] }, o[1])); });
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
      ['Teacher', 'Designation', 'Subject', 'Class', 'Website', 'Actions'].map(function (h) { return el('th', { scope: 'col', text: h }); })));
    const body = el('tbody');
    rows.forEach(function (r) {
      const viewBtn = el('button', { class: 'btn btn-ghost btn-sm', type: 'button', 'aria-label': 'View ' + r.full_name }, 'View');
      const editBtn = el('button', { class: 'btn btn-ghost btn-sm', type: 'button', 'aria-label': 'Edit ' + r.full_name }, 'Edit');
      const delBtn = el('button', { class: 'btn btn-danger-ghost btn-sm', type: 'button', 'aria-label': 'Delete ' + r.full_name }, 'Delete');
      viewBtn.addEventListener('click', function () { openDetail(r.id, viewBtn); });
      editBtn.addEventListener('click', function () { openForm(r.id, editBtn); });
      delBtn.addEventListener('click', function () { deleteTeacher(r, delBtn); });
      body.append(el('tr', null,
        el('td', { class: 'strong', 'data-label': 'Teacher', text: r.full_name }),
        el('td', { class: 'clip', 'data-label': 'Designation', text: r.designation || '-' }),
        el('td', { class: 'clip', 'data-label': 'Subject', text: r.subject || '-' }),
        el('td', { 'data-label': 'Class', text: className(r.classes) || 'Not assigned' }),
        el('td', { 'data-label': 'Website' }, el('span', { class: 'badge ' + (r.is_public ? 'accepted' : 'read'), text: r.is_public ? 'Visible' : 'Hidden' })),
        el('td', { class: 'act' }, el('div', { class: 'row-actions' }, viewBtn, editBtn, delBtn))));
    });
    tableWrap.setAttribute('aria-busy', 'false');
    tableWrap.replaceChildren(el('table', { class: 'data' }, el('caption', { class: 'sr-only', text: 'Teachers' }), head, body));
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
    state.search = ''; state.cls = ''; state.vis = ''; state.page = 1;
    $('f-search').value = ''; $('f-class').value = ''; $('f-vis').value = '';
    load();
  }

  async function load() {
    const myReq = ++state.req;
    showSkeleton(); pager.replaceChildren(); countText.textContent = 'Loading...';

    let q = db.from('teachers')
      .select('id, full_name, designation, subject, is_public, class_id, classes(name, section)', { count: 'exact' });
    if (state.cls === 'none') q = q.is('class_id', null);
    else if (state.cls) q = q.eq('class_id', state.cls);
    if (state.vis) q = q.eq('is_public', state.vis === 'public');
    if (state.search) {
      const p = '%' + state.search + '%';
      q = q.or('full_name.ilike.' + p + ',subject.ilike.' + p + ',designation.ilike.' + p);
    }
    q = q.order('display_order', { ascending: true }).order('full_name', { ascending: true })
         .range((state.page - 1) * PAGE_SIZE, state.page * PAGE_SIZE - 1);

    const res = await q;
    if (myReq !== state.req) return;

    if (res.error) {
      console.error('[Admin] teachers load failed:', res.error);
      countText.textContent = '';
      showState('We could not load teachers', UI.friendlyDbError(res.error), 'Try again', load);
      return;
    }
    state.total = res.count || 0;
    if (!res.data.length && state.total > 0 && state.page > 1) { state.page = Math.ceil(state.total / PAGE_SIZE); load(); return; }

    countText.textContent = state.total + (state.total === 1 ? ' teacher' : ' teachers') + (filtersActive() ? ' found' : ' in total');
    if (!res.data.length) {
      if (filtersActive()) showState('No matching teachers', 'Try a different search or clear the filters.', 'Clear filters', clearFilters);
      else showState('No teachers yet', 'Click "Add teacher" to add your first teacher.', 'Add teacher', function () { openForm(null, null); });
      return;
    }
    renderRows(res.data);
    renderPager();
  }

  // ---------- add / edit form ----------
  async function openForm(id, opener) {
    lastFocus = opener || null;
    formTitle.textContent = id ? 'Edit teacher' : 'Add teacher';
    formBody.replaceChildren(id ? loadingBox('Loading teacher...') : el('span'));
    if (!formDlg.open) formDlg.showModal();

    let teacher = null, priv = null;
    if (id) {
      const out = await Promise.all([
        db.from('teachers').select('*').eq('id', id).maybeSingle(),
        db.from('teacher_private').select('*').eq('teacher_id', id).maybeSingle()
      ]);
      const err = out[0].error || out[1].error;
      if (err || !out[0].data) {
        if (err) console.error('[Admin] teacher load failed:', err);
        formBody.replaceChildren(failBox('Could not load this teacher', err ? UI.friendlyDbError(err) : 'The teacher may have been deleted.'));
        return;
      }
      teacher = out[0].data; priv = out[1].data;
    }
    renderForm(teacher, priv);
  }

  function sectionTitle(text, note) {
    return el('div', { class: 'full', style: 'margin:.9rem 0 .5rem' }, el('h3', { style: 'font-size:1.02rem;margin:0', text: text }), el('div', { class: 'help', text: note }));
  }

  function renderForm(t, p) {
    const v = t || { is_public: true, display_order: 0 }, pv = p || {};
    const F = {
      name:  CRUD.field({ id: 't-name', label: 'Full name', required: true, maxlength: 120, value: v.full_name, full: true }),
      desig: CRUD.field({ id: 't-desig', label: 'Designation', maxlength: 120, value: v.designation, help: 'For example "Senior Teacher" or "Head of Science".' }),
      subj:  CRUD.field({ id: 't-subj', label: 'Subject', maxlength: 120, value: v.subject }),
      cls:   CRUD.field({ id: 't-class', label: 'Class', type: 'select', value: v.class_id || '', options: [['', 'Not assigned']].concat(classOptions) }),
      order: CRUD.field({ id: 't-order', label: 'Display order', type: 'number', min: 0, max: 9999, value: v.display_order, help: 'Lower numbers appear first on the Faculty page.' }),
      pub:   CRUD.field({ id: 't-pub', label: 'Show this teacher on the public Faculty page', type: 'checkbox', value: v.is_public, full: true }),
      bio:   CRUD.field({ id: 't-bio', label: 'Short biography', type: 'textarea', maxlength: 2000, value: v.bio, full: true }),
      email: CRUD.field({ id: 't-email', label: 'Email', type: 'email', maxlength: 254, value: pv.email }),
      phone: CRUD.field({ id: 't-phone', label: 'Phone', type: 'tel', maxlength: 20, value: pv.phone }),
      join:  CRUD.field({ id: 't-join', label: 'Joining date', type: 'date', min: '1950-01-01', max: todayText, value: pv.joining_date }),
      addr:  CRUD.field({ id: 't-addr', label: 'Address', maxlength: 500, value: pv.address })
    };
    const msg = el('div', { class: 'alert', role: 'alert', hidden: true });
    const saveBtn = el('button', { class: 'btn btn-primary', type: 'submit' }, t ? 'Save changes' : 'Add teacher');
    const cancelBtn = el('button', { class: 'btn btn-ghost', type: 'button' }, 'Cancel');
    cancelBtn.addEventListener('click', function () { formDlg.close(); });

    const grid = el('div', { class: 'form-grid' });
    grid.append(sectionTitle('Public profile', 'Shown on the Faculty page when "Show this teacher" is ticked.'));
    ['name', 'desig', 'subj', 'cls', 'order', 'pub', 'bio'].forEach(function (k) { grid.append(F[k].wrap); });
    grid.append(sectionTitle('Private details', 'Visible to admins only. Never shown on the public website.'));
    ['email', 'phone', 'join', 'addr'].forEach(function (k) { grid.append(F[k].wrap); });
    const form = el('form', { novalidate: true }, grid, msg, el('div', { class: 'actions' }, saveBtn, cancelBtn));

    function validate() {
      let ok = true;
      const fail = function (key, text) { F[key].setError(text); ok = false; };
      Object.keys(F).forEach(function (k) { F[k].setError(''); });
      const name = F.name.input.value.trim();
      if (name.length < 2) fail('name', 'Enter the full name (at least 2 characters).'); else if (name.length > 120) fail('name', 'Use 120 characters or fewer.');
      if (F.desig.input.value.trim().length > 120) fail('desig', 'Use 120 characters or fewer.');
      if (F.subj.input.value.trim().length > 120) fail('subj', 'Use 120 characters or fewer.');
      if (F.cls.input.value && !classOptions.some(function (o) { return o[0] === F.cls.input.value; })) fail('cls', 'Choose a class from the list.');
      const order = F.order.input.value.trim();
      if (order && (!/^\d+$/.test(order) || +order > 9999)) fail('order', 'Enter a whole number from 0 to 9999.');
      if (F.bio.input.value.length > 2000) fail('bio', 'Use 2000 characters or fewer.');
      const email = F.email.input.value.trim();
      if (email && (!EMAIL_RE.test(email) || email.length > 254)) fail('email', 'Enter a valid email address.');
      const phone = F.phone.input.value.trim();
      if (phone && !PHONE_RE.test(phone)) fail('phone', 'Enter a valid phone number (7 to 20 characters: digits, + ( ) - and spaces).');
      const join = F.join.input.value;
      if (join && (join > todayText || join < '1950-01-01')) fail('join', 'Enter a valid joining date that is not in the future.');
      if (F.addr.input.value.trim().length > 500) fail('addr', 'Use 500 characters or fewer.');
      return ok;
    }

    let saving = false;
    form.addEventListener('submit', async function (e) {
      e.preventDefault();
      if (saving) return;
      msg.hidden = true;
      if (!validate()) { const bad = form.querySelector('.bad'); if (bad) bad.focus(); return; }

      const pub = {
        full_name: F.name.input.value.trim(), designation: F.desig.input.value.trim() || null, subject: F.subj.input.value.trim() || null,
        bio: F.bio.input.value.trim() || null, class_id: F.cls.input.value || null,
        display_order: F.order.input.value.trim() ? +F.order.input.value.trim() : 0, is_public: F.pub.input.checked
      };
      const priv = {
        email: F.email.input.value.trim() || null, phone: F.phone.input.value.trim() || null,
        address: F.addr.input.value.trim() || null, joining_date: F.join.input.value || null
      };
      const hasPrivate = !!(priv.email || priv.phone || priv.address || priv.joining_date);
      const fail = function (text) { msg.className = 'alert no'; msg.textContent = text; msg.hidden = false; };

      saving = true; saveBtn.disabled = true;
      saveBtn.replaceChildren(el('span', { class: 'spinner', 'aria-hidden': 'true' }), 'Saving...');
      const done = function () { saving = false; saveBtn.disabled = false; saveBtn.textContent = t ? 'Save changes' : 'Add teacher'; };

      // 1) the public profile
      const first = t ? await db.from('teachers').update(pub).eq('id', t.id).select('id').maybeSingle()
                      : await db.from('teachers').insert(pub).select('id').maybeSingle();
      if (first.error || !first.data) {
        done();
        if (first.error) console.error('[Admin] teacher save failed:', first.error);
        fail(first.error ? CRUD.saveError(first.error) : 'The teacher was not saved. You may not have permission.');
        return;
      }
      const teacherId = first.data.id;

      // 2) the private details (separate table)
      let privError = null;
      if (hasPrivate) {
        const r = await db.from('teacher_private').upsert(Object.assign({ teacher_id: teacherId }, priv), { onConflict: 'teacher_id' }).select('teacher_id').maybeSingle();
        if (r.error || !r.data) privError = r.error || { message: 'not saved' };
      } else if (p) {
        const r = await db.from('teacher_private').delete().eq('teacher_id', teacherId).select('teacher_id');
        if (r.error) privError = r.error;
      }

      if (privError) {
        console.error('[Admin] private details failed:', privError);
        if (!t) {                                            // new teacher: undo, so nothing is half-saved
          const undo = await db.from('teachers').delete().eq('id', teacherId).select('id');
          done();
          fail(undo.error ? 'The teacher was saved but the private details were not. Please open the teacher, click Edit and add them again.' : 'Nothing was saved because the private details could not be stored: ' + CRUD.saveError(privError));
          load();
          return;
        }
        done();
        fail('The public profile was saved, but the private details were not: ' + CRUD.saveError(privError));
        load();
        return;
      }

      done();
      formDlg.close();
      UI.toast(t ? 'Teacher updated.' : 'Teacher added.', 'ok');
      load();
    });

    formBody.replaceChildren(form);
    F.name.input.focus();
  }

  // ---------- delete ----------
  async function deleteTeacher(row, opener) {
    const ok = await CRUD.confirmAction({
      title: 'Delete this teacher?',
      message: '"' + row.full_name + '" will be permanently deleted, including their private details. This cannot be undone.',
      detail: 'The teacher will also disappear from the public Faculty page.',
      confirmText: 'Delete teacher'
    });
    if (!ok) { if (opener && document.contains(opener)) opener.focus(); return; }

    const res = await db.from('teachers').delete().eq('id', row.id).select('id');
    if (res.error) { console.error('[Admin] teacher delete failed:', res.error); UI.toast(CRUD.saveError(res.error), 'no'); return; }
    if (!res.data || !res.data.length) { UI.toast('The teacher was not deleted. You may not have permission.', 'no'); return; }
    UI.toast('Teacher deleted.', 'ok');
    load();
  }

  // ---------- details ----------
  async function openDetail(id, opener) {
    lastFocus = opener || null;
    detailTitle.textContent = 'Teacher details';
    detailBody.replaceChildren(loadingBox('Loading details...'));
    if (!detailDlg.open) detailDlg.showModal();

    const out = await Promise.all([
      db.from('teachers').select('*, classes(name, section)').eq('id', id).maybeSingle(),
      db.from('teacher_private').select('*').eq('teacher_id', id).maybeSingle()
    ]);
    const err = out[0].error || out[1].error;
    if (err || !out[0].data) {
      if (err) console.error('[Admin] teacher details failed:', err);
      detailBody.replaceChildren(failBox('Could not load this teacher', err ? UI.friendlyDbError(err) : 'The teacher may have been deleted.'));
      return;
    }
    renderDetail(out[0].data, out[1].data);
  }

  function row(label, value, cls) { return [el('dt', { text: label }), el('dd', { class: cls || null }, value)]; }

  function renderDetail(t, p) {
    detailTitle.textContent = t.full_name;
    const pv = p || {};
    const publicList = el('dl', { class: 'details' },
      row('Designation', t.designation || '-'), row('Subject', t.subject || '-'),
      row('Class', className(t.classes) || 'Not assigned'),
      row('Biography', t.bio || 'No biography.', 'pre'),
      row('Display order', String(t.display_order)),
      row('Public website', el('span', { class: 'badge ' + (t.is_public ? 'accepted' : 'read'), text: t.is_public ? 'Visible' : 'Hidden' })),
      row('Added', UI.formatDate(t.created_at, true)));
    const privateList = el('dl', { class: 'details' },
      row('Email', pv.email ? el('a', { href: 'mailto:' + pv.email, text: pv.email }) : 'Not provided'),
      row('Phone', pv.phone ? el('a', { href: 'tel:' + pv.phone.replace(/[^+0-9]/g, ''), text: pv.phone }) : 'Not provided'),
      row('Joining date', pv.joining_date ? UI.formatDateOnly(pv.joining_date) : 'Not provided'),
      row('Address', pv.address || 'Not provided', 'pre'));
    detailBody.replaceChildren(publicList,
      el('div', { class: 'sec-head' }, el('h3', { text: 'Private details' }), el('span', { text: 'Admins only' })), privateList);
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
  $('f-class').addEventListener('change', function (e) { state.cls = e.target.value; state.page = 1; load(); });
  $('f-vis').addEventListener('change', function (e) { state.vis = e.target.value; state.page = 1; load(); });
  $('f-clear').addEventListener('click', clearFilters);
  $('filters').addEventListener('submit', function (e) { e.preventDefault(); });

  await loadClassOptions();
  load();
})();