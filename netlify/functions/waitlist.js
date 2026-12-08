/**
 * Netlify Function: Secure waitlist submission proxy
 * Compatible with Netlify Functions v1 (exports.handler)
 */

const CRYPTO = require('crypto');

// ============================================================
// Configuration
// ============================================================
const APPS_SCRIPT_ENDPOINT = process.env.APPS_SCRIPT_ENDPOINT || 'https://script.google.com/macros/s/AKfycbwDgGDHuB-LyFUUsShIRIQMqgNPkUchmk_YXtiNiGTdTX-n0nnaKyE1tYwFGgKnHXvStw/exec';
const SHARED_SECRET = process.env.WAITLIST_SECRET || 'dev-secret-change-in-production';
const RATE_LIMIT_WINDOW_MS = 60 * 60 * 1000; // 1 hour
const RATE_LIMIT_MAX_REQUESTS = 5; // 5 per hour per IP
const CSRF_TOKEN_EXPIRY_MS = 30 * 60 * 1000; // 30 minutes

// In-memory rate limit store (use Redis/KV in production)
const rateLimitStore = new Map();
const csrfTokenStore = new Map();

// ============================================================
// Utilities
// ============================================================

/**
 * Case-insensitive header getter.
 * Works with both plain objects (Netlify v1) and Headers instances (v2/Web API).
 */
function getHeader(headers, name) {
  if (!headers) return undefined;
  const lowerName = name.toLowerCase();
  // Plain object (Netlify v1)
  if (typeof headers === 'object' && !headers.get) {
    for (const key of Object.keys(headers)) {
      if (key.toLowerCase() === lowerName) {
        return headers[key];
      }
    }
    return undefined;
  }
  // Headers instance (v2/Web API)
  if (typeof headers.get === 'function') {
    return headers.get(name);
  }
  return undefined;
}

function getClientIP(event) {
  return getHeader(event.headers, 'x-forwarded-for')?.split(',')[0]?.trim() ||
         getHeader(event.headers, 'x-real-ip') ||
         'unknown';
}

function sanitizeString(str, maxLen = 256) {
  if (typeof str !== 'string') return '';
  return str
    .trim()
    .slice(0, maxLen)
    .replace(/[\x00-\x1F\x7F]/g, '') // Remove control characters
    .replace(/<[^>]*>/g, ''); // Strip HTML tags
}

function isValidEmail(email) {
  const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  return emailRegex.test(email) && email.length <= 254;
}

function generateCSRFToken() {
  return CRYPTO.randomBytes(32).toString('hex');
}

function hashToken(token) {
  return CRYPTO.createHash('sha256').update(token).digest('hex');
}

function verifyCSRFToken(sessionId, token) {
  const stored = csrfTokenStore.get(sessionId);
  if (!stored) return false;
  if (Date.now() > stored.expires) {
    csrfTokenStore.delete(sessionId);
    return false;
  }
  return CRYPTO.timingSafeEqual(
    Buffer.from(stored.hash, 'hex'),
    Buffer.from(hashToken(token), 'hex')
  );
}

function checkRateLimit(ip) {
  const now = Date.now();
  const windowStart = now - RATE_LIMIT_WINDOW_MS;
  
  let record = rateLimitStore.get(ip);
  if (!record) {
    record = { count: 0, resetTime: now + RATE_LIMIT_WINDOW_MS };
    rateLimitStore.set(ip, record);
  }
  
  // Clean old entries
  if (now > record.resetTime) {
    record.count = 0;
    record.resetTime = now + RATE_LIMIT_WINDOW_MS;
  }
  
  record.count++;
  return {
    allowed: record.count <= RATE_LIMIT_MAX_REQUESTS,
    remaining: Math.max(0, RATE_LIMIT_MAX_REQUESTS - record.count),
    resetTime: record.resetTime
  };
}

function cleanupStores() {
  const now = Date.now();
  // Clean rate limit store
  for (const [ip, record] of rateLimitStore.entries()) {
    if (now > record.resetTime) rateLimitStore.delete(ip);
  }
  // Clean CSRF store
  for (const [sessionId, record] of csrfTokenStore.entries()) {
    if (now > record.expires) csrfTokenStore.delete(sessionId);
  }
}

// Run cleanup every 10 minutes
setInterval(cleanupStores, 10 * 60 * 1000);

// ============================================================
// Handlers
// ============================================================

// GET /api/waitlist/csrf - Generate CSRF token
async function handleGetCSRF(event) {
  const sessionId = getHeader(event.headers, 'x-session-id') || CRYPTO.randomBytes(16).toString('hex');
  const token = generateCSRFToken();
  const hashed = hashToken(token);
  
  csrfTokenStore.set(sessionId, {
    hash: hashed,
    expires: Date.now() + CSRF_TOKEN_EXPIRY_MS
  });
  
  return {
    statusCode: 200,
    headers: {
      'Content-Type': 'application/json',
      'Cache-Control': 'no-store',
      'X-Session-ID': sessionId
    },
    body: JSON.stringify({ csrfToken: token })
  };
}

