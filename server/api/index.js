// Vercel serverless entry point: serves the compiled Express app (built into dist/ by the vercel-build script).
module.exports = require('../dist/index').default;
