/* media.js | Phase 5 - image upload helpers shared by News, Gallery and Settings.
   Uses the existing public Storage bucket "school-media". Only admins can upload or delete
   (storage policies in supabase_setup.sql); everyone can view an image by its public link. */
(function () {
  'use strict';

  const UI = window.AdminUI, el = UI.el;
  const BUCKET = 'school-media';
  const MAX_BYTES = 5 * 1024 * 1024;                       // same limit as the bucket
  const EXT = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/gif': 'gif' };
  const ACCEPT = 'image/jpeg,image/png,image/webp,image/gif';

  function validate(file) {
    if (!file) return 'Choose an image first.';
    if (!EXT[file.type]) return 'Only JPG, PNG, WebP or GIF images are allowed.';
    if (file.size === 0) return 'This file is empty.';
    if (file.size > MAX_BYTES) return 'Each image must be 5 MB or smaller.';
    return '';
  }

  function url(path) {
    if (!path) return '';
    return window.schoolDb.storage.from(BUCKET).getPublicUrl(path).data.publicUrl;
  }

  // Uploads under  <folder>/<random-name>.<ext>  (the name is random, so the file name typed by a user is never trusted)
  async function upload(file, folder) {
    const problem = validate(file);
    if (problem) return { error: { message: problem } };
    const id = window.crypto && crypto.randomUUID ? crypto.randomUUID() : Date.now() + '-' + Math.random().toString(36).slice(2);
    const path = folder + '/' + id + '.' + EXT[file.type];
    const res = await window.schoolDb.storage.from(BUCKET).upload(path, file, { contentType: file.type, cacheControl: '3600', upsert: false });
    return res.error ? { error: res.error } : { path: path };
  }

  async function remove(paths) {
    const list = [].concat(paths).filter(Boolean);
    if (!list.length) return {};
    const res = await window.schoolDb.storage.from(BUCKET).remove(list);
    return res.error ? { error: res.error } : {};
  }

  function niceSize(bytes) { return bytes < 1048576 ? Math.max(1, Math.round(bytes / 1024)) + ' KB' : (bytes / 1048576).toFixed(1) + ' MB'; }

  // A single-image field with live preview and a "remove" tick box.
  // Returns { wrap, getFile(), removeRequested(), setError(msg), input }
  function imagePicker(o) {
    const wrap = el('div', { class: 'field full' });
    const input = el('input', { id: o.id, type: 'file', accept: ACCEPT });
    const preview = el('img', { class: 'img-preview', alt: 'Image preview', hidden: true });
    const err = el('div', { class: 'err', 'aria-live': 'polite' });
    let objectUrl = null, removeBox = null;

    function showCurrent() {
      if (o.currentPath && !(removeBox && removeBox.checked)) { preview.src = url(o.currentPath); preview.hidden = false; }
      else { preview.removeAttribute('src'); preview.hidden = true; }
    }
    wrap.append(el('label', { for: o.id, text: o.label }), input, preview);
    if (o.help) wrap.append(el('div', { class: 'help', text: o.help }));
    if (o.currentPath) {
      removeBox = el('input', { id: o.id + '-remove', type: 'checkbox' });
      wrap.append(el('label', { class: 'check', for: o.id + '-remove' }, removeBox, 'Remove the current image'));
      removeBox.addEventListener('change', showCurrent);
    }
    wrap.append(err);
    showCurrent();

    input.addEventListener('change', function () {
      if (objectUrl) { URL.revokeObjectURL(objectUrl); objectUrl = null; }
      const f = input.files[0];
      if (!f) { err.textContent = ''; showCurrent(); return; }
      const problem = validate(f);
      err.textContent = problem;
      if (problem) { input.value = ''; showCurrent(); return; }
      objectUrl = URL.createObjectURL(f);
      preview.src = objectUrl; preview.hidden = false;
      if (removeBox) removeBox.checked = false;
    });

    return {
      wrap: wrap, input: input,
      getFile: function () { return input.files[0] || null; },
      removeRequested: function () { return !!(removeBox && removeBox.checked); },
      setError: function (m) { err.textContent = m || ''; }
    };
  }

  window.AdminMedia = { BUCKET: BUCKET, ACCEPT: ACCEPT, validate: validate, url: url, upload: upload, remove: remove, niceSize: niceSize, imagePicker: imagePicker };
})();
