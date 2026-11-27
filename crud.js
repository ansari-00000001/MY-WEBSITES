/* crud.js | Phase 4 Step 3 - shared helpers for admin add / edit / delete pages (Classes, Teachers, Students).
   Needs common.js (window.AdminUI) loaded first. */
(function () {
  'use strict';

  const UI = window.AdminUI;
  const el = UI.el;

  // Asks "are you sure?" in a small dialog. Returns a Promise: true = confirmed, false = cancelled.
  // The Cancel button is focused first, so pressing Enter by accident does not delete anything.
  function confirmAction(opts) {
    return new Promise(function (resolve) {
      const dlg = el('dialog', { class: 'modal confirm', 'aria-labelledby': 'confirm-title' });
      const cancel = el('button', { class: 'btn btn-ghost btn-sm', type: 'button' }, opts.cancelText || 'Cancel');
      const ok = el('button', { class: 'btn btn-danger btn-sm', type: 'button' }, opts.confirmText || 'Delete');
      let result = false;
      dlg.append(
        el('div', { class: 'modal-head' }, el('h2', { id: 'confirm-title', text: opts.title })),
        el('div', { class: 'modal-body' },
          el('p', { text: opts.message }),
          opts.detail ? el('p', { class: 'note', text: opts.detail }) : null,
          el('div', { class: 'actions', style: 'margin-top:1rem' }, ok, cancel)));
      ok.addEventListener('click', function () { result = true; dlg.close(); });
      cancel.addEventListener('click', function () { dlg.close(); });
      dlg.addEventListener('click', function (e) { if (e.target === dlg) dlg.close(); });
      dlg.addEventListener('close', function () { dlg.remove(); resolve(result); });
      document.body.append(dlg);
      dlg.showModal();
      cancel.focus();
    });
  }

  // Builds one labelled form field. Returns { wrap, input, setError }.
  function field(o) {
    const wrap = el('div', { class: 'field' + (o.full ? ' full' : '') });
    let input;
    if (o.type === 'select') {
      input = el('select', { id: o.id, name: o.id }, o.options.map(function (op) { return el('option', { value: op[0] }, op[1]); }));
      input.value = o.value === null || o.value === undefined ? '' : o.value;
    } else if (o.type === 'textarea') {
      input = el('textarea', { id: o.id, name: o.id, rows: o.rows || 4, maxlength: o.maxlength });
      input.value = o.value || '';
    } else if (o.type === 'checkbox') {
      input = el('input', { id: o.id, name: o.id, type: 'checkbox' });
      input.checked = !!o.value;
    } else {
      input = el('input', { id: o.id, name: o.id, type: o.type || 'text', maxlength: o.maxlength, min: o.min, max: o.max, autocomplete: 'off' });
      input.value = o.value === null || o.value === undefined ? '' : o.value;
    }
    if (o.required) input.setAttribute('aria-required', 'true');
    const err = el('div', { class: 'err', 'aria-live': 'polite' });
    if (o.type === 'checkbox') wrap.append(el('label', { class: 'check', for: o.id }, input, o.label));
    else wrap.append(el('label', { for: o.id }, o.label + (o.required ? ' *' : '')), input);
    if (o.help) wrap.append(el('div', { class: 'help', text: o.help }));
    wrap.append(err);
    return {
      wrap: wrap, input: input,
      setError: function (msg) {
        input.classList.toggle('bad', !!msg);
        input.setAttribute('aria-invalid', msg ? 'true' : 'false');
        err.textContent = msg || '';
      }
    };
  }

  // Turns a database error into a message a school admin can understand.
  function saveError(error, labels) {
    const code = error && error.code;
    if (code === '23505') return (labels && labels.unique) || 'That value already exists.';
    if (code === '23514' || code === '22P02' || code === '23502') return 'One of the values is not allowed. Please check the form and try again.';
    return UI.friendlyDbError(error);
  }

  window.AdminCrud = { confirmAction: confirmAction, field: field, saveError: saveError };
})();