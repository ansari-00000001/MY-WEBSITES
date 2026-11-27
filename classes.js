/* classes.js | Phase 4 Step 3B - Classes management
   List / search / filter, add, edit, delete (with confirmation), view details,
   assign teachers (teachers.class_id) and see the students of a class (students.class_id).
   Every request is checked by the database (RLS): it only works for a logged-in admin. */
(async function () {
  'use strict';

  const UI = window.AdminUI, CRUD = window.AdminCrud;
  const session = await UI.initPage();
  if (!session) return;

  const db = window.schoolDb;
  const $ = UI.$, el = UI.el;
  const PAGE_SIZE = 10, STUDENT_PREVIEW = 25;
  const LEVELS = [['nursery', 'Nursery'], ['kindergarten', 'Kindergarten'], ['primary', 'Primary'], ['middle', 'Middle'], ['secondary', 'Secondary']];
  const levelLabel = function (v) { const f = LEVELS.filter(function (l) { return l[0] === v; })[0]; return f ? f[1] : v; };
  const STUDENT_STATUS = { active: 'Active', inactive: 'Inactive', graduated: 'Graduated', transferred: 'Transferred' };

  const state = { page: 1, search: '', level: '', total: 0, req: 0 };
  const tableWrap = $('table-wrap'), countText = $('count-text'), pager = $('pager');
  const formDlg = $('form-dialog'), formBody = $('form-body'), formTitle = $('form-title');
  const detailDlg = $('detail-dialog'), detailBody = $('detail-body'), detailTitle = $('detail-title');
  let lastFocus = null, detailId = null;

  const embeddedCount = function (v) { return v && v[0] && typeof v[0].count === 'number' ? v[0].count : 0; };
  const loadingBox = function (text) { return el('div', { class: 'state' }, el('div', { class: 'spin', 'aria-hidden': 'true' }), el('p', { text: text })); };
  const failBox = function (title, text) { return el('div', { class: 'state' }, el('h3', { text: title }), el('p', { text: text })); };
  function filtersActive() { return !!(state.search || state.level); }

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
      ['Class', 'Level', 'Age group', 'Capacity', 'Students', 'Teachers', 'Website', 'Actions'].map(function (h) { return el('th', { scope: 'col', text: h }); })));
    const body = el('tbody');
    rows.forEach(function (r) {
      const students = embeddedCount(r.students), teachers = embeddedCount(r.teachers);
      const viewBtn = el('button', { class: 'btn btn-ghost btn-sm', type: 'button', 'aria-label': 'View ' + r.name }, 'View');
      const editBtn = el('button', { class: 'btn btn-ghost btn-sm', type: 'button', 'aria-label': 'Edit ' + r.name }, 'Edit');
      const delBtn = el('button', { class: 'btn btn-danger-ghost btn-sm', type: 'button', 'aria-label': 'Delete ' + r.name }, 'Delete');
      viewBtn.addEventListener('click', function () { openDetail(r.id, viewBtn); });
      editBtn.addEventListener('click', function () { openForm(r.id, editBtn); });
      delBtn.addEventListener('click', function () { deleteClass(r, students, teachers, delBtn); });
      body.append(el('tr', null,
        el('td', { class: 'strong', 'data-label': 'Class', text: r.name + (r.section ? ' (' + r.section + ')' : '') }),
        el('td', { 'data-label': 'Level', text: levelLabel(r.level) }),
        el('td', { 'data-label': 'Age group', text: r.age_group || '-' }),
        el('td', { 'data-label': 'Capacity', text: r.capacity ? String(r.capacity) : '-' }),
        el('td', { 'data-label': 'Students', text: String(students) }),
        el('td', { 'data-label': 'Teachers', text: String(teachers) }),
        el('td', { 'data-label': 'Website' }, el('span', { class: 'badge ' + (r.is_public ? 'accepted' : 'read'), text: r.is_public ? 'Visible' : 'Hidden' })),
        el('td', { class: 'act' }, el('div', { class: 'row-actions' }, viewBtn, editBtn, delBtn))));
    });
    tableWrap.setAttribute('aria-busy', 'false');
    tableWrap.replaceChildren(el('table', { class: 'data' }, el('caption', { class: 'sr-only', text: 'Classes' }), head, body));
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
    state.search = ''; state.level = ''; state.page = 1;
    $('f-search').value = ''; $('f-level').value = '';
    load();
  }

  async function load() {
    const myReq = ++state.req;
    showSkeleton(); pager.replaceChildren(); countText.textContent = 'Loading...';

    // students(count) and teachers(count) ask the database for the NUMBER of linked rows only
    let q = db.from('classes')
      .select('id, name, level, section, age_group, capacity, is_public, students(count), teachers(count)', { count: 'exact' });
    if (state.level) q = q.eq('level', state.level);
    if (state.search) {
      const p = '%' + state.search + '%';
      q = q.or('name.ilike.' + p + ',section.ilike.' + p);
    }
    q = q.order('display_order', { ascending: true }).order('name', { ascending: true })
         .range((state.page - 1) * PAGE_SIZE, state.page * PAGE_SIZE - 1);

    const res = await q;
    if (myReq !== state.req) return;

    if (res.error) {
      console.error('[Admin] classes load failed:', res.error);
      countText.textContent = '';
      showState('We could not load classes', UI.friendlyDbError(res.error), 'Try again', load);
      return;
    }
    state.total = res.count || 0;
    if (!res.data.length && state.total > 0 && state.page > 1) { state.page = Math.ceil(state.total / PAGE_SIZE); load(); return; }

    countText.textContent = state.total + (state.total === 1 ? ' class' : ' classes') + (filtersActive() ? ' found' : ' in total');
    if (!res.data.length) {
      if (filtersActive()) showState('No matching classes', 'Try a different search or clear the filters.', 'Clear filters', clearFilters);
      else showState('No classes yet', 'Click "Add class" to create your first class.', 'Add class', function () { openForm(null, null); });
      return;
    }
    renderRows(res.data);
    renderPager();
  }

  // ---------- add / edit form ----------
  async function openForm(id, opener) {
    lastFocus = opener || null;
    formTitle.textContent = id ? 'Edit class' : 'Add class';
    formBody.replaceChildren(id ? loadingBox('Loading class...') : el('span'));
    if (!formDlg.open) formDlg.showModal();

    let cls = null;
    if (id) {
      const r = await db.from('classes').select('*').eq('id', id).maybeSingle();
      if (r.error || !r.data) {
        if (r.error) console.error('[Admin] class load failed:', r.error);
        formBody.replaceChildren(failBox('Could not load this class', r.error ? UI.friendlyDbError(r.error) : 'It may have been deleted.'));
        return;
      }
      cls = r.data;
    }
    renderForm(cls);
  }

  function renderForm(cls) {
    const v = cls || { is_public: true, display_order: 0 };
    const F = {
      name:  CRUD.field({ id: 'c-name', label: 'Class name', required: true, maxlength: 80, value: v.name, help: 'Must be unique, for example "Grade 3" or "Nursery A".' }),
      level: CRUD.field({ id: 'c-level', label: 'Level', required: true, type: 'select', value: v.level || '', options: [['', 'Choose a level...']].concat(LEVELS) }),
      section: CRUD.field({ id: 'c-section', label: 'Section', maxlength: 20, value: v.section }),
      age:   CRUD.field({ id: 'c-age', label: 'Age group', maxlength: 40, value: v.age_group, help: 'For example "Ages 5-6".' }),
      year:  CRUD.field({ id: 'c-year', label: 'Academic year', maxlength: 20, value: v.academic_year, help: 'For example "2026-2027".' }),
      cap:   CRUD.field({ id: 'c-cap', label: 'Capacity', type: 'number', min: 1, max: 10000, value: v.capacity }),
      order: CRUD.field({ id: 'c-order', label: 'Display order', type: 'number', min: 0, max: 9999, value: v.display_order, help: 'Lower numbers appear first.' }),
      pub:   CRUD.field({ id: 'c-pub', label: 'Show this class on the public Academics page', type: 'checkbox', value: v.is_public, full: true }),
      desc:  CRUD.field({ id: 'c-desc', label: 'Description', type: 'textarea', maxlength: 2000, value: v.description, full: true })
    };
    const msg = el('div', { class: 'alert', role: 'alert', hidden: true });
    const saveBtn = el('button', { class: 'btn btn-primary', type: 'submit' }, cls ? 'Save changes' : 'Add class');
    const cancelBtn = el('button', { class: 'btn btn-ghost', type: 'button' }, 'Cancel');
    cancelBtn.addEventListener('click', function () { formDlg.close(); });
    const grid = el('div', { class: 'form-grid' });
    ['name', 'level', 'section', 'age', 'year', 'cap', 'order', 'pub', 'desc'].forEach(function (k) { grid.append(F[k].wrap); });
    const form = el('form', { novalidate: true }, grid, msg, el('div', { class: 'actions' }, saveBtn, cancelBtn));

    function validate() {
      let ok = true;
      const fail = function (key, text) { F[key].setError(text); ok = false; };
      Object.keys(F).forEach(function (k) { F[k].setError(''); });
      const name = F.name.input.value.trim();
      if (!name) fail('name', 'Class name is required.'); else if (name.length > 80) fail('name', 'Use 80 characters or fewer.');
      if (!LEVELS.some(function (l) { return l[0] === F.level.input.value; })) fail('level', 'Choose a level.');
      if (F.section.input.value.trim().length > 20) fail('section', 'Use 20 characters or fewer.');
      if (F.age.input.value.trim().length > 40) fail('age', 'Use 40 characters or fewer.');
      if (F.year.input.value.trim().length > 20) fail('year', 'Use 20 characters or fewer.');
      const cap = F.cap.input.value.trim();
      if (cap && (!/^\d+$/.test(cap) || +cap < 1 || +cap > 10000)) fail('cap', 'Enter a whole number from 1 to 10000, or leave empty.');
      const order = F.order.input.value.trim();
      if (order && (!/^\d+$/.test(order) || +order > 9999)) fail('order', 'Enter a whole number from 0 to 9999.');
      if (F.desc.input.value.length > 2000) fail('desc', 'Use 2000 characters or fewer.');
      return ok;
    }

    let saving = false;
    form.addEventListener('submit', async function (e) {
      e.preventDefault();
      if (saving) return;
      msg.hidden = true;
      if (!validate()) { const bad = form.querySelector('.bad'); if (bad) bad.focus(); return; }
      const payload = {
        name: F.name.input.value.trim(), level: F.level.input.value,
        section: F.section.input.value.trim() || null, age_group: F.age.input.value.trim() || null,
        academic_year: F.year.input.value.trim() || null,
        capacity: F.cap.input.value.trim() ? +F.cap.input.value.trim() : null,
        display_order: F.order.input.value.trim() ? +F.order.input.value.trim() : 0,
        is_public: F.pub.input.checked, description: F.desc.input.value.trim() || null
      };
      saving = true; saveBtn.disabled = true;
      saveBtn.replaceChildren(el('span', { class: 'spinner', 'aria-hidden': 'true' }), 'Saving...');

      const req = cls ? db.from('classes').update(payload).eq('id', cls.id) : db.from('classes').insert(payload);
      const res = await req.select('id').maybeSingle();

      saving = false; saveBtn.disabled = false; saveBtn.textContent = cls ? 'Save changes' : 'Add class';
      if (res.error || !res.data) {
        if (res.error) console.error('[Admin] class save failed:', res.error);
        if (res.error && res.error.code === '23505') F.name.setError('A class with this name already exists.');
        msg.className = 'alert no';
        msg.textContent = res.error ? CRUD.saveError(res.error, { unique: 'A class with this name already exists.' }) : 'The class was not saved. You may not have permission.';
        msg.hidden = false;
        return;
      }
      formDlg.close();
      UI.toast(cls ? 'Class updated.' : 'Class added.', 'ok');
      load();
    });

    formBody.replaceChildren(form);
    F.name.input.focus();
  }

  // ---------- delete ----------
  async function deleteClass(row, students, teachers, opener) {
    const parts = [];
    if (students) parts.push(students + (students === 1 ? ' student' : ' students'));
    if (teachers) parts.push(teachers + (teachers === 1 ? ' teacher' : ' teachers'));
    const ok = await CRUD.confirmAction({
      title: 'Delete this class?',
      message: '"' + row.name + '" will be permanently deleted. This cannot be undone.',
      detail: parts.length ? parts.join(' and ') + ' will NOT be deleted. They will simply have no class assigned.' : 'No students or teachers are assigned to this class.',
      confirmText: 'Delete class'
    });
    if (!ok) { if (opener && document.contains(opener)) opener.focus(); return; }

    const res = await db.from('classes').delete().eq('id', row.id).select('id');
    if (res.error) { console.error('[Admin] class delete failed:', res.error); UI.toast(CRUD.saveError(res.error), 'no'); return; }
    if (!res.data || !res.data.length) { UI.toast('The class was not deleted. You may not have permission.', 'no'); return; }
    UI.toast('Class deleted.', 'ok');
    load();
  }

  // ---------- details ----------
  async function fetchDetail(id) {
    const out = await Promise.all([
      db.from('classes').select('*').eq('id', id).maybeSingle(),
      db.from('teachers').select('id, full_name, designation, subject').eq('class_id', id).order('full_name', { ascending: true }),
      db.from('students').select('id, student_id, full_name, status', { count: 'exact' }).eq('class_id', id).order('full_name', { ascending: true }).limit(STUDENT_PREVIEW),
      db.from('teachers').select('id, full_name, subject, class_id').order('full_name', { ascending: true }).limit(500)
    ]);
    const err = out[0].error || out[1].error || out[2].error || out[3].error;
    if (err) { console.error('[Admin] class details failed:', err); return { error: err }; }
    if (!out[0].data) return { missing: true };
    return { cls: out[0].data, teachers: out[1].data || [], students: out[2].data || [], studentTotal: out[2].count || 0, allTeachers: out[3].data || [] };
  }

  async function openDetail(id, opener) {
    lastFocus = opener || null; detailId = id;
    detailTitle.textContent = 'Class details';
    detailBody.replaceChildren(loadingBox('Loading details...'));
    if (!detailDlg.open) detailDlg.showModal();
    const d = await fetchDetail(id);
    if (d.error || d.missing) { detailBody.replaceChildren(failBox('Could not load this class', d.error ? UI.friendlyDbError(d.error) : 'It may have been deleted.')); return; }
    renderDetail(d);
  }

  async function refreshDetail() {                       // re-draw without the loading screen
    const d = await fetchDetail(detailId);
    if (!d.error && !d.missing) renderDetail(d);
    load();
  }

  async function setTeacherClass(teacherId, classId, button, okText) {
    button.disabled = true;
    const res = await db.from('teachers').update({ class_id: classId }).eq('id', teacherId).select('id').maybeSingle();
    if (res.error || !res.data) {
      if (res.error) console.error('[Admin] teacher assignment failed:', res.error);
      UI.toast(res.error ? CRUD.saveError(res.error) : 'The change was not saved. You may not have permission.', 'no');
      button.disabled = false;
      return;
    }
    UI.toast(okText, 'ok');
    refreshDetail();
  }

  function renderDetail(d) {
    const c = d.cls;
    detailTitle.textContent = c.name + (c.section ? ' (' + c.section + ')' : '');
    const capText = c.capacity ? d.studentTotal + ' of ' + c.capacity + ' places used' : d.studentTotal + ' students (no capacity set)';
    const info = el('dl', { class: 'details' },
      el('dt', { text: 'Level' }), el('dd', { text: levelLabel(c.level) }),
      el('dt', { text: 'Section' }), el('dd', { text: c.section || '-' }),
      el('dt', { text: 'Age group' }), el('dd', { text: c.age_group || '-' }),
      el('dt', { text: 'Academic year' }), el('dd', { text: c.academic_year || '-' }),
      el('dt', { text: 'Capacity' }), el('dd', { text: capText }),
      el('dt', { text: 'Display order' }), el('dd', { text: String(c.display_order) }),
      el('dt', { text: 'Public website' }), el('dd', null, el('span', { class: 'badge ' + (c.is_public ? 'accepted' : 'read'), text: c.is_public ? 'Visible' : 'Hidden' })),
      el('dt', { text: 'Description' }), el('dd', { class: 'pre', text: c.description || 'No description.' }),
      el('dt', { text: 'Created' }), el('dd', { text: UI.formatDate(c.created_at, true) }));

    const parts = [info];
    if (c.capacity && d.studentTotal > c.capacity) parts.push(el('div', { class: 'alert info', text: 'This class has more students than its capacity.' }));

    // Teachers assigned + assign form
    const tList = el('ul', { class: 'mini-list' });
    d.teachers.forEach(function (t) {
      const rm = el('button', { class: 'btn btn-danger-ghost btn-sm', type: 'button', 'aria-label': 'Remove ' + t.full_name + ' from this class' }, 'Remove');
      rm.addEventListener('click', function () { setTeacherClass(t.id, null, rm, 'Teacher removed from this class.'); });
      tList.append(el('li', null, el('div', { class: 'grow' }, el('b', { text: t.full_name }), el('div', { class: 'sub', text: [t.designation, t.subject].filter(Boolean).join(' - ') || 'No details' })), rm));
    });
    parts.push(el('div', { class: 'sec-head' }, el('h3', { text: 'Teachers' }), el('span', { text: d.teachers.length + ' assigned' })));
    parts.push(d.teachers.length ? tList : el('p', { class: 'note', text: 'No teachers assigned yet.' }));

    const candidates = d.allTeachers.filter(function (t) { return t.class_id !== c.id; });
    if (!d.allTeachers.length) {
      parts.push(el('p', { class: 'note', text: 'There are no teachers yet. Once you add teachers in the Teachers section, you can assign them here.' }));
    } else if (candidates.length) {
      const sel = el('select', { id: 'assign-teacher', 'aria-label': 'Choose a teacher to assign' },
        [el('option', { value: '' }, 'Choose a teacher to assign...')].concat(candidates.map(function (t) {
          return el('option', { value: t.id }, t.full_name + (t.subject ? ' (' + t.subject + ')' : '') + (t.class_id ? ' - currently in another class' : ''));
        })));
      const go = el('button', { class: 'btn btn-primary btn-sm', type: 'button' }, 'Assign');
      go.addEventListener('click', function () {
        if (!sel.value) { UI.toast('Choose a teacher first.', 'no'); sel.focus(); return; }
        setTeacherClass(sel.value, c.id, go, 'Teacher assigned to this class.');
      });
      parts.push(el('div', { class: 'assign-row' }, sel, go));
    }

    // Students (preview)
    parts.push(el('div', { class: 'sec-head' }, el('h3', { text: 'Students' }), el('span', { text: d.studentTotal + (d.studentTotal === 1 ? ' student' : ' students') })));
    if (!d.students.length) parts.push(el('p', { class: 'note', text: 'No students assigned to this class yet.' }));
    else {
      const sList = el('ul', { class: 'mini-list' });
      d.students.forEach(function (s) {
        sList.append(el('li', null, el('div', { class: 'grow' }, el('b', { text: s.full_name }), el('div', { class: 'sub', text: 'ID: ' + s.student_id })),
          el('span', { class: 'badge ' + (s.status === 'active' ? 'accepted' : 'read'), text: STUDENT_STATUS[s.status] || s.status })));
      });
      parts.push(sList);
      if (d.studentTotal > d.students.length) parts.push(el('p', { class: 'note', text: 'Showing the first ' + d.students.length + ' of ' + d.studentTotal + ' students.' }));
    }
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
  $('f-level').addEventListener('change', function (e) { state.level = e.target.value; state.page = 1; load(); });
  $('f-clear').addEventListener('click', clearFilters);
  $('filters').addEventListener('submit', function (e) { e.preventDefault(); });

  load();
})();