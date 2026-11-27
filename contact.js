/* =====================================================================
   contact.js  |  Phase 3 Step 2 - Contact form -> Supabase "contact_messages"
   - validates every field, blocks bots (honeypot), blocks double submits
   - inserts ONLY name, email, subject, message (is_read, id, dates are set by the database)
   - never uses .select() after insert (visitors are not allowed to read messages back)
   ===================================================================== */
(function () {
  'use strict';

  const form = document.getElementById('contact-form');
  if (!form) return;

  const alertBox = form.parentElement.querySelector('.alert');
  const button = form.querySelector('button[type="submit"]');
  const buttonText = button.textContent;
  const COOLDOWN_MS = 30000;           // wait 30 seconds between messages
  const STORAGE_KEY = 'contactLastSent';
  let submitting = false;

  // Same limits as the database constraints in supabase_setup.sql
  const rules = {
    name:    { min: 2,  max: 120,  label: 'Your name' },
    email:   { min: 5,  max: 254,  label: 'Email' },
    phone:   { max: 20,  label: 'Phone', optional: true },
    subject: { min: 3,  max: 200,  label: 'Subject', optional: true },
    message: { min: 10, max: 5000, label: 'Message' }
  };
  const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  const PHONE_RE = /^[+0-9()\s-]{7,20}$/;

  // ---------- small helpers ----------
  function validateField(field) {
    const rule = rules[field.name];
    const value = field.value.trim();
    let msg = '';
    if (!value) msg = rule.optional ? '' : rule.label + ' is required.';
    else if (rule.min && value.length < rule.min) msg = rule.label + ' must be at least ' + rule.min + ' characters.';
    else if (value.length > rule.max) msg = rule.label + ' must be ' + rule.max + ' characters or fewer.';
    else if (field.name === 'email' && !EMAIL_RE.test(value)) msg = 'Enter a valid email address, like name@example.com.';
    else if (field.name === 'phone' && !PHONE_RE.test(value)) msg = 'Enter a valid phone number (7 to 20 digits; you may use + ( ) - and spaces).';
    showFieldError(field, msg);
    return !msg;
  }

  function showFieldError(field, msg) {
    field.classList.toggle('bad', !!msg);
    field.setAttribute('aria-invalid', msg ? 'true' : 'false');
    const err = field.parentElement.querySelector('.err');
    if (err) err.textContent = msg;
  }

  function showAlert(type, text) {
    alertBox.className = 'alert ' + type;               // "alert ok" or "alert no" (styles already in style.css)
    alertBox.setAttribute('role', type === 'ok' ? 'status' : 'alert');
    alertBox.textContent = text;
    alertBox.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }

  function setLoading(on) {
    submitting = on;
    button.disabled = on;
    button.setAttribute('aria-busy', on ? 'true' : 'false');
    if (on) {
      button.innerHTML = '<span class="spinner" aria-hidden="true"></span>Sending...';
    } else {
      button.textContent = buttonText;
    }
  }

  function secondsLeftInCooldown() {
    try {
      const last = Number(sessionStorage.getItem(STORAGE_KEY) || 0);
      return Math.max(0, Math.ceil((last + COOLDOWN_MS - Date.now()) / 1000));
    } catch (e) { return 0; }
  }

  function friendlyError(error) {
    if (!navigator.onLine) return 'You appear to be offline. Check your internet connection and try again.';
    const code = error && error.code;
    const msg = ((error && error.message) || '').toLowerCase();
    if (msg.includes('failed to fetch') || msg.includes('network')) return 'We could not reach the server. Check your internet connection and try again.';
    if (code === '23514') return 'One of the fields is too short, too long or in the wrong format. Please check your message and try again.';
    if (code === '42501' || code === 'PGRST301' || msg.includes('row-level security')) return 'The message could not be sent because of a permission problem. Please contact the school by phone instead.';
    return 'Something went wrong and your message was not sent. Please try again in a few minutes.';
  }

  // ---------- live validation ----------
  form.querySelectorAll('input[name], textarea[name]').forEach(function (field) {
    if (!rules[field.name]) return;
    field.addEventListener('blur', function () { validateField(field); });
    field.addEventListener('input', function () { if (field.classList.contains('bad')) validateField(field); });
  });

  // ---------- submit ----------
  form.addEventListener('submit', async function (event) {
    event.preventDefault();
    if (submitting) return;                                  // block double clicks / Enter key repeats

    // Honeypot: real people never see this field. If it is filled, a bot did it.
    // We pretend everything worked so the bot learns nothing, but send nothing.
    if (form.elements['website'] && form.elements['website'].value.trim() !== '') {
      showAlert('ok', 'Thank you! Your message has been sent. We will reply as soon as we can.');
      form.reset();
      return;
    }

    const wait = secondsLeftInCooldown();
    if (wait > 0) {
      showAlert('no', 'You already sent a message a moment ago. Please wait ' + wait + ' seconds before sending another.');
      return;
    }

    const fields = Array.from(form.querySelectorAll('input[name], textarea[name]')).filter(function (f) { return rules[f.name]; });
    const invalid = fields.filter(function (f) { return !validateField(f); });
    if (invalid.length) {
      invalid[0].focus();
      showAlert('no', 'Please fix the highlighted fields and try again.');
      return;
    }

    if (!window.schoolDb) {
      showAlert('no', 'The contact service is not available right now. Please call the school instead.');
      return;
    }

    setLoading(true);
    alertBox.className = 'alert';                            // hide old message
    alertBox.textContent = '';

    // Only these columns are allowed for visitors. NO .select() here - visitors cannot read the table.
    const payload = {
      name:    form.elements['name'].value.trim(),
      email:   form.elements['email'].value.trim(),
      phone:   form.elements['phone'].value.trim() || null,         // optional
      subject: form.elements['subject'].value.trim() || null,       // optional
      message: form.elements['message'].value.trim()
    };

    try {
      const { error } = await window.schoolDb.from('contact_messages').insert(payload);
      if (error) throw error;

      try { sessionStorage.setItem(STORAGE_KEY, String(Date.now())); } catch (e) { /* storage may be blocked: ignore */ }
      form.reset();
      fields.forEach(function (f) { showFieldError(f, ''); });
      showAlert('ok', 'Thank you! Your message has been sent. We will reply as soon as we can.');
    } catch (error) {
      console.error('[School] Contact form error:', error);
      showAlert('no', friendlyError(error));
    } finally {
      setLoading(false);
    }
  });
})();
