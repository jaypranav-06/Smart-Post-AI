// Build-time check of DATABASE_URL. Prints its shape with the password hidden, so a malformed value
// is obvious in the deploy log instead of surfacing as a cryptic "getaddrinfo ENOTFOUND base".
const raw = process.env.DATABASE_URL;
if (!raw) {
  console.error('DATABASE_URL is not set.');
  process.exit(1);
}
const match = raw.match(/postgres(?:ql)?:\/\/[^\s'"]+/);
const masked = raw.replace(/(:\/\/[^:\/@\s]+:)[^@\s]+@/, '$1****@').replace(/npg_[A-Za-z0-9]+/g, 'npg_****');
console.log(`DATABASE_URL (${raw.length} chars, password hidden): ${masked.slice(0, 160)}`);
if (!match) {
  console.error('DATABASE_URL does not contain a postgresql://user:password@host/db address.');
  process.exit(1);
}
try {
  const url = new URL(match[0]);
  console.log(`Database host: ${url.hostname || '(none)'}, database: ${url.pathname.slice(1) || '(none)'}`);
  if (!url.hostname || !match[0].includes('@')) {
    console.error('DATABASE_URL has no host. Expected postgresql://user:password@host/db?sslmode=require');
    process.exit(1);
  }
} catch (err) {
  console.error('DATABASE_URL is not a valid URL:', err.message);
  process.exit(1);
}
