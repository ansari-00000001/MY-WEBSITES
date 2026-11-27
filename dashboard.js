/* dashboard.js | Phase 4 Step 1 - dashboard foundation
   1) blocks everyone except verified admins  2) fills the profile area  3) logout
   4) mobile sidebar  5) loads the overview numbers from Supabase (read-only counts) */
(async function () {
  'use strict';

  const session = await window.AdminAuth.requireAdmin();   // redirects away if not an admin
  if (!session) return;

  const profile = session.profile;
  const $ = function (id) { return document.getElementById(id); };

  // ---------- profile area (textContent only: never inject user text as HTML) ----------
  const displayName = (profile.full_name || '').trim() || profile.email || session.user.email || 'Admin';
  $('profile-name').textContent = displayName;
  $('profile-avatar').textContent = displayName.charAt(0).toUpperCase();
  $('welcome-name').textContent = displayName.split(' ')[0].split('@')[0];

  // ---------- logout ----------
  document.querySelectorAll('[data-logout]').forEach(function (btn) {
    btn.addEventListener('click', async function () {
      if (btn.disabled) return;
      btn.disabled = true;
      await window.AdminAuth.logout();
    });
  });

  // ---------- mobile sidebar ----------
  const sidebar = $('sidebar'), overlay = $('overlay'), menuBtn = $('menu-btn');
  function setSidebar(open) {
    sidebar.classList.toggle('open', open);
    overlay.classList.toggle('open', open);
    menuBtn.setAttribute('aria-expanded', open ? 'true' : 'false');
    if (open) sidebar.querySelector('a, button').focus(); else if (document.activeElement && sidebar.contains(document.activeElement)) menuBtn.focus();
  }
  menuBtn.addEventListener('click', function () { setSidebar(!sidebar.classList.contains('open')); });
  overlay.addEventListener('click', function () { setSidebar(false); });
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape') setSidebar(false); });

  // ---------- overview numbers ----------
  // head:true + count:'exact' asks only for the COUNT, no rows are downloaded.
  // Every query is protected by RLS: it only succeeds because this user is an admin.
  const db = window.schoolDb;
  const stats = [
    { id: 'stat-students',   table: 'students' },
    { id: 'stat-teachers',   table: 'teachers' },
    { id: 'stat-admissions', table: 'admissions' },
    { id: 'stat-pending',    table: 'admissions', filter: function (q) { return q.eq('status', 'pending'); } },
    { id: 'stat-news',       table: 'news', filter: function (q) { return q.eq('is_published', true); } },
    { id: 'stat-messages',   table: 'contact_messages' }
  ];

  const results = await Promise.allSettled(stats.map(async function (s) {
    let query = db.from(s.table).select('id', { count: 'exact', head: true });
    if (s.filter) query = s.filter(query);
    const { count, error } = await query;
    if (error) throw error;
    return count;
  }));

  let failed = 0;
  results.forEach(function (r, i) {
    const el = $(stats[i].id);
    el.classList.remove('skeleton');
    if (r.status === 'fulfilled' && typeof r.value === 'number') {
      el.textContent = r.value.toLocaleString();
    } else {
      failed++;
      el.textContent = '-';
      console.error('[Admin] could not load ' + stats[i].table + ':', r.reason);
    }
  });
  if (failed) {
    const note = $('stats-alert');
    note.textContent = 'Some numbers could not be loaded. Check your internet connection and refresh the page.';
    note.hidden = false;
  }
})();