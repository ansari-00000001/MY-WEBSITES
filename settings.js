/* settings.js | Phase 5D - Website settings (admin)
   Edits the single row of "school_settings". The public website reads this row (read-only for visitors)
   and shows the values in the header, footer, contact page and home page. Only admins can change it (RLS). */
(async function () {
  'use strict';

  const UI = window.AdminUI, CRUD = window.AdminCrud, MEDIA = window.AdminMedia;
  const session = await UI.initPage();
  if (!session) return;

  const db = window.schoolDb;
  const $ = UI.$, el = UI.el;
  const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  const PHONE_RE = /^[+0-9()\s-]{7,40}$/;
  const host = $('settings-host');

  const loadingBox = function (text) { return el('div', { class: 'state' }, el('div', { class: 'spin', 'aria-hidden': 'true' }), el('p', { text: text })); };
  function isWebUrl(v) { try { const u = new URL(v); return u.protocol === 'https:' || u.protocol === 'http:'; } catch (e) { return false; } }
  function isWhatsapp(v) { return /^\+?[0-9][0-9\s-]{5,18}$/.test(v) || (isWebUrl(v) && v.length <= 100); }
  function sectionTitle(text, note) {
    return el('div', { class: 'full', style: 'margin:1.2rem 0 .5rem' }, el('h3', { style: 'font-size:1.05rem;margin:0', text: text }), el('div', { class: 'help', text: note }));
  }

  async function load() {
    host.replaceChildren(loadingBox('Loading settings...'));
    const r = await db.from('school_settings').select('*').limit(1).maybeSingle();
    if (r.error) {
      console.error('[Admin] settings load failed:', r.error);
      const retry = el('button', { class: 'btn btn-ghost btn-sm', type: 'button' }, 'Try again');
      retry.addEventListener('click', load);
      host.replaceChildren(el('div', { class: 'state' }, el('h3', { text: 'We could not load the settings' }), el('p', { text: UI.friendlyDbError(r.error) }), retry));
      return;
    }
    render(r.data);
  }

  function render(s) {
    const exists = !!s;
    const v = s || {};
    const F = {
      name:  CRUD.field({ id: 's-name', label: 'School name', required: true, maxlength: 150, value: v.school_name || '', full: true }),
      phone: CRUD.field({ id: 's-phone', label: 'School phone', type: 'tel', maxlength: 40, value: v.phone }),
      phone2: CRUD.field({ id: 's-phone2', label: 'Secondary phone (optional)', type: 'tel', maxlength: 40, value: v.phone_secondary }),
      email: CRUD.field({ id: 's-email', label: 'School email', type: 'email', maxlength: 254, value: v.email, full: true }),
      addr:  CRUD.field({ id: 's-addr', label: 'School address', type: 'textarea', rows: 3, maxlength: 500, value: v.address, full: true, help: 'Also used to show the map on the Contact page.' }),
      fb:    CRUD.field({ id: 's-fb', label: 'Facebook link (optional)', type: 'url', maxlength: 300, value: v.facebook_url, help: 'For example https://facebook.com/yourschool' }),
      ig:    CRUD.field({ id: 's-ig', label: 'Instagram link (optional)', type: 'url', maxlength: 300, value: v.instagram_url }),
      yt:    CRUD.field({ id: 's-yt', label: 'YouTube link (optional)', type: 'url', maxlength: 300, value: v.youtube_url }),
      wa:    CRUD.field({ id: 's-wa', label: 'WhatsApp number or link (optional)', maxlength: 100, value: v.whatsapp, help: 'A number such as +92 300 1234567, or a https://wa.me/... link.' }),
      footer: CRUD.field({ id: 's-footer', label: 'Footer description (optional)', type: 'textarea', rows: 3, maxlength: 500, value: v.footer_text, full: true }),
      copy:  CRUD.field({ id: 's-copy', label: 'Copyright text (optional)', maxlength: 200, value: v.copyright_text, full: true, help: 'If empty, the website shows "© year School name. All rights reserved."' }),
      intro: CRUD.field({ id: 's-intro', label: 'Homepage introduction (optional)', type: 'textarea', rows: 3, maxlength: 3000, value: v.homepage_intro, full: true }),
      pname: CRUD.field({ id: 's-pname', label: "Principal's name (optional)", maxlength: 120, value: v.principal_name }),
      pmsg:  CRUD.field({ id: 's-pmsg', label: "Principal's message (optional)", type: 'textarea', rows: 4, maxlength: 5000, value: v.principal_message, full: true })
    };
    const logo = MEDIA.imagePicker({ id: 's-logo', label: 'School logo (optional)', currentPath: v.logo_path, help: 'Square images look best. JPG, PNG, WebP or GIF, up to 5 MB.' });
    const msg = el('div', { class: 'alert', role: 'alert', hidden: true });
    const saveBtn = el('button', { class: 'btn btn-primary', type: 'submit' }, 'Save settings');

    const grid = el('div', { class: 'form-grid' });
    grid.append(sectionTitle('School', 'The name appears in the header, footer and browser tab.'));
    grid.append(F.name.wrap, logo.wrap);
    grid.append(sectionTitle('Contact details', 'Shown in the top bar, footer and Contact page.'));
    ['phone', 'phone2', 'email', 'addr'].forEach(function (k) { grid.append(F[k].wrap); });
    grid.append(sectionTitle('Social media', 'Leave a box empty to hide that link.'));
    ['fb', 'ig', 'yt', 'wa'].forEach(function (k) { grid.append(F[k].wrap); });
    grid.append(sectionTitle('Footer', 'Shown at the bottom of every page.'));
    ['footer', 'copy'].forEach(function (k) { grid.append(F[k].wrap); });
    grid.append(sectionTitle('Home page', 'Leave empty to keep the text already on the page.'));
    ['intro', 'pname', 'pmsg'].forEach(function (k) { grid.append(F[k].wrap); });
    const form = el('form', { class: 'panel', novalidate: true }, grid, msg, el('div', { class: 'actions', style: 'margin-top:1rem' }, saveBtn));

    function validate() {
      let ok = true;
      const fail = function (k, t) { F[k].setError(t); ok = false; };
      Object.keys(F).forEach(function (k) { F[k].setError(''); });
      logo.setError('');
      const name = F.name.input.value.trim();
      if (!name) fail('name', 'School name is required.'); else if (name.length > 150) fail('name', 'Use 150 characters or fewer.');
      ['phone', 'phone2'].forEach(function (k) { const x = F[k].input.value.trim(); if (x && !PHONE_RE.test(x)) fail(k, 'Enter a valid phone number (digits, + ( ) - and spaces).'); });
      const email = F.email.input.value.trim();
      if (email && (!EMAIL_RE.test(email) || email.length > 254)) fail('email', 'Enter a valid email address.');
      if (F.addr.input.value.trim().length > 500) fail('addr', 'Use 500 characters or fewer.');
      ['fb', 'ig', 'yt'].forEach(function (k) {
        const x = F[k].input.value.trim();
        if (x && (!isWebUrl(x) || x.length > 300)) fail(k, 'Enter a full link starting with https:// (or http://).');
      });
      const wa = F.wa.input.value.trim();
      if (wa && !isWhatsapp(wa)) fail('wa', 'Enter a phone number like +92 300 1234567, or a https:// link.');
      if (F.footer.input.value.trim().length > 500) fail('footer', 'Use 500 characters or fewer.');
      if (F.copy.input.value.trim().length > 200) fail('copy', 'Use 200 characters or fewer.');
      if (F.intro.input.value.trim().length > 3000) fail('intro', 'Use 3000 characters or fewer.');
      if (F.pname.input.value.trim().length > 120) fail('pname', 'Use 120 characters or fewer.');
      if (F.pmsg.input.value.trim().length > 5000) fail('pmsg', 'Use 5000 characters or fewer.');
      const file = logo.getFile();
      if (file) { const p = MEDIA.validate(file); if (p) { logo.setError(p); ok = false; } }
      return ok;
    }

    let saving = false;
    form.addEventListener('submit', async function (e) {
      e.preventDefault();
      if (saving) return;
      msg.hidden = true;
      if (!validate()) { const bad = form.querySelector('.bad'); if (bad) bad.focus(); return; }
      const val = function (k) { return F[k].input.value.trim() || null; };
      const payload = {
        school_name: F.name.input.value.trim(), phone: val('phone'), phone_secondary: val('phone2'), email: val('email'), address: val('addr'),
        facebook_url: val('fb'), instagram_url: val('ig'), youtube_url: val('yt'), whatsapp: val('wa'),
        footer_text: val('footer'), copyright_text: val('copy'), homepage_intro: val('intro'), principal_name: val('pname'), principal_message: val('pmsg')
      };

      saving = true; saveBtn.disabled = true;
      saveBtn.replaceChildren(el('span', { class: 'spinner', 'aria-hidden': 'true' }), 'Saving...');
      const done = function () { saving = false; saveBtn.disabled = false; saveBtn.textContent = 'Save settings'; };
      const fail = function (t) { msg.className = 'alert no'; msg.textContent = t; msg.hidden = false; };

      const file = logo.getFile();
      let newPath = null;
      if (file) {
        const up = await MEDIA.upload(file, 'branding');
        if (up.error) { done(); console.error('[Admin] logo upload failed:', up.error); fail('The logo could not be uploaded: ' + UI.friendlyDbError(up.error)); return; }
        newPath = up.path; payload.logo_path = newPath;
      } else if (logo.removeRequested()) {
        payload.logo_path = null;
      }

      const res = await (exists ? db.from('school_settings').update(payload).eq('id', s.id) : db.from('school_settings').insert(payload)).select('id').maybeSingle();
      if (res.error || !res.data) {
        if (newPath) await MEDIA.remove(newPath);
        done();
        if (res.error) console.error('[Admin] settings save failed:', res.error);
        fail(res.error ? CRUD.saveError(res.error) : 'The settings were not saved. You may not have permission.');
        return;
      }
      if (exists && v.logo_path && (newPath || logo.removeRequested())) await MEDIA.remove(v.logo_path);
      try { localStorage.removeItem('siteSettingsV1'); } catch (err) { /* cache is optional */ }
      done();
      UI.toast('Settings saved. The website will show them on the next page load.', 'ok');
      load();                                                // reload so the form shows exactly what is stored
    });

    host.replaceChildren(exists ? el('span') : el('div', { class: 'alert info', text: 'No settings row exists yet. Saving will create it.' }), form);
  }

  load();
})();
