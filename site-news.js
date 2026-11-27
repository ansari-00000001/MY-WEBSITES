/* site-news.js | Phase 5A - public News & Events
   Three places use this file (it checks which one is on the page):
     #news-list    -> News page: filter All / News / Events, "Load more"
     #home-news    -> Home page: the latest 3 items
     #news-detail  -> news-detail.html?id=...: one full article
   Visitors can only read rows with is_published = true (database rules), so drafts are never returned.
   The query lists column names because visitors are not allowed to read every column. */
(function () {
  'use strict';

  const S = window.Site, el = S.el;
  const db = window.schoolDb;
  const COLS = 'id, title, description, type, category, featured_image_path, event_date, event_time, event_location, published_at, created_at';
  const PAGE = 9;
  const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

  const dateLine = function (n) {
    if (n.type === 'event' && n.event_date) {
      return ['Event: ' + S.formatDateOnly(n.event_date), S.formatTime(n.event_time), n.event_location || ''].filter(Boolean).join(' · ');
    }
    return n.published_at ? 'Published ' + S.formatDate(n.published_at) : '';
  };

  function media(n) {
    const url = S.imageUrl(n.featured_image_path);
    if (!url) return el('div', { class: 'news-ph', 'aria-hidden': 'true', text: n.type === 'event' ? 'Event' : 'News' });
    const img = el('img', { src: url, alt: n.title, loading: 'lazy', width: '800', height: '600' });
    img.addEventListener('error', function () { img.replaceWith(el('div', { class: 'news-ph', 'aria-hidden': 'true', text: 'News' })); });
    return img;
  }

  function card(n) {
    const href = 'news-detail.html?id=' + encodeURIComponent(n.id);
    return el('article', { class: 'card img' },
      el('a', { href: href, tabindex: '-1', 'aria-hidden': 'true' }, media(n)),
      el('div', { class: 'body' },
        el('div', { class: 'tags' }, el('span', { class: 'tag' + (n.type === 'event' ? ' ev' : ''), text: n.type === 'event' ? 'Event' : 'News' }), n.category ? el('span', { class: 'tag', text: n.category }) : null),
        el('h3', { style: 'margin-top:.5rem' }, el('a', { href: href, text: n.title })),
        el('p', { class: 'meta', text: dateLine(n) }),
        el('p', { text: S.excerpt(n.description, 160) }),
        el('a', { class: 'more', href: href, text: 'Read more \u2192' })));
  }

  const skeletons = function (n) { const f = document.createDocumentFragment(); for (let i = 0; i < n; i++) f.append(el('div', { class: 'skel', 'aria-hidden': 'true' })); return f; };
  const stateBox = function (title, text, extra) { return el('div', { class: 'state-box' }, el('h3', { text: title }), el('p', { text: text }), extra || null); };

  function query() {
    return db.from('news').select(COLS, { count: 'exact' }).eq('is_published', true).order('published_at', { ascending: false, nullsFirst: false });
  }

  // ---------- News page ----------
  async function newsPage(list) {
    const filters = document.getElementById('news-filters'), more = document.getElementById('news-more');
    const state = { type: '', offset: 0, total: 0, busy: false, req: 0 };

    ['All', 'News', 'Events'].forEach(function (label, i) {
      const b = el('button', { type: 'button', 'data-f': ['', 'news', 'event'][i], 'aria-pressed': i === 0 ? 'true' : 'false', class: i === 0 ? 'on' : '', text: label });
      b.addEventListener('click', function () {
        Array.prototype.forEach.call(filters.children, function (x) { x.classList.remove('on'); x.setAttribute('aria-pressed', 'false'); });
        b.classList.add('on'); b.setAttribute('aria-pressed', 'true');
        state.type = b.getAttribute('data-f'); reset();
      });
      filters.append(b);
    });

    function reset() { state.offset = 0; state.req++; list.replaceChildren(skeletons(3)); more.replaceChildren(); fetchMore(true); }

    async function fetchMore(first) {
      if (state.busy && !first) return;
      state.busy = true; const myReq = state.req;
      let q = query();
      if (state.type) q = q.eq('type', state.type);
      const res = await q.range(state.offset, state.offset + PAGE - 1);
      if (myReq !== state.req) return;
      state.busy = false;
      if (first) list.replaceChildren();
      if (res.error) {
        console.error('[Site] news failed:', res.error.message);
        const retry = el('button', { class: 'btn btn-navy', type: 'button', text: 'Try again' });
        retry.addEventListener('click', reset);
        list.replaceChildren(stateBox('We could not load the news', 'Please check your internet connection and try again.', retry));
        return;
      }
      state.total = res.count || 0;
      res.data.forEach(function (n) { list.append(card(n)); });
      state.offset += res.data.length;
      if (!state.total) {
        list.replaceChildren(stateBox(state.type === 'event' ? 'No events yet' : state.type === 'news' ? 'No news yet' : 'Nothing published yet', 'Please check back soon.'));
      }
      more.replaceChildren();
      if (state.offset < state.total) {
        const btn = el('button', { class: 'btn btn-navy', type: 'button', text: 'Load more' });
        btn.addEventListener('click', function () { btn.disabled = true; btn.textContent = 'Loading...'; fetchMore(false); });
        more.append(btn);
      }
    }
    reset();
  }

  // ---------- Home page ----------
  async function homeNews(list) {
    list.replaceChildren(skeletons(3));
    const res = await query().limit(3);
    if (res.error) { console.error('[Site] home news failed:', res.error.message); list.replaceChildren(stateBox('News is unavailable right now', 'Please try again later.')); return; }
    list.replaceChildren();
    if (!res.data.length) { list.append(stateBox('No news or events yet', 'Please check back soon.')); return; }
    res.data.forEach(function (n) { list.append(card(n)); });
  }

  // ---------- Detail page ----------
  async function detail(host) {
    const id = new URLSearchParams(window.location.search).get('id') || '';
    const back = el('a', { class: 'btn btn-navy', href: 'news.html', text: '\u2190 Back to news and events' });
    const missing = function () { document.title = 'Not found | ' + document.title.split(' | ').pop(); host.replaceChildren(stateBox('This post is not available', 'It may have been removed or is not published.', back)); };
    if (!UUID_RE.test(id)) { missing(); return; }
    host.replaceChildren(el('div', { class: 'skel', 'aria-hidden': 'true' }));
    const res = await db.from('news').select(COLS).eq('id', id).eq('is_published', true).maybeSingle();
    if (res.error) { console.error('[Site] news detail failed:', res.error.message); host.replaceChildren(stateBox('We could not load this post', 'Please check your internet connection and try again.', back)); return; }
    if (!res.data) { missing(); return; }
    const n = res.data;
    document.title = n.title + ' | ' + document.title.split(' | ').pop();
    const url = S.imageUrl(n.featured_image_path);
    const facts = [];
    if (n.type === 'event') {
      if (n.event_date) facts.push(el('div', null, el('b', { text: 'Date: ' }), S.formatDateOnly(n.event_date)));
      if (n.event_time) facts.push(el('div', null, el('b', { text: 'Time: ' }), S.formatTime(n.event_time)));
      if (n.event_location) facts.push(el('div', null, el('b', { text: 'Location: ' }), n.event_location));
    }
    host.replaceChildren(el('article', { class: 'article' },
      el('div', { class: 'tags' }, el('span', { class: 'tag' + (n.type === 'event' ? ' ev' : ''), text: n.type === 'event' ? 'Event' : 'News' }), n.category ? el('span', { class: 'tag', text: n.category }) : null),
      el('h1', { style: 'margin-top:.6rem;font-size:clamp(1.8rem,4vw,2.6rem)', text: n.title }),
      n.published_at ? el('p', { class: 'meta', text: 'Published ' + S.formatDate(n.published_at) }) : null,
      url ? el('img', { class: 'lead-img', src: url, alt: n.title }) : null,
      facts.length ? el('div', { class: 'facts' }, facts) : null,
      el('div', { class: 'body-text', text: n.description }),
      el('p', { style: 'margin-top:2rem' }, back)));
  }

  if (!db) {
    ['news-list', 'home-news', 'news-detail'].forEach(function (id) {
      const h = document.getElementById(id);
      if (h) h.replaceChildren(stateBox('News is unavailable right now', 'The website is not connected to its database.'));
    });
    return;
  }
  const a = document.getElementById('news-list'), b = document.getElementById('home-news'), c = document.getElementById('news-detail');
  if (a) newsPage(a);
  if (b) homeNews(b);
  if (c) detail(c);
})();
