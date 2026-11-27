/* site-gallery.js | Phase 5B - public gallery
   #gallery-grid -> Gallery page: category filter, "Load more", lightbox
   #home-gallery -> Home page: the first 4 images (the section hides itself if there are none)
   Visitors can only read rows with is_visible = true (database rules), so hidden images are never returned. */
(function () {
  'use strict';

  const S = window.Site, el = S.el;
  const db = window.schoolDb;
  const COLS = 'id, title, description, category, image_path, alt_text, display_order, created_at';
  const PAGE = 24;

  const skeletons = function (n) { const f = document.createDocumentFragment(); for (let i = 0; i < n; i++) f.append(el('div', { class: 'skel', 'aria-hidden': 'true', style: 'min-height:180px;margin-bottom:1rem;break-inside:avoid' })); return f; };
  const stateBox = function (title, text, extra) { return el('div', { class: 'state-box', style: 'column-span:all' }, el('h3', { text: title }), el('p', { text: text }), extra || null); };
  const base = function () { return db.from('gallery').select(COLS, { count: 'exact' }).eq('is_visible', true).order('display_order', { ascending: true }).order('created_at', { ascending: false }); };

  // ---------- lightbox (re-uses the .lb element that is already on every page) ----------
  const lb = document.querySelector('.lb');
  function openLightbox(item) {
    if (!lb) return;
    const img = lb.querySelector('img');
    img.src = item.url; img.alt = item.alt;
    let cap = lb.querySelector('.cap');
    if (!cap) { cap = el('p', { class: 'cap' }); lb.append(cap); }
    cap.textContent = [item.title, item.description].filter(Boolean).join(' \u2014 ');
    lb.classList.add('open');
    const close = lb.querySelector('button'); if (close) close.focus();
  }

  function figure(g) {
    const url = S.imageUrl(g.image_path);
    const alt = g.alt_text || g.title;
    const img = el('img', { src: url, alt: alt, loading: 'lazy', width: '600', height: '450' });
    const fig = el('figure', { 'data-cat': g.category, tabindex: '0', 'aria-label': 'Open ' + g.title }, img, el('figcaption', { text: g.title }));
    img.addEventListener('error', function () { fig.remove(); });
    const open = function () { openLightbox({ url: url, alt: alt, title: g.title, description: g.description }); };
    fig.addEventListener('click', open);
    fig.addEventListener('keydown', function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); open(); } });
    return fig;
  }

  // ---------- Gallery page ----------
  async function galleryPage(grid) {
    const filters = document.querySelector('.filters'), more = document.getElementById('gallery-more');
    const state = { cat: '', offset: 0, total: 0, req: 0, busy: false };

    function reset() { state.offset = 0; state.req++; grid.replaceChildren(skeletons(6)); more.replaceChildren(); fetchMore(true); }

    async function fetchMore(first) {
      if (state.busy && !first) return;
      state.busy = true; const myReq = state.req;
      let q = base(); if (state.cat) q = q.eq('category', state.cat);
      const res = await q.range(state.offset, state.offset + PAGE - 1);
      if (myReq !== state.req) return;
      state.busy = false;
      if (first) grid.replaceChildren();
      if (res.error) {
        console.error('[Site] gallery failed:', res.error.message);
        const retry = el('button', { class: 'btn btn-navy', type: 'button', text: 'Try again' }); retry.addEventListener('click', reset);
        grid.replaceChildren(stateBox('We could not load the gallery', 'Please check your internet connection and try again.', retry));
        return;
      }
      state.total = res.count || 0;
      res.data.forEach(function (g) { grid.append(figure(g)); });
      state.offset += res.data.length;
      if (!state.total) grid.replaceChildren(stateBox('No photos yet', state.cat ? 'There are no photos in this category.' : 'Please check back soon.'));
      more.replaceChildren();
      if (state.offset < state.total) {
        const btn = el('button', { class: 'btn btn-navy', type: 'button', text: 'Load more photos' });
        btn.addEventListener('click', function () { btn.disabled = true; btn.textContent = 'Loading...'; fetchMore(false); });
        more.append(btn);
      }
    }

    // category buttons come from the images that exist (visible ones only)
    const cats = await db.from('gallery').select('category').eq('is_visible', true).limit(1000);
    const names = {};
    ((cats.data) || []).forEach(function (x) { if (x.category) names[x.category] = true; });
    ['All'].concat(Object.keys(names).sort(function (a, b) { return a.localeCompare(b); })).forEach(function (label, i) {
      const b = el('button', { type: 'button', 'data-f': i === 0 ? '' : label, 'aria-pressed': i === 0 ? 'true' : 'false', class: i === 0 ? 'on' : '', text: label });
      b.addEventListener('click', function () {
        Array.prototype.forEach.call(filters.children, function (x) { x.classList.remove('on'); x.setAttribute('aria-pressed', 'false'); });
        b.classList.add('on'); b.setAttribute('aria-pressed', 'true');
        state.cat = b.getAttribute('data-f'); reset();
      });
      filters.append(b);
    });
    reset();
  }

  // ---------- Home page ----------
  async function homeGallery(grid) {
    const section = grid.closest('section');
    const res = await base().limit(4);
    if (res.error) { console.error('[Site] home gallery failed:', res.error.message); if (section) section.hidden = true; return; }
    if (!res.data.length) { if (section) section.hidden = true; return; }
    grid.replaceChildren();
    res.data.forEach(function (g) {
      const img = el('img', { src: S.imageUrl(g.image_path), alt: g.alt_text || g.title, loading: 'lazy', width: '500', height: '500', style: 'border-radius:14px;aspect-ratio:1;object-fit:cover;width:100%' });
      img.addEventListener('error', function () { img.remove(); });
      grid.append(el('a', { href: 'gallery.html', 'aria-label': g.title + ' - open the gallery' }, img));
    });
  }

  if (!db) { const h = document.getElementById('gallery-grid'); if (h) h.replaceChildren(stateBox('The gallery is unavailable right now', 'The website is not connected to its database.')); const s = document.getElementById('home-gallery'); if (s && s.closest('section')) s.closest('section').hidden = true; return; }
  const g1 = document.getElementById('gallery-grid'), g2 = document.getElementById('home-gallery');
  if (g1) galleryPage(g1);
  if (g2) homeGallery(g2);
})();
