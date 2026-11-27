/* =====================================================================
   supabase.js  |  Phase 3 - Supabase connection (public pages)
   ONLY the Project URL and the anon / publishable key go here.
   NEVER paste the "service_role" key in this file or anywhere in the website.
   ===================================================================== */
(function () {
  'use strict';

  // >>> replace these two values with YOUR project's values <<<
  const SUPABASE_URL = 'https://lwtzlftolbhmgdgjxgcr.supabase.co';        // e.g. https://abcdefgh.supabase.co
  const SUPABASE_ANON_KEY = 'sb_publishable_eijZCw8QTajuHb07oXbmkw_ywQ4EAPg'; // the "anon" / "publishable" key

  const configured =
    /^https:\/\/[a-z0-9-]+\.supabase\.co$/i.test(SUPABASE_URL) &&
    SUPABASE_ANON_KEY.length > 40 &&
    !SUPABASE_ANON_KEY.includes('PASTE_');

  if (!window.supabase || typeof window.supabase.createClient !== 'function') {
    console.error('[School] Supabase library did not load. Check your internet connection and the <script> tag order.');
    return;
  }
  if (!configured) {
    console.error('[School] supabase.js is not configured yet. Add your Project URL and anon key.');
    window.schoolDb = null;
    return;
  }

  // One shared client for every page script (contact.js, admissions.js, ...)
  window.schoolDb = window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

  // Quick self-test: shows a message in the browser console (F12 > Console).
  window.schoolDb
    .from('school_settings')
    .select('school_name')
    .limit(1)
    .then(({ data, error }) => {
      if (error) console.error('[School] Supabase reached, but the test failed:', error.message);
      else console.info('[School] Supabase connected OK. School name in database:', data && data[0] ? data[0].school_name : '(none)');
    });
})();