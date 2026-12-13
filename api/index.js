// Vercel serverless entry point when the whole repo is deployed as one project: the client build is the
// website and this function serves the Express API (compiled into server/dist by the server's vercel-build).
// knex loads its database driver by name at runtime, so require it here for Vercel to bundle it.
require('../server/node_modules/pg');
module.exports = require('../server/dist/index').default;
