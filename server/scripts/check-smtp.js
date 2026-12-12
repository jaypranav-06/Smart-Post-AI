#!/usr/bin/env node
// Checks the SMTP settings in server/.env — logs in to the mail server, and optionally sends a real
// test email. Never prints the password.
//
//   node scripts/check-smtp.js                 verify the login only
//   node scripts/check-smtp.js you@example.com verify, then send a test message to that address
//
// Run it from the server/ folder (or `npm run smtp:check --prefix server`).
const path = require('path');
const nodemailer = require('nodemailer');
require('dotenv').config({ path: path.join(__dirname, '..', '.env'), quiet: true });

const { SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS, SMTP_FROM } = process.env;
const port = Number(SMTP_PORT) || 587;
const isGmail = /gmail\.com$/i.test(SMTP_HOST || '') || /@gmail\.com$/i.test(SMTP_USER || '');
const PLACEHOLDER = /^(replace|your[_-]|changeme|xxx)/i;
const mask = (email) => (email || '').replace(/^(.{2}).*(@.*)$/, '$1…$2');
const fail = (msg, hint) => {
  console.error(`✗ ${msg}`);
  if (hint) console.error(`  ${hint}`);
  process.exit(1);
};

console.log(`Host: ${SMTP_HOST || '(not set)'}   Port: ${port}   User: ${SMTP_USER ? mask(SMTP_USER) : '(not set)'}   Password: ${SMTP_PASS ? 'set' : '(not set)'}`);

if (!SMTP_HOST || !SMTP_USER || !SMTP_PASS || PLACEHOLDER.test(SMTP_USER) || PLACEHOLDER.test(SMTP_PASS)) {
  fail(
    'SMTP is not configured (a value is missing or still a placeholder).',
    'For Gmail set SMTP_HOST=smtp.gmail.com, SMTP_PORT=587, SMTP_USER=<your gmail address>, SMTP_PASS=<a Google App Password>. See server/.env.example.',
  );
}

// Same transport settings as the server (authController.makeTransport): port 465 is implicit TLS,
// everything else (587) upgrades with STARTTLS.
const transport = nodemailer.createTransport({
  host: SMTP_HOST,
  port,
  secure: port === 465,
  auth: { user: SMTP_USER, pass: SMTP_PASS },
  connectionTimeout: 15000,
  greetingTimeout: 15000,
});

function explain(err) {
  if (err.code === 'EAUTH' || /535|534|Invalid login|Username and Password not accepted/i.test(err.message)) {
    return isGmail
      ? 'Gmail rejected the login. You must use an App Password, not your normal password: turn on 2-Step Verification at https://myaccount.google.com/security, then create one at https://myaccount.google.com/apppasswords and paste the 16 characters into SMTP_PASS. SMTP_USER must be the full Gmail address that created it.'
      : 'The mail server rejected the username or password.';
  }
  if (['ETIMEDOUT', 'ECONNECTION', 'ESOCKET', 'ECONNREFUSED', 'ENOTFOUND'].includes(err.code)) {
    return 'Could not reach the mail server. Check SMTP_HOST and your internet connection; some networks block ports 587/465 (try the other one).';
  }
  return undefined;
}

(async () => {
  try {
    await transport.verify();
  } catch (err) {
    fail(`Login failed: ${err.code || ''} ${err.message.split('\n')[0]}`.trim(), explain(err));
  }
  console.log('✓ Connected and logged in to the mail server.');

  const to = process.argv[2];
  if (!to) {
    console.log('  (pass an address to also send a test email: node scripts/check-smtp.js you@example.com)');
    return;
  }
  try {
    const from = SMTP_FROM || `"SmartPost" <${SMTP_USER}>`;
    const info = await transport.sendMail({
      from,
      to,
      subject: 'SmartPost — SMTP test',
      text: 'If you can read this, password-reset emails from SmartPost will be delivered.',
    });
    console.log(`✓ Test email sent to ${to} (accepted: ${info.accepted.join(', ') || 'none'}). Check the inbox, and spam if it is missing.`);
  } catch (err) {
    fail(`Send failed: ${err.code || ''} ${err.message.split('\n')[0]}`.trim(), explain(err));
  }
})();
