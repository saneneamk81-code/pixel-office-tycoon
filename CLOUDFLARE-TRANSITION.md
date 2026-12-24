# Cloudflare Pages geçişi (aşama 1)

Production branch: `cloudflare-pages`
Framework preset: None
Build command: `exit 0`
Build output directory: `public`

The original Netlify deployment and database remain in use for accounts, progress,
and leaderboards. The same-origin Pages Function at /api/account forwards only
account requests to the existing HTTPS Netlify endpoint. Static files do not
invoke Pages Functions. This is **not** a full backend migration: Netlify account
requests and database use may still consume its credits. Changing host requires
logging in again. No user data or credentials are stored in this branch.

Run unit tests: `node --test tests/cloudflare-proxy.test.mjs`.
Future game changes to main must be merged into cloudflare-pages before deploying
them on Pages. Keep Netlify live while this bridge is active.
