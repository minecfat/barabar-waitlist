/**
 * Barabar waitlist — form submission via Netlify Function proxy
 * Security: CSRF protection, rate limiting, input validation server-side
 */

(() => {
  'use strict';

  // ============================================================
  // Configuration
  // ============================================================
  const API_BASE = '/.netlify/functions/waitlist';
  // Fallback: direct Apps Script endpoint (used if Netlify Function unavailable)
  const FALLBACK_ENDPOINT = 'https://script.google.com/macros/s/AKfycbwDgGDHuB-LyFUUsShIRIQMqgNPkUchmk_YXtiNiGTdTX-n0nnaKyE1tYwFGgKnHXvStw/exec';
  let useFallback = false;

  // ============================================================
  // State
  // ============================================================
  let csrfToken = null;
  let sessionId = null;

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

  async function fetchCSRFToken() {
    try {
      const res = await fetch(`${API_BASE}/csrf`, {
        method: 'GET',
        headers: { 'Accept': 'application/json' }
      });
      if (!res.ok) throw new Error('CSRF fetch failed');
      const data = await res.json();
      csrfToken = data.csrfToken;
      sessionId = res.headers.get('X-Session-ID');
      useFallback = false;
      return true;
    } catch (err) {
      console.warn('CSRF token fetch failed, using fallback:', err);
      useFallback = true;
      return false;
    }
  }

  function setAuthHeaders(headers = {}) {
    return {
      ...headers,
      'Accept': 'application/json',
      'Content-Type': 'application/json',
      'X-CSRF-Token': csrfToken || '',
      'X-Session-ID': sessionId || ''
    };
  }

  function getSubmitEndpoint() {
    return useFallback ? FALLBACK_ENDPOINT : `${API_BASE}/submit`;
  }

  function getSubmitOptions(payload) {
    if (useFallback) {
      // Direct to Apps Script: URLSearchParams, no CSRF
      const params = new URLSearchParams();
      Object.entries(payload).forEach(([k, v]) => params.append(k, v));
      return {
        method: 'POST',
        redirect: 'follow',
        body: params,
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' }
      };
    }
    // Via Netlify Function: JSON, with CSRF
    return {
      method: 'POST',
      headers: setAuthHeaders(),
      body: JSON.stringify(payload)
    };
  }

  // ============================================================
  // Event Handlers
  // ============================================================

  // Waitlist form submission
  waitlistForm.addEventListener('submit', async (e) => {
    e.preventDefault();

    // Honeypot check (client-side fast fail)
    // Honeypot is a hidden text input - if it has a value, it's a bot
    if ($('#website', waitlistForm).value.trim() !== '') {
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

    // Ensure we have CSRF token (unless using fallback)
    if (!useFallback && !csrfToken) {
      const gotToken = await fetchCSRFToken();
      if (!gotToken) {
        waitlistHelp.textContent = 'Security service unavailable. Submitting directly…';
        waitlistHelp.style.color = 'var(--color-muted)';
        // Continue anyway - will use fallback
      }
    }

    // Disable submit
    wlSubmit.disabled = true;
    wlSubmit.setAttribute('aria-busy', 'true');
    wlSubmit.textContent = useFallback ? 'Joining (direct)…' : 'Joining…';
    waitlistHelp.textContent = '';

    // Build payload
    const payload = {
      email: email.toLowerCase(),
      city,
      identity,
      passed: true,
      adult: true,
      consent: true,
      website: '' // honeypot
    };

    try {
      const res = await fetch(getSubmitEndpoint(), getSubmitOptions(payload));

      let ok = false;
      let errorMsg = 'That did not go through. Try again in a minute.';
      try {
        const data = await res.json();
        ok = data?.ok === true;
        if (data.error) errorMsg = data.error;
      } catch {
        ok = res.ok;
      }

      // Handle rate limit (only applies to Netlify Function path)
      if (!useFallback && res.status === 429) {
        const retryAfter = res.headers.get('Retry-After') || '60';
        waitlistHelp.textContent = `Too many attempts. Please wait ${retryAfter} seconds.`;
        waitlistHelp.style.color = 'var(--color-error)';
      } else if (!useFallback && res.status === 403) {
        // CSRF expired, try to refresh once
        waitlistHelp.textContent = 'Session expired. Please refresh the page.';
        waitlistHelp.style.color = 'var(--color-error)';
      } else if (ok) {
        waitlistHelp.textContent = `Thanks. The invite goes to ${email}.`;
        waitlistHelp.style.color = 'var(--color-success)';
        waitlistForm.reset();
        wlSubmit.hidden = true;
      } else {
        waitlistHelp.textContent = errorMsg;
        waitlistHelp.style.color = 'var(--color-error)';
      }
    } catch (err) {
      console.error('Submission error:', err);
      waitlistHelp.textContent = 'Network error. Please check your connection and try again.';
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

  // Pre-fetch CSRF token on page load
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', fetchCSRFToken);
  } else {
    fetchCSRFToken();
  }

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
})();