/* students.js | Phase 4 Step 3D - Students management
   List / search / filter, add, edit, delete (with confirmation) and view details.
   Students are assigned to a class through students.class_id.
   Every request is checked by the database (RLS): it only works for a logged-in admin. */
(async function () {
  'use strict';

  const UI = window.AdminUI, CRUD = window.AdminCrud;
  const session = await UI.initPage();
  if (!session) return;

  const db = window.schoolDb;
  const $ = UI.$, el = UI.el;
  const PAGE_SIZE = 10;
  const PHONE_RE = /^[+0-9()\s-]{7,20}$/;
  const MIN_DATE = '1990-01-01';
  const STATUSES = [['active', 'Active'], ['inactive', 'Inactive'], ['graduated', 'Graduated'], ['transferred', 'Transferred']];
  const GENDERS = [['female', 'Female'], ['male', 'Male'], ['other', 'Other']];
  const BADGE = { active: 'accepted', inactive: 'read', graduated: 'under_review', transferred: 'pending' };
  const label = function (list, v) { const f = list.filter(function (x) { return x[0] === v; })[0]; return f ? f[1] : (v || '-'); };

  const state = { page: 1, search: '', cls: '', status: '', total: 0, req: 0 };
  let classOptions = [];
  const tableWrap = $('table-wrap'), countText = $('count-text'), pager = $('pager');
  const formDlg = $('form-dialog'), formBody = $('form-body'), formTitle = $('form-title');
  const detailDlg = $('detail-dialog'), detailBody = $('detail-body'), detailTitle = $('detail-title');
  let lastFocus = null;

  const loadingBox = function (text) { return el('div', { class: 'state' }, el('div', { class: 'spin', 'aria-hidden': 'true' }), el('p', { text: text })); };
  const failBox = function (title, text) { return el('div', { class: 'state' }, el('h3', { text: title }), el('p', { text: text })); };
  const className = function (c) { return c ? c.name + (c.section ? ' (' + c.section + ')' : '') : ''; };
  const todayText = (function () { const d = new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); })();
  const statusBadge = function (s) { return el('span', { class: 'badge ' + (BADGE[s] || 'read'), text: label(STATUSES, s) }); };
  function filtersActive() { return !!(state.search || state.cls || state.status); }

  function ageText(dob) {
    const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(dob || '');
    if (!m) return '';
    const now = new Date();
    let age = now.getFullYear() - +m[1];
    if (now.getMonth() + 1 < +m[2] || (now.getMonth() + 1 === +m[2] && now.getDate() < +m[3])) age--;
    return age >= 0 ? ' (' + age + (age === 1 ? ' year' : ' years') + ' old)' : '';
  }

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
      ['Student ID', 'Student', 'Class', "Father's name", 'Phone', 'Status', 'Actions'].map(function (h) { return el('th', { scope: 'col', text: h }); })));
    const body = el('tbody');
    rows.forEach(function (r) {
      const viewBtn = el('button', { class: 'btn btn-ghost btn-sm', type: 'button', 'aria-label': 'View ' + r.full_name }, 'View');
      const editBtn = el('button', { class: 'btn btn-ghost btn-sm', type: 'button', 'aria-label': 'Edit ' + r.full_name }, 'Edit');
      const delBtn = el('button', { class: 'btn btn-danger-ghost btn-sm', type: 'button', 'aria-label': 'Delete ' + r.full_name }, 'Delete');
      viewBtn.addEventListener('click', function () { openDetail(r.id, viewBtn); });
      editBtn.addEventListener('click', function () { openForm(r.id, editBtn); });
      delBtn.addEventListener('click', function () { deleteStudent(r, delBtn); });
      body.append(el('tr', null,
        el('td', { 'data-label': 'Student ID', text: r.student_id }),
        el('td', { class: 'strong', 'data-label': 'Student', text: r.full_name }),
        el('td', { 'data-label': 'Class', text: className(r.classes) || 'Not assigned' }),
        el('td', { class: 'clip', 'data-label': "Father's name", text: r.father_name || '-' }),
        el('td', { 'data-label': 'Phone', text: r.phone || '-' }),
        el('td', { 'data-label': 'Status' }, statusBadge(r.status)),
        el('td', { class: 'act' }, el('div', { class: 'row-actions' }, viewBtn, editBtn, delBtn))));
    });
    tableWrap.setAttribute('aria-busy', 'false');
    tableWrap.replaceChildren(el('table', { class: 'data' }, el('caption', { class: 'sr-only', text: 'Students' }), head, body));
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
    state.search = ''; state.cls = ''; state.status = ''; state.page = 1;
    $('f-search').value = ''; $('f-class').value = ''; $('f-status').value = '';
    load();
  }

  async function load() {
    const myReq = ++state.req;
    showSkeleton(); pager.replaceChildren(); countText.textContent = 'Loading...';

    // Only one page of students (10 rows) is requested at a time, never the whole table.
    let q = db.from('students')
      .select('id, student_id, full_name, father_name, phone, status, class_id, classes(name, section)', { count: 'exact' });
    if (state.cls === 'none') q = q.is('class_id', null);
    else if (state.cls) q = q.eq('class_id', state.cls);
    if (state.status) q = q.eq('status', state.status);
    if (state.search) {
      const p = '%' + state.search + '%';
      q = q.or('full_name.ilike.' + p + ',student_id.ilike.' + p + ',father_name.ilike.' + p + ',phone.ilike.' + p);
    }
    q = q.order('full_name', { ascending: true }).order('student_id', { ascending: true })
         .range((state.page - 1) * PAGE_SIZE, state.page * PAGE_SIZE - 1);

    const res = await q;
    if (myReq !== state.req) return;

    if (res.error) {
      console.error('[Admin] students load failed:', res.error);
      countText.textContent = '';
      showState('We could not load students', UI.friendlyDbError(res.error), 'Try again', load);
      return;
    }
    state.total = res.count || 0;
    if (!res.data.length && state.total > 0 && state.page > 1) { state.page = Math.ceil(state.total / PAGE_SIZE); load(); return; }

    countText.textContent = state.total + (state.total === 1 ? ' student' : ' students') + (filtersActive() ? ' found' : ' in total');
    if (!res.data.length) {
      if (filtersActive()) showState('No matching students', 'Try a different search or clear the filters.', 'Clear filters', clearFilters);
      else showState('No students yet', 'Click "Add student" to add your first student.', 'Add student', function () { openForm(null, null); });
      return;
    }
    renderRows(res.data);
    renderPager();
  }

  // ---------- add / edit form ----------
  async function openForm(id, opener) {
    lastFocus = opener || null;
    formTitle.textContent = id ? 'Edit student' : 'Add student';
    formBody.replaceChildren(id ? loadingBox('Loading student...') : el('span'));
    if (!formDlg.open) formDlg.showModal();

    let student = null;
    if (id) {
      const r = await db.from('students').select('*').eq('id', id).maybeSingle();
      if (r.error || !r.data) {
        if (r.error) console.error('[Admin] student load failed:', r.error);
        formBody.replaceChildren(failBox('Could not load this student', r.error ? UI.friendlyDbError(r.error) : 'The student may have been deleted.'));
        return;
      }
      student = r.data;
    }
    renderForm(student);
  }

  function renderForm(s) {
    const v = s || { status: 'active', admission_date: todayText };
    const F = {
      sid:    CRUD.field({ id: 's-id', label: 'Student ID', required: true, maxlength: 30, value: v.student_id, help: 'Must be unique, for example "ST-0001".' }),
      name:   CRUD.field({ id: 's-name', label: 'Full name', required: true, maxlength: 120, value: v.full_name }),
      dob:    CRUD.field({ id: 's-dob', label: 'Date of birth', type: 'date', min: MIN_DATE, max: todayText, value: v.date_of_birth }),
      gender: CRUD.field({ id: 's-gender', label: 'Gender', type: 'select', value: v.gender || '', options: [['', 'Not specified']].concat(GENDERS) }),
      cls:    CRUD.field({ id: 's-class', label: 'Class', type: 'select', value: v.class_id || '', options: [['', 'Not assigned']].concat(classOptions) }),
      status: CRUD.field({ id: 's-status', label: 'Status', required: true, type: 'select', value: v.status, options: STATUSES }),
      father: CRUD.field({ id: 's-father', label: "Father's name", maxlength: 120, value: v.father_name }),
      phone:  CRUD.field({ id: 's-phone', label: 'Phone', type: 'tel', maxlength: 20, value: v.phone }),
      adm:    CRUD.field({ id: 's-adm', label: 'Admission date', required: true, type: 'date', min: MIN_DATE, value: v.admission_date }),
      addr:   CRUD.field({ id: 's-addr', label: 'Address', type: 'textarea', rows: 3, maxlength: 500, value: v.address, full: true })
    };
    const msg = el('div', { class: 'alert', role: 'alert', hidden: true });
    const saveBtn = el('button', { class: 'btn btn-primary', type: 'submit' }, s ? 'Save changes' : 'Add student');
    const cancelBtn = el('button', { class: 'btn btn-ghost', type: 'button' }, 'Cancel');
    cancelBtn.addEventListener('click', function () { formDlg.close(); });
    const grid = el('div', { class: 'form-grid' });
    ['sid', 'name', 'dob', 'gender', 'cls', 'status', 'father', 'phone', 'adm', 'addr'].forEach(function (k) { grid.append(F[k].wrap); });
    const form = el('form', { novalidate: true }, grid, msg, el('div', { class: 'actions' }, saveBtn, cancelBtn));

    function validate() {
      let ok = true;
      const fail = function (key, text) { F[key].setError(text); ok = false; };
      Object.keys(F).forEach(function (k) { F[k].setError(''); });
      const sid = F.sid.input.value.trim();
      if (!sid) fail('sid', 'Student ID is required.'); else if (sid.length > 30) fail('sid', 'Use 30 characters or fewer.');
      const name = F.name.input.value.trim();
      if (name.length < 2) fail('name', 'Enter the full name (at least 2 characters).'); else if (name.length > 120) fail('name', 'Use 120 characters or fewer.');
      const dob = F.dob.input.value;
      if (dob && (dob > todayText || dob < MIN_DATE)) fail('dob', 'Enter a valid date of birth that is not in the future.');
      if (F.gender.input.value && !GENDERS.some(function (g) { return g[0] === F.gender.input.value; })) fail('gender', 'Choose a valid option.');
      if (F.cls.input.value && !classOptions.some(function (o) { return o[0] === F.cls.input.value; })) fail('cls', 'Choose a class from the list.');
      if (!STATUSES.some(function (x) { return x[0] === F.status.input.value; })) fail('status', 'Choose a status.');
      if (F.father.input.value.trim().length > 120) fail('father', 'Use 120 characters or fewer.');
      const phone = F.phone.input.value.trim();
      if (phone && !PHONE_RE.test(phone)) fail('phone', 'Enter a valid phone number (7 to 20 characters: digits, + ( ) - and spaces).');
      const adm = F.adm.input.value;
      if (!adm) fail('adm', 'Admission date is required.'); else if (adm < MIN_DATE || adm > '2100-12-31') fail('adm', 'Enter a valid admission date.');
      if (F.addr.input.value.trim().length > 500) fail('addr', 'Use 500 characters or fewer.');
      return ok;
    }

    let saving = false;
    form.addEventListener('submit', async function (e) {
      e.preventDefault();
      if (saving) return;
      msg.hidden = true;
      if (!validate()) { const bad = form.querySelector('.bad'); if (bad) bad.focus(); return; }
      const payload = {
        student_id: F.sid.input.value.trim(), full_name: F.name.input.value.trim(),
        date_of_birth: F.dob.input.value || null, gender: F.gender.input.value || null, class_id: F.cls.input.value || null,
        father_name: F.father.input.value.trim() || null, phone: F.phone.input.value.trim() || null,
        address: F.addr.input.value.trim() || null, admission_date: F.adm.input.value, status: F.status.input.value
      };
      saving = true; saveBtn.disabled = true;
      saveBtn.replaceChildren(el('span', { class: 'spinner', 'aria-hidden': 'true' }), 'Saving...');

      const req = s ? db.from('students').update(payload).eq('id', s.id) : db.from('students').insert(payload);
      const res = await req.select('id').maybeSingle();

      saving = false; saveBtn.disabled = false; saveBtn.textContent = s ? 'Save changes' : 'Add student';
      if (res.error || !res.data) {
        if (res.error) console.error('[Admin] student save failed:', res.error);
        if (res.error && res.error.code === '23505') F.sid.setError('A student with this ID already exists.');
        msg.className = 'alert no';
        msg.textContent = res.error ? CRUD.saveError(res.error, { unique: 'A student with this ID already exists.' }) : 'The student was not saved. You may not have permission.';
        msg.hidden = false;
        return;
      }
      formDlg.close();
      UI.toast(s ? 'Student updated.' : 'Student added.', 'ok');
      load();
    });

    formBody.replaceChildren(form);
    F.sid.input.focus();
  }

  // ---------- delete ----------
  async function deleteStudent(row, opener) {
    const ok = await CRUD.confirmAction({
      title: 'Delete this student?',
      message: '"' + row.full_name + '" (ID ' + row.student_id + ') will be permanently deleted. This cannot be undone.',
      detail: 'Tip: if the student has only left the school, set their status to Inactive, Graduated or Transferred instead, so the record is kept.',
      confirmText: 'Delete student'
    });
    if (!ok) { if (opener && document.contains(opener)) opener.focus(); return; }

    const res = await db.from('students').delete().eq('id', row.id).select('id');
    if (res.error) { console.error('[Admin] student delete failed:', res.error); UI.toast(CRUD.saveError(res.error), 'no'); return; }
    if (!res.data || !res.data.length) { UI.toast('The student was not deleted. You may not have permission.', 'no'); return; }
    UI.toast('Student deleted.', 'ok');
    load();
  }

  // ---------- details ----------
  async function openDetail(id, opener) {
    lastFocus = opener || null;
    detailTitle.textContent = 'Student details';
    detailBody.replaceChildren(loadingBox('Loading details...'));
    if (!detailDlg.open) detailDlg.showModal();

    const r = await db.from('students').select('*, classes(name, section, level)').eq('id', id).maybeSingle();
    if (r.error || !r.data) {
      if (r.error) console.error('[Admin] student details failed:', r.error);
      detailBody.replaceChildren(failBox('Could not load this student', r.error ? UI.friendlyDbError(r.error) : 'The student may have been deleted.'));
      return;
    }
    renderDetail(r.data);
  }

  function row(lbl, value, cls) { return [el('dt', { text: lbl }), el('dd', { class: cls || null }, value)]; }

  function renderDetail(s) {
    detailTitle.textContent = s.full_name;
    detailBody.replaceChildren(el('dl', { class: 'details' },
      row('Student ID', s.student_id),
      row('Status', statusBadge(s.status)),
      row('Class', className(s.classes) || 'Not assigned'),
      row('Date of birth', s.date_of_birth ? UI.formatDateOnly(s.date_of_birth) + ageText(s.date_of_birth) : 'Not provided'),
      row('Gender', label(GENDERS, s.gender) === '-' ? 'Not specified' : label(GENDERS, s.gender)),
      row("Father's name", s.father_name || 'Not provided'),
      row('Phone', s.phone ? el('a', { href: 'tel:' + s.phone.replace(/[^+0-9]/g, ''), text: s.phone }) : 'Not provided'),
      row('Address', s.address || 'Not provided', 'pre'),
      row('Admission date', UI.formatDateOnly(s.admission_date)),
      row('Record created', UI.formatDate(s.created_at, true)),
      row('Last updated', UI.formatDate(s.updated_at, true))));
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
  $('f-status').addEventListener('change', function (e) { state.status = e.target.value; state.page = 1; load(); });
  $('f-clear').addEventListener('click', clearFilters);
  $('filters').addEventListener('submit', function (e) { e.preventDefault(); });

  await loadClassOptions();
  load();
})();