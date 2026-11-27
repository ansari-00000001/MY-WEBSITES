/* =====================================================================
   auth.js  |  Phase 4 - Admin authentication (login page + protected pages)
   Uses Supabase Auth (email + password). Uses the shared client from supabase.js.
   IMPORTANT: the checks here only control what the page SHOWS. The real protection
   is in the database: Row Level Security only gives data to users whose profile
   role is 'admin' (see is_admin() in supabase_setup.sql).
   ===================================================================== */
(function () {
  'use strict';

  const db = window.schoolDb;
  const PAGE_LOGIN = 'login.html';
  const PAGE_DASHBOARD = 'dashboard.html';
  const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

  // Fixed messages for ?reason=... (the URL value is only used as a lookup key, never printed)
  const REASONS = {
    loggedout: ['ok', 'You have been signed out.'],
    expired:   ['info', 'Your session has ended. Please sign in again.'],
    denied:    ['no', 'That account does not have admin access.'],
    error:     ['no', 'We could not verify your access. Check your internet connection and try again.'],
    config:    ['no', 'The website is not connected to Supabase yet. Check assets/js/supabase.js.']
  };

  const $ = function (id) { return document.getElementById(id); };
  const go = function (page) { window.location.replace(page); };
  function pageReady() { document.body.classList.remove('auth-loading'); document.body.classList.add('ready'); }

  async function safeSignOut() {
    try { await db.auth.signOut({ scope: 'local' }); } catch (e) { console.error('[Admin] signOut failed:', e); }
  }

  // Reads the user's own row in "profiles" (allowed by the profiles_select_own policy).
  // Returns { profile } for an active admin, { profile: null } for anyone else, { error } if the check itself failed.
  async function fetchAdminProfile(userId) {
    const { data, error } = await db.from('profiles')
      .select('id, email, full_name, role, is_active').eq('id', userId).maybeSingle();
    if (error) { console.error('[Admin] profile check failed:', error.message); return { error: error }; }
    if (data && data.role === 'admin' && data.is_active === true) return { profile: data };
    return { profile: null };
  }

  // Asks the Supabase server whether the stored session is still valid (not just the browser copy).
  async function getVerifiedUser() {
    const { data: s } = await db.auth.getSession();
    if (!s || !s.session) return { user: null, reason: null };
    const { data, error } = await db.auth.getUser();
    if (error || !data || !data.user) return { user: null, reason: 'expired' };
    return { user: data.user, reason: null };
  }

  // ---------- used by dashboard.js (every protected page) ----------
  async function requireAdmin() {
    if (!db) { go(PAGE_LOGIN + '?reason=config'); return null; }
    const { user, reason } = await getVerifiedUser();
    if (!user) { go(PAGE_LOGIN + (reason ? '?reason=' + reason : '')); return null; }

    const result = await fetchAdminProfile(user.id);
    if (result.error) { go(PAGE_LOGIN + '?reason=error'); return null; }
    if (!result.profile) { await safeSignOut(); go(PAGE_LOGIN + '?reason=denied'); return null; }

    // Signed out in another tab -> leave this page too
    db.auth.onAuthStateChange(function (event) { if (event === 'SIGNED_OUT') go(PAGE_LOGIN + '?reason=loggedout'); });
    // Back button after logout must not show a cached dashboard
    window.addEventListener('pageshow', function (e) { if (e.persisted) window.location.reload(); });

    pageReady();
    return { user: user, profile: result.profile };
  }

  async function logout() {
    await safeSignOut();
    go(PAGE_LOGIN + '?reason=loggedout');
  }

  function friendlyLoginError(error) {
    if (!navigator.onLine) return 'You appear to be offline. Check your internet connection and try again.';
    const msg = ((error && error.message) || '').toLowerCase();
    const code = error && error.code;
    if (error && error.status === 429 || code === 'over_request_rate_limit') return 'Too many attempts. Please wait a few minutes and try again.';
    if (code === 'email_not_confirmed' || msg.includes('not confirmed')) return 'This email address has not been confirmed yet. Ask the site owner to confirm it.';
    if (code === 'invalid_credentials' || msg.includes('invalid login')) return 'Incorrect email or password.';
    if (msg.includes('failed to fetch') || msg.includes('network')) return 'We could not reach the server. Check your internet connection and try again.';
    return 'Sign in failed. Please try again.';
  }

  async function login(email, password) {
    const { data, error } = await db.auth.signInWithPassword({ email: email, password: password });
    if (error) return { ok: false, message: friendlyLoginError(error) };
    const result = await fetchAdminProfile(data.user.id);
    if (result.error) { await safeSignOut(); return { ok: false, message: REASONS.error[1] }; }
    if (!result.profile) { await safeSignOut(); return { ok: false, message: 'This account does not have admin access.' }; }
    return { ok: true };
  }

  window.AdminAuth = { requireAdmin: requireAdmin, logout: logout };

  // ---------- login page ----------
  async function initLoginPage() {
    const form = $('login-form');
    if (!form) return;
    const box = $('login-alert');
    const button = form.querySelector('button[type="submit"]');
    const buttonText = button.textContent;
    const emailField = $('email');
    const passField = $('password');
    let busy = false, fails = 0, lockedUntil = 0;

    const showAlert = function (type, text) { box.className = 'alert ' + type; box.textContent = text; box.hidden = false; };
    const setError = function (field, msg) {
      field.classList.toggle('bad', !!msg); field.setAttribute('aria-invalid', msg ? 'true' : 'false');
      const e = field.closest('.field').querySelector('.err'); if (e) e.textContent = msg;
    };

    // Show/hide password
    const toggle = $('pw-toggle');
    toggle.addEventListener('click', function () {
      const show = passField.type === 'password';
      passField.type = show ? 'text' : 'password';
      toggle.textContent = show ? 'Hide' : 'Show';
      toggle.setAttribute('aria-pressed', show ? 'true' : 'false');
      toggle.setAttribute('aria-label', show ? 'Hide password' : 'Show password');
    });

    if (!db) { showAlert('no', REASONS.config[1]); button.disabled = true; pageReady(); return; }

    // Already signed in as an admin? Go straight to the dashboard.
    try {
      const { user } = await getVerifiedUser();
      if (user) {
        const result = await fetchAdminProfile(user.id);
        if (result.profile) { go(PAGE_DASHBOARD); return; }
        if (!result.error) await safeSignOut();            // signed in but not an admin: clear it
      }
    } catch (e) { console.error('[Admin] session check failed:', e); }

    const reason = REASONS[new URLSearchParams(window.location.search).get('reason')];
    if (reason) { showAlert(reason[0], reason[1]); history.replaceState(null, '', window.location.pathname); }
    pageReady();

    [emailField, passField].forEach(function (f) {
      f.addEventListener('input', function () { if (f.classList.contains('bad')) setError(f, ''); });
    });

    form.addEventListener('submit', async function (event) {
      event.preventDefault();
      if (busy) return;                                      // block double submits
      box.hidden = true;

      const wait = Math.ceil((lockedUntil - Date.now()) / 1000);
      if (wait > 0) { showAlert('no', 'Too many failed attempts. Please wait ' + wait + ' seconds.'); return; }

      const email = emailField.value.trim().toLowerCase();
      const password = passField.value;                      // never trimmed
      let ok = true;
      if (!EMAIL_RE.test(email) || email.length > 254) { setError(emailField, 'Enter a valid email address.'); ok = false; } else setError(emailField, '');
      if (!password) { setError(passField, 'Enter your password.'); ok = false; } else setError(passField, '');
      if (!ok) { (emailField.classList.contains('bad') ? emailField : passField).focus(); return; }

      busy = true; button.disabled = true;
      button.innerHTML = '<span class="spinner" aria-hidden="true"></span>Signing in...';
      let redirecting = false;
      try {
        const res = await login(email, password);
        if (res.ok) { redirecting = true; go(PAGE_DASHBOARD); return; }
        fails++;
        if (fails >= 5) { lockedUntil = Date.now() + 30000; fails = 0; }
        showAlert('no', res.message);
        passField.value = ''; passField.focus();
      } catch (error) {
        console.error('[Admin] login error:', error);
        showAlert('no', 'Something went wrong. Please try again.');
      } finally {
        if (!redirecting) { busy = false; button.disabled = false; button.textContent = buttonText; }
      }
    });
  }

  initLoginPage();
})();