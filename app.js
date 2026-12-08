/**
 * Barabar waitlist — form submission to Google Sheets
 * No framework, no build step, no trackers.
 */

(() => {
  'use strict';

  // ============================================================
  // Configuration
  // ============================================================
  const FORM_ENDPOINT = 'https://script.google.com/macros/s/AKfycbwDgGDHuB-LyFUUsShIRIQMqgNPkUchmk_YXtiNiGTdTX-n0nnaKyE1tYwFGgKnHXvStw/exec';

  // ============================================================
  // DOM Elements
  // ============================================================
  const waitlistForm = document.getElementById('waitlist-form');
  const waitlistHelp = document.getElementById('wl-help');
  const wlSubmit = document.getElementById('wl-submit');
  const wlEmail = document.getElementById('wl-email');
  const wlCity = document.getElementById('wl-city');

  // ============================================================
  // Utility Functions
  // ============================================================
  const $ = (sel, ctx = document) => ctx.querySelector(sel);
  const $$ = (sel, ctx = document) => Array.from(ctx.querySelectorAll(sel));

  // ============================================================
  // Event Handlers
  // ============================================================

  // Waitlist form submission
  waitlistForm.addEventListener('submit', async (e) => {
    e.preventDefault();

    // Honeypot check
    if ($('#honeypot', waitlistForm).checked) {
      waitlistHelp.textContent = 'Something went wrong. Please try again.';
      waitlistHelp.style.color = 'var(--color-error)';
      return;
    }

    // Validate
    const email = wlEmail.value.trim();
    const city = wlCity.value.trim();
    const identity = $('#wl-identity', waitlistForm).value;
    const ageConfirm = $('#wl-age', waitlistForm).checked;
    const consent = $('#wl-consent', waitlistForm).checked;

    if (!email || !email.includes('@')) {
      wlEmail.setAttribute('aria-invalid', 'true');
      wlEmail.setAttribute('aria-describedby', 'wl-help');
      waitlistHelp.textContent = 'That address looks incomplete. Write it as name@example.com.';
      waitlistHelp.style.color = 'var(--color-error)';
      wlEmail.focus();
      return;
    }

    if (!city) {
      wlCity.setAttribute('aria-invalid', 'true');
      wlCity.setAttribute('aria-describedby', 'wl-help');
      waitlistHelp.textContent = 'Please enter your city.';
      waitlistHelp.style.color = 'var(--color-error)';
      wlCity.focus();
      return;
    }

    if (!ageConfirm || !consent) {
      waitlistHelp.textContent = 'Both checkboxes are required to join.';
      waitlistHelp.style.color = 'var(--color-error)';
      return;
    }

    // Disable submit
    wlSubmit.disabled = true;
    wlSubmit.setAttribute('aria-busy', 'true');
    wlSubmit.textContent = 'Joining…';
    waitlistHelp.textContent = '';

    // Build URLSearchParams with exact fields required
    const params = new URLSearchParams();
    params.append('email', email);
    params.append('city', city);
    params.append('identity', identity);
    params.append('passed', 'true');
    params.append('adult', 'true');
    params.append('consent', 'true');
    params.append('website', ''); // honeypot

    try {
      // Read JSON response, require ok:true
      const res = await fetch(FORM_ENDPOINT, {
        method: 'POST',
        redirect: 'follow',
        body: params,
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' }
      });
      let ok = false;
      try {
        const data = await res.json();
        ok = data?.ok === true;
      } catch {
        ok = false;
      }
      if (ok) {
        waitlistHelp.textContent = `Thanks. The invite goes to ${email}.`;
        waitlistHelp.style.color = 'var(--color-success)';
        waitlistForm.reset();
        wlSubmit.hidden = true;
      } else {
        // Non-2xx or JSON not {ok:true} — retry, keep form filled
        waitlistHelp.textContent = 'That did not go through. Try again in a minute.';
        waitlistHelp.style.color = 'var(--color-error)';
      }
    } catch (err) {
      // Network error — retry, keep form filled
      waitlistHelp.textContent = 'That did not go through. Try again in a minute.';
      waitlistHelp.style.color = 'var(--color-error)';
    } finally {
      wlSubmit.disabled = false;
      wlSubmit.removeAttribute('aria-busy');
      wlSubmit.textContent = 'Join the waitlist';
    }
  });

  // Clear error on input
  wlEmail.addEventListener('input', () => {
    wlEmail.removeAttribute('aria-invalid');
    wlEmail.removeAttribute('aria-describedby');
    waitlistHelp.textContent = '';
  });

  wlCity.addEventListener('input', () => {
    wlCity.removeAttribute('aria-invalid');
    wlCity.removeAttribute('aria-describedby');
    waitlistHelp.textContent = '';
  });

  // Smooth scroll for anchor links
  document.querySelectorAll('a[href^="#"]').forEach(anchor => {
    anchor.addEventListener('click', (e) => {
      const targetId = anchor.getAttribute('href');
      if (targetId === '#') return;
      const target = $(targetId);
      if (target) {
        e.preventDefault();
        target.scrollIntoView({ behavior: 'smooth', block: 'start' });
        target.focus({ preventScroll: true });
      }
    });
  });

  // ============================================================
  // Reveal on scroll (IntersectionObserver)
  // ============================================================
  const revealObserver = new IntersectionObserver((entries) => {
    entries.forEach(entry => {
      if (entry.isIntersecting) {
        entry.target.classList.add('is-in');
        revealObserver.unobserve(entry.target);
      }
    });
  }, {
    rootMargin: '0px 0px -10% 0px',
    threshold: 0.1
  });

  document.querySelectorAll('[data-reveal]').forEach(el => revealObserver.observe(el));

  // ============================================================
  // Initialize
  // ============================================================
  function init() {
    // Nothing to init for simple waitlist form
  }

  // Start
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();