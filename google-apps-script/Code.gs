/**
 * Google Apps Script - Secure waitlist handler
 * 
 * DEPLOYMENT INSTRUCTIONS:
 * 1. Open https://script.google.com/
 * 2. Create new project or open existing
 * 3. Replace Code.gs with this content
 * 4. Set script properties: WAITLIST_SECRET (same as Netlify)
 * 5. Deploy → New deployment → Web app
 * 6. Execute as: Me | Who has access: Anyone
 * 7. Copy URL to Netlify env var APPS_SCRIPT_ENDPOINT
 */

const SHEET_NAME = 'Waitlist';
const SECRET_PROPERTY = 'WAITLIST_SECRET';
const SIGNATURE_HEADER = '_sig';
const TIMESTAMP_HEADER = '_ts';
const MAX_AGE_MS = 5 * 60 * 1000; // 5 minutes

function doPost(e) {
  try {
    const params = e.parameter || {};
    
    // Verify required fields
    if (!params.email || !params.city) {
      return jsonResponse({ ok: false, error: 'Missing required fields' }, 400);
    }
    
    // Verify signature
    if (!verifySignature(params)) {
      return jsonResponse({ ok: false, error: 'Invalid signature' }, 403);
    }
    
    // Verify timestamp (replay protection)
    const ts = parseInt(params._ts || '0', 10);
    if (!ts || Date.now() - ts > MAX_AGE_MS) {
      return jsonResponse({ ok: false, error: 'Request expired' }, 403);
    }
    
    // Sanitize inputs
    const email = sanitizeEmail(params.email);
    const city = sanitizeString(params.city, 100);
    const identity = sanitizeString(params.identity || '', 50);
    
    // Validate email format
    if (!isValidEmail(email)) {
      return jsonResponse({ ok: false, error: 'Invalid email format' }, 400);
    }
    
    // Check for duplicate (optional - adjust based on needs)
    const sheet = getOrCreateSheet();
    if (isDuplicate(sheet, email)) {
      return jsonResponse({ ok: true, message: 'Already registered' });
    }
    
    // Append to sheet
    const row = [
      new Date().toISOString(),
      email,
      city,
      identity,
      params.passed === 'true' ? 'YES' : 'NO',
      params.adult === 'true' ? 'YES' : 'NO',
      params.consent === 'true' ? 'YES' : 'NO'
    ];
    sheet.appendRow(row);
    
    // Return success
    return jsonResponse({ ok: true });
    
  } catch (err) {
    console.error('Waitlist error:', err);
    return jsonResponse({ ok: false, error: 'Internal error' }, 500);
  }
}

function verifySignature(params) {
  const secret = PropertiesService.getScriptProperties().getProperty(SECRET_PROPERTY);
  if (!secret) {
    console.error('WAITLIST_SECRET not configured in script properties');
    return false;
  }
  
  const providedSig = params[SIGNATURE_HEADER];
  if (!providedSig) return false;
  
  // Reconstruct payload: email|city|identity|timestamp
  const payload = `${params.email}|${params.city}|${params.identity || ''}|${params._ts}`;
  const expectedSig = Utilities.computeHmacSha256Signature(payload, secret)
    .map(b => ('0' + (b & 0xFF).toString(16)).slice(-2))
    .join('');
  
  // Timing-safe comparison
  if (providedSig.length !== expectedSig.length) return false;
  let result = 0;
  for (let i = 0; i < providedSig.length; i++) {
    result |= providedSig.charCodeAt(i) ^ expectedSig.charCodeAt(i);
  }
  return result === 0;
}

function getOrCreateSheet() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sheet = ss.getSheetByName(SHEET_NAME);
  if (!sheet) {
    sheet = ss.insertSheet(SHEET_NAME);
    // Add headers
    sheet.appendRow(['Timestamp', 'Email', 'City', 'Identity', 'Passed', 'Adult', 'Consent']);
    sheet.setFrozenRows(1);
  }
  return sheet;
}

function isDuplicate(sheet, email) {
  const data = sheet.getDataRange().getValues();
  for (let i = 1; i < data.length; i++) {
    if (data[i][1]?.toString().toLowerCase() === email.toLowerCase()) {
      return true;
    }
  }
  return false;
}

function sanitizeEmail(email) {
  return String(email).trim().toLowerCase().slice(0, 254);
}

function sanitizeString(str, maxLen) {
  if (typeof str !== 'string') return '';
  return str.trim().slice(0, maxLen).replace(/[\x00-\x1F\x7F]/g, '');
}

function isValidEmail(email) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

function jsonResponse(data, status = 200) {
  return ContentService
    .createTextOutput(JSON.stringify(data))
    .setMimeType(ContentService.MimeType.JSON)
    .setHeaders({ 'Access-Control-Allow-Origin': '*' });
}

// ============================================================
// Setup helper - run once to configure
// ============================================================
function setSecret(secret) {
  PropertiesService.getScriptProperties().setProperty(SECRET_PROPERTY, secret);
  console.log('Secret saved to script properties');
}