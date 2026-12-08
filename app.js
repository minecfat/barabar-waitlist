/**
 * Barabar waitlist — questionnaire and form logic
 * No framework, no build step, no trackers.
 * All judgement runs in the browser. Answers never leave the device unless the user passes and submits the waitlist form.
 */

(() => {
  'use strict';

  // ============================================================
  // Configuration
  // ============================================================
  const FORM_ENDPOINT = 'https://script.google.com/macros/s/AKfycbwDgGDHuB-LyFUUsShIRIQMqgNPkUchmk_YXtiNiGTdTX-n0nnaKyE1tYwFGgKnHXvStw/exec';

  // Questionnaire configuration
  const QUESTIONS = [
    {
      id: 'q1',
      gate: 'hard', // Hard gate: must be 'no' to pass
      passValues: ['no'],
      failValues: ['yes', 'unsure'],
      dealBreaker: true,
    },
    {
      id: 'q2',
      gate: 'scored',
      // Deal-breaker answers: 'mostly-them' (traditional gender roles), 'outsource' without equality context
      dealBreakers: ['mostly-them'],
      negativeSignals: ['mostly-me'], // Not a deal-breaker but negative
    },
    {
      id: 'q3',
      gate: 'scored',
      // Deal-breaker: 'negotiated' (no means negotiate), 'ignored' (boundaries pushed past)
      dealBreakers: ['negotiated', 'ignored'],
    },
    {
      id: 'q4',
      gate: 'scored',
      // Deal-breaker: 'escalate' (conflict escalates fast), 'avoid' (conflict avoidance)
      dealBreakers: ['escalate', 'avoid'],
    },
    {
      id: 'q5',
      gate: 'scored',
      // Deal-breaker: 'their-place' (unsafe first meeting), 'dont-think' (no safety awareness)
      dealBreakers: ['their-place', 'dont-think'],
    },
    {
      id: 'q6',
      gate: 'scored',
      // Deal-breaker: 'them-more' (expects partner to do emotional labour), 'not-sure' (doesn't understand concept)
      dealBreakers: ['them-more', 'not-sure'],
    },
    {
      id: 'q7',
      gate: 'scored',
      // No hard deal-breakers on money, but 'separate' with no shared bills can signal avoidance
      dealBreakers: [],
    },
  ];

  const TOTAL_QUESTIONS = QUESTIONS.length;
  const MAX_DEAL_BREAKERS = 2; // Two deal-breakers on scored questions = fail

  // ============================================================
  // State
  // ============================================================
  let currentQuestion = 1;
  let answers = {};
  let dealBreakerCount = 0;
  let hardGateFailed = false;

  // ============================================================
  // DOM Elements
  // ============================================================
  const questionnaireForm = document.getElementById('questionnaire-form');
  const qScreens = document.querySelectorAll('.q-screen');
  const qProgressFill = document.querySelector('.q-progress__fill');
  const qCurrentLabel = document.querySelector('.q-current');
  const qProgressBar = document.querySelector('.q-progress');
  const qResult = document.getElementById('q-result');
  const waitlistSection = document.getElementById('waitlist');
  const waitlistForm = document.getElementById('waitlist-form');
  const waitlistHelp = document.getElementById('wl-help');
  const wlSubmit = document.getElementById('wl-submit');
  const wlEmail = document.getElementById('wl-email');
  const wlCity = document.getElementById('wl-city');
  const heroCta = document.querySelector('[data-hero-cta]');
  const navCta = document.querySelector('[data-nav-cta]');

  // ============================================================
  // Utility Functions
  // ============================================================
  const $ = (sel, ctx = document) => ctx.querySelector(sel);
  const $$ = (sel, ctx = document) => Array.from(ctx.querySelectorAll(sel));

  function showScreen(n) {
    qScreens.forEach((screen, i) => {
      const num = i + 1;
      if (num === n) {
        screen.hidden = false;
        screen.setAttribute('aria-hidden', 'false');
      } else {
        screen.hidden = true;
        screen.setAttribute('aria-hidden', 'true');
      }
    });
    currentQuestion = n;
    updateProgress();
    updateNavButtons();
    // Scroll to top of questionnaire on mobile
    if (window.innerWidth < 600) {
      document.getElementById('questionnaire').scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }

  function updateProgress() {
    const pct = ((currentQuestion - 1) / (TOTAL_QUESTIONS - 1));
    qProgressFill.style.transform = `scaleX(${pct})`;
    qCurrentLabel.textContent = currentQuestion;
    qProgressBar.setAttribute('aria-valuenow', currentQuestion);
  }

  function updateNavButtons() {
    const prevBtn = $('.q-prev:not([disabled])', questionnaireForm);
    const nextBtn = $('.q-next, .q-submit', questionnaireForm);

    $$('.q-prev', questionnaireForm).forEach(btn => {
      btn.disabled = currentQuestion === 1;
      btn.setAttribute('aria-disabled', currentQuestion === 1);
    });

    if (currentQuestion === TOTAL_QUESTIONS) {
      // On last question, next button is the submit
    }
  }

  function getAnswer(questionId) {
    const input = $(`input[name="${questionId}"]:checked`, questionnaireForm);
    return input ? input.value : null;
  }

  function setAnswer(questionId, value) {
    const input = $(`input[name="${questionId}"][value="${value}"]`, questionnaireForm);
    if (input) input.checked = true;
  }

  function validateCurrentQuestion() {
    const qConfig = QUESTIONS[currentQuestion - 1];
    const answer = getAnswer(qConfig.id);
    return answer !== null;
  }

  function evaluateAnswers() {
    let dbCount = 0;
    let hgFailed = false;

    QUESTIONS.forEach((q, i) => {
      const answer = answers[q.id];
      if (!answer) return;

      if (q.gate === 'hard') {
        if (q.failValues.includes(answer)) {
          hgFailed = true;
        }
      } else if (q.gate === 'scored') {
        if (q.dealBreakers?.includes(answer)) {
          dbCount++;
        }
      }
    });

    dealBreakerCount = dbCount;
    hardGateFailed = hgFailed;

    return !hgFailed && dbCount < MAX_DEAL_BREAKERS;
  }

  function showResult(passed) {
    // Hide questionnaire, show result
    questionnaireForm.hidden = true;
    qProgressBar.hidden = true;
    qResult.hidden = false;

    if (passed) {
      qResult.className = 'q-result passed';
      qResult.innerHTML = `
        <h3 class="q-result__title">You're in.</h3>
        <p class="q-result__text">Your values align with what Barabar is built for. Join the waitlist below, we’ll email you when a spot opens in the Bangalore cohort.</p>
      `;
      // Show waitlist form after a brief moment
      setTimeout(() => {
        waitlistSection.hidden = false;
        waitlistSection.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }, 400);
      // Ensure nav CTA is visible
      if (navCta) navCta.closest('.nav').removeAttribute('data-hidden');
    } else {
      qResult.className = 'q-result failed';
      let message = "Thanks for being honest. ";
      if (hardGateFailed) {
        message += "Barabar is for people who are certain they don’t want children — now or ever. Since that’s not you, this isn’t the right place. We wish you well.";
      } else if (dealBreakerCount >= MAX_DEAL_BREAKERS) {
        message += `Your answers showed ${dealBreakerCount} fundamental misalignments on things we screen for: household labour, boundaries, conflict, safety, or emotional work. Barabar matches people who already agree on these.`;
      }
      qResult.innerHTML = `
        <h3 class="q-result__title">Not a match, and that’s okay.</h3>
        <p class="q-result__text">${message}</p>
        <div class="q-result__actions">
          <button type="button" class="btn btn--card q-restart">Start over</button>
        </div>
      `;
      // Wire up restart button
      $('.q-restart', qResult).addEventListener('click', () => {
        sessionStorage.removeItem('barabar_answers');
        questionnaireForm.hidden = false;
        qProgressBar.hidden = false;
        qResult.hidden = true;
        qResult.className = 'q-result';
        showScreen(1);
        // Show nav CTA again
        if (navCta) navCta.closest('.nav').removeAttribute('data-hidden');
      });
      // Hide nav CTA when failed
      if (navCta) navCta.closest('.nav').setAttribute('data-hidden', '');
    }
  }

  function collectAnswers() {
    answers = {};
    QUESTIONS.forEach(q => {
      answers[q.id] = getAnswer(q.id);
    });
  }

  // ============================================================
  // Event Handlers
  // ============================================================

  // Next/Previous buttons
  questionnaireForm.addEventListener('click', (e) => {
    const nextBtn = e.target.closest('.q-next');
    const prevBtn = e.target.closest('.q-prev');
    const submitBtn = e.target.closest('.q-submit');

    if (nextBtn) {
      if (!validateCurrentQuestion()) {
        // Shake or highlight the radio group
        const fieldset = $('fieldset', qScreens[currentQuestion - 1]);
        fieldset.style.animation = 'shake 0.3s ease-out';
        setTimeout(() => fieldset.style.animation = '', 300);
        return;
      }
      collectAnswers();
      if (currentQuestion < TOTAL_QUESTIONS) {
        showScreen(currentQuestion + 1);
      }
    }

    if (prevBtn && !prevBtn.disabled) {
      collectAnswers();
      showScreen(currentQuestion - 1);
    }

    if (submitBtn) {
      if (!validateCurrentQuestion()) {
        const fieldset = $('fieldset', qScreens[currentQuestion - 1]);
        fieldset.style.animation = 'shake 0.3s ease-out';
        setTimeout(() => fieldset.style.animation = '', 300);
        return;
      }
      collectAnswers();
      const passed = evaluateAnswers();
      showResult(passed);
    }
  });

  // Keyboard navigation for radio groups
  questionnaireForm.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && e.target.matches('.seg input[type="radio"]')) {
      const nextBtn = $('.q-next, .q-submit', qScreens[currentQuestion - 1]);
      if (nextBtn) nextBtn.click();
    }
  });

  // Waitlist form submission
  waitlistForm.addEventListener('submit', async (e) => {
    e.preventDefault();

    // Honeypot check
    if ($('#honeypot', waitlistForm).checked) {
      // Bot detected — silently fail
      waitlistHelp.textContent = 'Something went wrong. Please try again.';
      waitlistHelp.style.color = 'var(--color-error)';
      return;
    }

    // Validate
    const email = wlEmail.value.trim();
    const city = wlCity.value.trim() || 'Bangalore';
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
      // No no-cors: read JSON response, require ok:true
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
    // Restore answers from sessionStorage if page was reloaded
    const saved = sessionStorage.getItem('barabar_answers');
    if (saved) {
      try {
        answers = JSON.parse(saved);
        Object.entries(answers).forEach(([qId, value]) => {
          setAnswer(qId, value);
        });
        // If they already completed, show result
        const allAnswered = QUESTIONS.every(q => answers[q.id]);
        if (allAnswered) {
          const passed = evaluateAnswers();
          showResult(passed);
        } else {
          // Find first unanswered
          const firstUnanswered = QUESTIONS.findIndex(q => !answers[q.id]);
          if (firstUnanswered >= 0) {
            showScreen(firstUnanswered + 1);
          }
        }
      } catch (e) {
        // Ignore corrupted storage
      }
    }
    // Ensure nav CTA visibility matches state
    if (qResult.hidden === false && qResult.classList.contains('failed')) {
      if (navCta) navCta.closest('.nav').setAttribute('data-hidden', '');
    } else {
      if (navCta) navCta.closest('.nav').removeAttribute('data-hidden');
    }

    // Save answers on change
    questionnaireForm.addEventListener('change', (e) => {
      if (e.target.matches('input[type="radio"]')) {
        collectAnswers();
        sessionStorage.setItem('barabar_answers', JSON.stringify(answers));
      }
    });

    // Clear sessionStorage on successful waitlist submit
    waitlistForm.addEventListener('submit', () => {
      if (wlHelp.textContent.includes('Thanks')) {
        sessionStorage.removeItem('barabar_answers');
      }
    });
  }

  // Start
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }

  // Shake animation for validation
  const style = document.createElement('style');
  style.textContent = `
    @keyframes shake {
      0%, 100% { transform: translateX(0); }
      20%, 60% { transform: translateX(-8px); }
      40%, 80% { transform: translateX(8px); }
    }
  `;
  document.head.appendChild(style);
})();