// POST /api/waitlist/submit - Submit waitlist form
async function handleSubmit(event) {
  const ip = getClientIP(event);
  
  // Rate limiting
  const rateLimit = checkRateLimit(ip);
  if (!rateLimit.allowed) {
    return {
      statusCode: 429,
      headers: {
        'Content-Type': 'application/json',
        'Retry-After': Math.ceil((rateLimit.resetTime - Date.now()) / 1000),
        'X-RateLimit-Remaining': '0',
        'X-RateLimit-Reset': String(Math.ceil(rateLimit.resetTime / 1000))
      },
      body: JSON.stringify({ 
        ok: false, 
        error: 'Too many requests. Please try again later.' 
      })
    };
  }
  
  // Parse body
  let data;
  try {
    data = JSON.parse(event.body || '{}');
  } catch {
    return {
      statusCode: 400,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ok: false, error: 'Invalid JSON' })
    };
  }
  
  // CSRF validation
  const sessionId = getHeader(event.headers, 'x-session-id');
  const csrfToken = getHeader(event.headers, 'x-csrf-token');
  
  if (!sessionId || !csrfToken || !verifyCSRFToken(sessionId, csrfToken)) {
    return {
      statusCode: 403,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ok: false, error: 'Invalid or expired CSRF token' })
    };
  }
  
  // Honeypot check (should be empty)
  if (data.website && data.website.trim() !== '') {
    // Silently fail for bots
    return {
      statusCode: 200,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ok: true })
    };
  }
  
  // Input validation & sanitization
  const email = sanitizeString(data.email, 254).toLowerCase();
  const city = sanitizeString(data.city, 100);
  const identity = sanitizeString(data.identity, 50);
  
  // Validate required fields
  if (!email || !isValidEmail(email)) {
    return {
      statusCode: 400,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ok: false, error: 'Invalid email address' })
    };
  }
  
  if (!city) {
    return {
      statusCode: 400,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ok: false, error: 'City is required' })
    };
  }
  
  // Validate checkboxes (must be true)
  if (data.adult !== true || data.consent !== true) {
    return {
      statusCode: 400,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ok: false, error: 'Required agreements not confirmed' })
    };
  }
  
  // Validate passed field (should be true from client after questionnaire)
  if (data.passed !== true) {
    return {
      statusCode: 400,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ok: false, error: 'Questionnaire not passed' })
    };
  }
  
  // Build request to Apps Script
  const params = new URLSearchParams();
  params.append('email', email);
  params.append('city', city);
  params.append('identity', identity);
  params.append('passed', 'true');
  params.append('adult', 'true');
  params.append('consent', 'true');
  params.append('website', ''); // honeypot
  
  // Add server-side signature for Apps Script to verify
  const payload = `${email}|${city}|${identity}|${Date.now()}`;
  const signature = CRYPTO.createHmac('sha256', SHARED_SECRET).update(payload).digest('hex');
  params.append('_sig', signature);
  params.append('_ts', String(Date.now()));
  
  try {
    const response = await fetch(APPS_SCRIPT_ENDPOINT, {
      method: 'POST',
      redirect: 'follow',
      body: params,
      headers: { 
        'Content-Type': 'application/x-www-form-urlencoded',
        'User-Agent': 'Barabar-Waitlist/1.0'
      }
    });
    
    let ok = false;
    let responseData = null;
    try {
      responseData = await response.json();
      ok = responseData?.ok === true;
    } catch {
      ok = response.ok;
    }
    
    return {
      statusCode: ok ? 200 : 502,
      headers: {
        'Content-Type': 'application/json',
        'X-RateLimit-Remaining': String(rateLimit.remaining),
        'X-RateLimit-Reset': String(Math.ceil(rateLimit.resetTime / 1000))
      },
      body: JSON.stringify({ 
        ok, 
        error: ok ? undefined : 'Submission failed. Please try again.' 
      })
    };
  } catch (err) {
    console.error('Waitlist submission error:', err);
    return {
      statusCode: 502,
      headers: {
        'Content-Type': 'application/json',
        'X-RateLimit-Remaining': String(rateLimit.remaining),
        'X-RateLimit-Reset': String(Math.ceil(rateLimit.resetTime / 1000))
      },
      body: JSON.stringify({ 
        ok: false, 
        error: 'Service temporarily unavailable. Please try again later.' 
      })
    };
  }
}

// ============================================================
// Main handler (Netlify Functions v1)
// ============================================================
exports.handler = async function(event, context) {
  // CORS headers
  const corsHeaders = {
    'Access-Control-Allow-Origin': process.env.ALLOWED_ORIGIN || '*',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, X-CSRF-Token, X-Session-ID',
    'Access-Control-Max-Age': '86400'
  };
  
  // Handle preflight
  if (event.httpMethod === 'OPTIONS') {
    return {
      statusCode: 204,
      headers: corsHeaders,
      body: ''
    };
  }
  
  // Only allow GET/POST
  if (!['GET', 'POST'].includes(event.httpMethod)) {
    return {
      statusCode: 405,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      body: JSON.stringify({ ok: false, error: 'Method not allowed' })
    };
  }
  
  try {
    // Netlify v1: event.path is the full path including function prefix
    const path = event.path.replace('/.netlify/functions/waitlist', '');
    
    if (event.httpMethod === 'GET' && path === '/csrf') {
      const result = await handleGetCSRF(event);
      return { ...result, headers: { ...result.headers, ...corsHeaders } };
    }
    
    if (event.httpMethod === 'POST' && path === '/submit') {
      const result = await handleSubmit(event);
      return { ...result, headers: { ...result.headers, ...corsHeaders } };
    }
    
    return {
      statusCode: 404,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      body: JSON.stringify({ ok: false, error: 'Not found' })
    };
  } catch (err) {
    console.error('Function error:', err);
    return {
      statusCode: 500,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      body: JSON.stringify({ ok: false, error: 'Internal server error' })
    };
  }
};