/* site.js | Phase 5 - public website: shows the values saved in Admin > Website settings
   (name, logo, phone, email, address, social links, footer, copyright, home text) and
   provides small helpers (window.Site) for the news and gallery scripts.
   It only READS the "school_settings" table (visitors may read it, nobody but admins may change it).
   Text is always inserted with textContent, never as HTML, and links must start with http(s). */
(function () {
  'use strict';

  const CACHE_KEY = 'siteSettingsV1';
  const BUCKET = 'school-media';
  const COLUMNS = 'school_name, logo_path, address, phone, phone_secondary, email, facebook_url, instagram_url, youtube_url, whatsapp, footer_text, copyright_text, homepage_intro, principal_name, principal_message';

  // ---------- helpers shared with news.js and gallery.js ----------
  function el(tag, attrs) {
    const node = document.createElement(tag);
    if (attrs) Object.keys(attrs).forEach(function (k) {
      const v = attrs[k];
      if (v === null || v === undefined || v === false) return;
      if (k === 'class') node.className = v; else if (k === 'text') node.textContent = v; else node.setAttribute(k, v === true ? '' : v);
    });
    for (let i = 2; i < arguments.length; i++) [].concat(arguments[i]).forEach(function (c) {
      if (c === null || c === undefined || c === false) return;
      node.append(c.nodeType ? c : document.createTextNode(String(c)));
    });
    return node;
  }
  function safeUrl(u) {
    try { const x = new URL(String(u || '').trim()); return x.protocol === 'https:' || x.protocol === 'http:' ? x.href : ''; } catch (e) { return ''; }
  }
  function imageUrl(path) {
    if (!path || !window.schoolDb) return '';
    return window.schoolDb.storage.from(BUCKET).getPublicUrl(path).data.publicUrl;
  }
  function formatDate(iso) {
    const d = new Date(iso);
    return isNaN(d.getTime()) ? '' : d.toLocaleDateString(undefined, { year: 'numeric', month: 'long', day: 'numeric' });
  }
  function formatDateOnly(text) {
    const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(text || '');
    return m ? new Date(+m[1], +m[2] - 1, +m[3]).toLocaleDateString(undefined, { weekday: 'short', year: 'numeric', month: 'long', day: 'numeric' }) : '';
  }
  function formatTime(text) {
    const m = /^(\d{2}):(\d{2})/.exec(text || '');
    if (!m) return '';
    return new Date(2000, 0, 1, +m[1], +m[2]).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
  }
  function excerpt(text, n) {
    const flat = String(text || '').replace(/\s+/g, ' ').trim();
    return flat.length > n ? flat.slice(0, n).replace(/\s+\S*$/, '') + '...' : flat;
  }
  window.Site = { el: el, safeUrl: safeUrl, imageUrl: imageUrl, formatDate: formatDate, formatDateOnly: formatDateOnly, formatTime: formatTime, excerpt: excerpt };

  // ---------- applying the settings ----------
  function setLastText(node, text) {                        // replaces the text but keeps icons / child elements
    let target = null;
    node.childNodes.forEach(function (c) { if (c.nodeType === 3 && c.textContent.trim() !== '') target = c; });
    if (!target) { target = document.createTextNode(''); node.append(target); }
    target.textContent = text;
  }
  const all = function (sel) { return Array.prototype.slice.call(document.querySelectorAll(sel)); };

  function socialLinks(s) {
    const list = [];
    const add = function (label, url) { const u = safeUrl(url); if (u) list.push([label, u]); };
    add('Facebook', s.facebook_url); add('Instagram', s.instagram_url); add('YouTube', s.youtube_url);
    const wa = String(s.whatsapp || '').trim();
    if (wa) {
      const link = /^https?:/i.test(wa) ? safeUrl(wa) : (wa.replace(/\D/g, '').length >= 7 ? 'https://wa.me/' + wa.replace(/\D/g, '') : '');
      if (link) list.push(['WhatsApp', link]);
    }
    return list;
  }

  function apply(s) {
    if (!s) return;
    const name = (s.school_name || '').trim();

    if (name) {
      all('.brand').forEach(function (b) { setLastText(b, name); b.setAttribute('aria-label', name + ' home'); });
      all('.site-footer .grid > div:first-child h3').forEach(function (h) { h.textContent = name; });
      const parts = document.title.split(' | ');
      document.title = parts.length > 1 ? parts.slice(0, -1).join(' | ') + ' | ' + name : name;
    }

    // logo (replaces the icon inside the header logo box)
    const logoUrl = imageUrl(s.logo_path);
    if (logoUrl) all('.brand .logo').forEach(function (box) {
      const img = el('img', { src: logoUrl, alt: '', width: '44', height: '44', style: 'width:100%;height:100%;object-fit:contain;border-radius:inherit;background:#fff' });
      img.addEventListener('error', function () { img.remove(); });
      box.replaceChildren(img);
    });

    // top bar: phone, email, address
    const bar = all('.topbar span');
    if (s.phone && bar[0]) setLastText(bar[0], s.phone);
    if (s.email && bar[1]) setLastText(bar[1], s.email);
    if (s.address && bar[2]) setLastText(bar[2], s.address);

    // footer description + contact column
    const foot = document.querySelector('.site-footer .grid > div:first-child p');
    if (foot && s.footer_text) foot.textContent = s.footer_text;
    const contactCol = document.querySelector('.site-footer .grid > div:last-child');
    if (contactCol && (s.address || s.phone || s.email)) {
      const p = contactCol.querySelector('p');
      if (p) {
        p.replaceChildren();
        const lines = [s.address, [s.phone, s.phone_secondary].filter(Boolean).join(' / '), s.email].filter(Boolean);
        lines.forEach(function (line, i) { if (i) p.append(document.createElement('br')); p.append(document.createTextNode(line)); });
      }
    }

    // copyright
    const copy = document.querySelector('.site-footer .copy');
    if (copy) copy.textContent = (s.copyright_text || '').trim() || ('\u00A9 ' + new Date().getFullYear() + ' ' + (name || document.title.split(' | ').pop()) + '. All rights reserved.');

    // social links in the footer (first column) and on the contact page
    const links = socialLinks(s);
    const firstCol = document.querySelector('.site-footer .grid > div:first-child');
    if (firstCol) {
      const old = firstCol.querySelector('.social'); if (old) old.remove();
      if (links.length) {
        const row = el('div', { class: 'social' });
        links.forEach(function (l) { row.append(el('a', { href: l[1], target: '_blank', rel: 'noopener noreferrer', 'aria-label': l[0], text: l[0] })); });
        firstCol.append(row);
      }
    }
    all('main p.meta').forEach(function (p) {
      if (!/Facebook/.test(p.textContent) || !document.querySelector('iframe.map')) return;
      p.replaceChildren();
      if (!links.length) { p.textContent = ''; return; }
      p.append(document.createTextNode('Follow us: '));
      links.forEach(function (l, i) {
        if (i) p.append(document.createTextNode(' | '));
        p.append(el('a', { href: l[1], target: '_blank', rel: 'noopener noreferrer', style: 'text-decoration:underline', text: l[0] }));
      });
    });

    // contact page / home page contact cards
    all('.card').forEach(function (card) {
      const h = card.querySelector('h3'), p = card.querySelector('p');
      if (!h || !p) return;
      const t = h.textContent.trim();
      if (t === 'Visit us' && s.address) p.textContent = s.address;
      if (t === 'Call us' && s.phone) p.textContent = [s.phone, s.phone_secondary].filter(Boolean).join(' / ');
      if (t === 'Email us' && s.email) p.textContent = s.email;
    });

    // map follows the address
    const map = document.querySelector('iframe.map');
    if (map && s.address) map.src = 'https://www.google.com/maps?q=' + encodeURIComponent(s.address) + '&output=embed';

    // home / about text
    const hero = document.querySelector('.hero p');
    if (hero && s.homepage_intro) hero.textContent = s.homepage_intro;
    const quote = document.querySelector('main .quote');
    if (quote && s.principal_message) quote.textContent = s.principal_message;
    const who = document.querySelector('.split .meta');
    if (who && s.principal_name) who.textContent = s.principal_name + ', Principal';
  }

  function readCache() { try { return JSON.parse(localStorage.getItem(CACHE_KEY)); } catch (e) { return null; } }
  function writeCache(s) { try { localStorage.setItem(CACHE_KEY, JSON.stringify(s)); } catch (e) { /* storage may be blocked */ } }

  async function init() {
    const cached = readCache();
    if (cached) apply(cached);                              // instant: avoids a flash of the old text
    if (!window.schoolDb) return;
    try {
      const res = await window.schoolDb.from('school_settings').select(COLUMNS).limit(1).maybeSingle();
      if (res.error) { console.error('[Site] settings could not be loaded:', res.error.message); return; }
      if (res.data) { writeCache(res.data); if (JSON.stringify(res.data) !== JSON.stringify(cached)) apply(res.data); }
    } catch (e) { console.error('[Site] settings error:', e); }
  }
  init();
})();
