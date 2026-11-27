/* gallery.js | Phase 5B - Gallery management (admin)
   Upload one or many images (with preview, title, description, category), edit, publish / hide, delete.
   Files go to the public Storage bucket "school-media" (folder gallery/); details go to the "gallery" table.
   Every request is checked by the database / storage rules: admins only. */
(async function () {
  'use strict';

  const UI = window.AdminUI, CRUD = window.AdminCrud, MEDIA = window.AdminMedia;
  const session = await UI.initPage();
  if (!session) return;

  const db = window.schoolDb;
  const $ = UI.$, el = UI.el;
  const PAGE_SIZE = 12, MAX_BATCH = 20;

  const state = { page: 1, search: '', cat: '', vis: '', total: 0, req: 0 };
  const gridWrap = $('grid-wrap'), countText = $('count-text'), pager = $('pager');
  const formDlg = $('form-dialog'), formBody = $('form-body'), formTitle = $('form-title');
  const upDlg = $('upload-dialog'), upBody = $('upload-body');
  let lastFocus = null, categories = [];

  const loadingBox = function (text) { return el('div', { class: 'state' }, el('div', { class: 'spin', 'aria-hidden': 'true' }), el('p', { text: text })); };
  const failBox = function (title, text) { return el('div', { class: 'state' }, el('h3', { text: title }), el('p', { text: text })); };
  function filtersActive() { return !!(state.search || state.cat || state.vis); }

  // ---------- categories (for the filter and as suggestions) ----------
  async function loadCategories() {
    const r = await db.from('gallery').select('category').limit(1000);
    if (r.error) { console.error('[Admin] categories failed:', r.error); return; }
    const set = {};
    (r.data || []).forEach(function (x) { if (x.category) set[x.category] = true; });
    categories = Object.keys(set).sort(function (a, b) { return a.localeCompare(b); });
    const sel = $('f-cat'), keep = sel.value;
    sel.replaceChildren(el('option', { value: '' }, 'All categories'));
    categories.forEach(function (c) { sel.append(el('option', { value: c }, c)); });
    sel.value = categories.indexOf(keep) >= 0 ? keep : '';
    const dl = $('cat-list'); dl.replaceChildren();
    categories.forEach(function (c) { dl.append(el('option', { value: c })); });
  }

  // ---------- grid ----------
  function showSkeleton() {
    gridWrap.replaceChildren(el('div', { class: 'gal-grid' }, [1, 2, 3, 4, 5, 6].map(function () { return el('div', { class: 'skeleton', style: 'height:230px;border-radius:16px' }); })));
    gridWrap.setAttribute('aria-busy', 'true');
  }
  function showState(title, text, buttonText, onClick) {
    gridWrap.setAttribute('aria-busy', 'false');
    const box = el('div', { class: 'state table-wrap' }, el('h3', { text: title }), el('p', { text: text }));
    if (buttonText) { const b = el('button', { class: 'btn btn-ghost btn-sm', type: 'button' }, buttonText); b.addEventListener('click', onClick); box.append(b); }
    gridWrap.replaceChildren(box);
  }

  function renderGrid(rows) {
    const grid = el('div', { class: 'gal-grid' });
    rows.forEach(function (r) {
      const img = el('img', { class: 'thumb', src: MEDIA.url(r.image_path), alt: r.title, loading: 'lazy' });
      img.addEventListener('error', function () { img.removeAttribute('src'); img.alt = 'Image not found'; });
      const editBtn = el('button', { class: 'btn btn-ghost btn-sm', type: 'button', 'aria-label': 'Edit ' + r.title }, 'Edit');
      const visBtn = el('button', { class: 'btn btn-ghost btn-sm', type: 'button', 'aria-label': (r.is_visible ? 'Hide ' : 'Publish ') + r.title }, r.is_visible ? 'Unpublish' : 'Publish');
      const delBtn = el('button', { class: 'btn btn-danger-ghost btn-sm', type: 'button', 'aria-label': 'Delete ' + r.title }, 'Delete');
      editBtn.addEventListener('click', function () { openEdit(r.id, editBtn); });
      visBtn.addEventListener('click', function () { toggleVisible(r, visBtn); });
      delBtn.addEventListener('click', function () { deleteImage(r, delBtn); });
      grid.append(el('article', { class: 'gal-card' }, img,
        el('div', { class: 'gbody' }, el('div', { class: 'gtitle', text: r.title }),
          el('div', { class: 'gmeta' }, el('span', { class: 'badge ' + (r.is_visible ? 'accepted' : 'read'), text: r.is_visible ? 'Published' : 'Hidden' }), el('span', { text: r.category }), el('span', { text: UI.formatDate(r.created_at) }))),
        el('div', { class: 'gact' }, editBtn, visBtn, delBtn)));
    });
    gridWrap.setAttribute('aria-busy', 'false');
    gridWrap.replaceChildren(grid);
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
    state.search = ''; state.cat = ''; state.vis = ''; state.page = 1;
    $('f-search').value = ''; $('f-cat').value = ''; $('f-vis').value = '';
    load();
  }

  async function load() {
    const myReq = ++state.req;
    showSkeleton(); pager.replaceChildren(); countText.textContent = 'Loading...';
    let q = db.from('gallery').select('id, title, category, image_path, is_visible, created_at', { count: 'exact' });
    if (state.cat) q = q.eq('category', state.cat);
    if (state.vis) q = q.eq('is_visible', state.vis === 'published');
    if (state.search) { const p = '%' + state.search + '%'; q = q.or('title.ilike.' + p + ',category.ilike.' + p); }
    q = q.order('display_order', { ascending: true }).order('created_at', { ascending: false }).range((state.page - 1) * PAGE_SIZE, state.page * PAGE_SIZE - 1);
    const res = await q;
    if (myReq !== state.req) return;
    if (res.error) {
      console.error('[Admin] gallery load failed:', res.error);
      countText.textContent = '';
      showState('We could not load the gallery', UI.friendlyDbError(res.error), 'Try again', load);
      return;
    }
    state.total = res.count || 0;
    if (!res.data.length && state.total > 0 && state.page > 1) { state.page = Math.ceil(state.total / PAGE_SIZE); load(); return; }
    countText.textContent = state.total + (state.total === 1 ? ' image' : ' images') + (filtersActive() ? ' found' : ' in total');
    if (!res.data.length) {
      if (filtersActive()) showState('No matching images', 'Try a different search or clear the filters.', 'Clear filters', clearFilters);
      else showState('No images yet', 'Click "Upload images" to add your first photos.', 'Upload images', function () { openUpload(null); });
      return;
    }
    renderGrid(res.data);
    renderPager();
  }

  // ---------- publish / hide ----------
  async function toggleVisible(r, button) {
    button.disabled = true;
    const res = await db.from('gallery').update({ is_visible: !r.is_visible }).eq('id', r.id).select('id, is_visible').maybeSingle();
    if (res.error || !res.data) {
      if (res.error) console.error('[Admin] visibility failed:', res.error);
      UI.toast(res.error ? CRUD.saveError(res.error) : 'The change was not saved. You may not have permission.', 'no');
      button.disabled = false;
      return;
    }
    UI.toast(res.data.is_visible ? 'Published on the website.' : 'Hidden from the website.', 'ok');
    load();
  }

  // ---------- edit ----------
  async function openEdit(id, opener) {
    lastFocus = opener || null;
    formTitle.textContent = 'Edit image';
    formBody.replaceChildren(loadingBox('Loading...'));
    if (!formDlg.open) formDlg.showModal();
    const r = await db.from('gallery').select('*').eq('id', id).maybeSingle();
    if (r.error || !r.data) {
      if (r.error) console.error('[Admin] image load failed:', r.error);
      formBody.replaceChildren(failBox('Could not load this image', r.error ? UI.friendlyDbError(r.error) : 'It may have been deleted.'));
      return;
    }
    renderEdit(r.data);
  }

  function renderEdit(g) {
    const F = {
      title: CRUD.field({ id: 'g-title', label: 'Title', required: true, maxlength: 150, value: g.title, full: true }),
      cat:   CRUD.field({ id: 'g-cat', label: 'Category', required: true, maxlength: 60, value: g.category, help: 'Pick an existing category or type a new one.' }),
      order: CRUD.field({ id: 'g-order', label: 'Display order', type: 'number', min: 0, max: 9999, value: g.display_order, help: 'Lower numbers appear first.' }),
      desc:  CRUD.field({ id: 'g-desc', label: 'Description (optional)', type: 'textarea', rows: 3, maxlength: 1000, value: g.description, full: true }),
      alt:   CRUD.field({ id: 'g-alt', label: 'Alt text (optional)', maxlength: 200, value: g.alt_text, full: true, help: 'Describes the picture for screen readers. If empty, the title is used.' }),
      vis:   CRUD.field({ id: 'g-vis', label: 'Published (visible on the public gallery)', type: 'checkbox', value: g.is_visible, full: true })
    };
    F.cat.input.setAttribute('list', 'cat-list');
    const msg = el('div', { class: 'alert', role: 'alert', hidden: true });
    const saveBtn = el('button', { class: 'btn btn-primary', type: 'submit' }, 'Save changes');
    const cancelBtn = el('button', { class: 'btn btn-ghost', type: 'button' }, 'Cancel');
    cancelBtn.addEventListener('click', function () { formDlg.close(); });
    const grid = el('div', { class: 'form-grid' });
    grid.append(el('img', { class: 'img-preview full', src: MEDIA.url(g.image_path), alt: g.title, style: 'grid-column:1/-1;margin:0 0 1rem' }));
    ['title', 'cat', 'order', 'desc', 'alt', 'vis'].forEach(function (k) { grid.append(F[k].wrap); });
    const form = el('form', { novalidate: true }, grid, msg, el('div', { class: 'actions' }, saveBtn, cancelBtn));

    let saving = false;
    form.addEventListener('submit', async function (e) {
      e.preventDefault();
      if (saving) return;
      msg.hidden = true;
      let ok = true;
      Object.keys(F).forEach(function (k) { F[k].setError(''); });
      const fail = function (k, t) { F[k].setError(t); ok = false; };
      const title = F.title.input.value.trim(), cat = F.cat.input.value.trim(), order = F.order.input.value.trim();
      if (!title) fail('title', 'Title is required.'); else if (title.length > 150) fail('title', 'Use 150 characters or fewer.');
      if (!cat) fail('cat', 'Category is required.'); else if (cat.length > 60) fail('cat', 'Use 60 characters or fewer.');
      if (order && (!/^\d+$/.test(order) || +order > 9999)) fail('order', 'Enter a whole number from 0 to 9999.');
      if (F.desc.input.value.length > 1000) fail('desc', 'Use 1000 characters or fewer.');
      if (F.alt.input.value.length > 200) fail('alt', 'Use 200 characters or fewer.');
      if (!ok) { const bad = form.querySelector('.bad'); if (bad) bad.focus(); return; }

      saving = true; saveBtn.disabled = true;
      saveBtn.replaceChildren(el('span', { class: 'spinner', 'aria-hidden': 'true' }), 'Saving...');
      const res = await db.from('gallery').update({
        title: title, category: cat, display_order: order ? +order : 0, description: F.desc.input.value.trim() || null,
        alt_text: F.alt.input.value.trim() || null, is_visible: F.vis.input.checked
      }).eq('id', g.id).select('id').maybeSingle();
      saving = false; saveBtn.disabled = false; saveBtn.textContent = 'Save changes';
      if (res.error || !res.data) {
        if (res.error) console.error('[Admin] image save failed:', res.error);
        msg.className = 'alert no'; msg.hidden = false;
        msg.textContent = res.error ? CRUD.saveError(res.error) : 'It was not saved. You may not have permission.';
        return;
      }
      formDlg.close();
      UI.toast('Image updated.', 'ok');
      loadCategories(); load();
    });
    formBody.replaceChildren(form);
    F.title.input.focus();
  }

  // ---------- delete ----------
  async function deleteImage(r, opener) {
    const ok = await CRUD.confirmAction({
      title: 'Delete this image?',
      message: '"' + r.title + '" will be permanently deleted, including the file in storage. This cannot be undone.',
      detail: r.is_visible ? 'It is published, so it will disappear from the public gallery.' : '',
      confirmText: 'Delete image'
    });
    if (!ok) { if (opener && document.contains(opener)) opener.focus(); return; }
    const res = await db.from('gallery').delete().eq('id', r.id).select('id');
    if (res.error) { console.error('[Admin] image delete failed:', res.error); UI.toast(CRUD.saveError(res.error), 'no'); return; }
    if (!res.data || !res.data.length) { UI.toast('It was not deleted. You may not have permission.', 'no'); return; }
    const rm = await MEDIA.remove(r.image_path);
    if (rm.error) { console.error('[Admin] file cleanup failed:', rm.error); UI.toast('The image was deleted, but its file could not be removed from storage.', 'no'); }
    else UI.toast('Image deleted.', 'ok');
    loadCategories(); load();
  }

  // ---------- upload (one or many) ----------
  let batch = [];                                            // [{ file, url, titleInput, descInput, statusEl, li }]
  function freeBatch() { batch.forEach(function (b) { if (b.url) URL.revokeObjectURL(b.url); }); batch = []; }
  const prettyTitle = function (name) { return name.replace(/\.[^.]+$/, '').replace(/[-_]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 150) || 'Untitled'; };

  function openUpload(opener) {
    lastFocus = opener || null;
    freeBatch();
    const F = {
      cat: CRUD.field({ id: 'u-cat', label: 'Category', required: true, maxlength: 60, value: state.cat || '', help: 'Applies to all images in this upload. Pick an existing category or type a new one.' }),
      vis: CRUD.field({ id: 'u-vis', label: 'Publish immediately (visible on the public gallery)', type: 'checkbox', value: true })
    };
    F.cat.input.setAttribute('list', 'cat-list');
    const picker = el('input', { id: 'u-files', type: 'file', accept: MEDIA.ACCEPT, multiple: true });
    const pickerErr = el('div', { class: 'err', 'aria-live': 'polite' });
    const list = el('ul', { class: 'upload-list' });
    const msg = el('div', { class: 'alert', role: 'alert', hidden: true });
    const goBtn = el('button', { class: 'btn btn-primary', type: 'submit', disabled: true }, 'Upload');
    const cancelBtn = el('button', { class: 'btn btn-ghost', type: 'button' }, 'Cancel');
    cancelBtn.addEventListener('click', function () { upDlg.close(); });
    let uploading = false;

    const refreshButton = function () {
      const n = batch.filter(function (b) { return !b.done; }).length;
      goBtn.disabled = uploading || n === 0;
      goBtn.textContent = n === 1 ? 'Upload 1 image' : n > 1 ? 'Upload ' + n + ' images' : 'Upload';
    };

    function addFiles(files) {
      pickerErr.textContent = '';
      const problems = [];
      Array.prototype.forEach.call(files, function (f) {
        if (batch.length >= MAX_BATCH) { problems.push('Only ' + MAX_BATCH + ' images can be uploaded at once.'); return; }
        const p = MEDIA.validate(f);
        if (p) { problems.push(f.name + ': ' + p); return; }
        const item = { file: f, url: URL.createObjectURL(f), done: false };
        item.titleInput = el('input', { type: 'text', maxlength: '150', 'aria-label': 'Title for ' + f.name, value: prettyTitle(f.name) });
        item.descInput = el('input', { type: 'text', maxlength: '1000', 'aria-label': 'Description for ' + f.name, placeholder: 'Description (optional)' });
        item.statusEl = el('div', { class: 'st', text: f.name + ' · ' + MEDIA.niceSize(f.size) });
        const rm = el('button', { class: 'btn btn-danger-ghost btn-sm rm', type: 'button', 'aria-label': 'Remove ' + f.name }, 'Remove');
        item.li = el('li', { class: 'upload-item' }, el('img', { src: item.url, alt: 'Preview of ' + f.name }), el('div', { class: 'fields' }, item.titleInput, item.descInput, item.statusEl), rm);
        rm.addEventListener('click', function () {
          if (uploading) return;
          URL.revokeObjectURL(item.url); item.li.remove(); batch.splice(batch.indexOf(item), 1); refreshButton();
        });
        batch.push(item); list.append(item.li);
      });
      if (problems.length) pickerErr.textContent = problems.join(' ');
      picker.value = '';
      refreshButton();
    }
    picker.addEventListener('change', function () { addFiles(picker.files); });

    const form = el('form', { novalidate: true },
      el('div', { class: 'form-grid' }, F.cat.wrap, F.vis.wrap),
      el('div', { class: 'field' }, el('label', { for: 'u-files', text: 'Choose images (up to ' + MAX_BATCH + ', 5 MB each)' }), picker, pickerErr),
      list, msg, el('div', { class: 'actions' }, goBtn, cancelBtn));

    form.addEventListener('submit', async function (e) {
      e.preventDefault();
      if (uploading) return;
      msg.hidden = true; F.cat.setError('');
      const cat = F.cat.input.value.trim();
      if (!cat || cat.length > 60) { F.cat.setError(!cat ? 'Category is required.' : 'Use 60 characters or fewer.'); F.cat.input.focus(); return; }
      const todo = batch.filter(function (b) { return !b.done; });
      if (!todo.length) return;
      for (let i = 0; i < todo.length; i++) {                // validate titles before uploading anything
        const t = todo[i].titleInput.value.trim();
        if (!t) { todo[i].statusEl.textContent = 'Enter a title.'; todo[i].statusEl.className = 'st bad'; todo[i].titleInput.focus(); return; }
      }
      uploading = true; refreshButton(); cancelBtn.disabled = true;
      let okCount = 0, failCount = 0;
      for (let i = 0; i < todo.length; i++) {
        const it = todo[i], title = it.titleInput.value.trim();
        goBtn.replaceChildren(el('span', { class: 'spinner', 'aria-hidden': 'true' }), 'Uploading ' + (i + 1) + ' of ' + todo.length + '...');
        it.statusEl.className = 'st'; it.statusEl.textContent = 'Uploading...';
        const up = await MEDIA.upload(it.file, 'gallery');
        if (up.error) { failCount++; it.statusEl.className = 'st bad'; it.statusEl.textContent = 'Upload failed: ' + UI.friendlyDbError(up.error); console.error('[Admin] upload failed:', up.error); continue; }
        const ins = await db.from('gallery').insert({
          title: title, description: it.descInput.value.trim() || null, category: cat, image_path: up.path, alt_text: title, is_visible: F.vis.input.checked
        }).select('id').maybeSingle();
        if (ins.error || !ins.data) {
          await MEDIA.remove(up.path);                       // no orphan file
          failCount++; it.statusEl.className = 'st bad';
          it.statusEl.textContent = 'Could not save: ' + (ins.error ? CRUD.saveError(ins.error) : 'You may not have permission.');
          if (ins.error) console.error('[Admin] gallery insert failed:', ins.error);
          continue;
        }
        okCount++; it.done = true; it.statusEl.className = 'st ok'; it.statusEl.textContent = 'Uploaded';
      }
      uploading = false; cancelBtn.disabled = false; refreshButton();
      if (okCount) { UI.toast(okCount + (okCount === 1 ? ' image uploaded.' : ' images uploaded.'), 'ok'); loadCategories(); load(); }
      if (!failCount) { upDlg.close(); }
      else {
        msg.className = 'alert no'; msg.hidden = false;
        msg.textContent = failCount + (failCount === 1 ? ' image' : ' images') + ' could not be uploaded. Fix the problem or remove them, then click Upload again.';
        batch.filter(function (b) { return b.done; }).forEach(function (b) { URL.revokeObjectURL(b.url); b.li.remove(); });
        batch = batch.filter(function (b) { return !b.done; }); refreshButton();
      }
    });

    upBody.replaceChildren(form);
    if (!upDlg.open) upDlg.showModal();
    F.cat.input.focus();
  }

  // ---------- dialogs, filters, buttons ----------
  function wireDialog(dlg, closeBtn, onClose) {
    closeBtn.addEventListener('click', function () { dlg.close(); });
    dlg.addEventListener('click', function (e) { if (e.target === dlg) dlg.close(); });
    dlg.addEventListener('close', function () { if (onClose) onClose(); if (lastFocus && document.contains(lastFocus)) lastFocus.focus(); });
  }
  wireDialog(formDlg, $('form-close'));
  wireDialog(upDlg, $('upload-close'), freeBatch);
  $('add-btn').addEventListener('click', function (e) { openUpload(e.currentTarget); });
  $('f-search').addEventListener('input', UI.debounce(function (e) { state.search = UI.cleanSearch(e.target.value); state.page = 1; load(); }, 350));
  $('f-cat').addEventListener('change', function (e) { state.cat = e.target.value; state.page = 1; load(); });
  $('f-vis').addEventListener('change', function (e) { state.vis = e.target.value; state.page = 1; load(); });
  $('f-clear').addEventListener('click', clearFilters);
  $('filters').addEventListener('submit', function (e) { e.preventDefault(); });

  await loadCategories();
  load();
})();
