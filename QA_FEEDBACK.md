# QA & Code Review — Iteration 2 Verification

All Iteration 1 bugs and the Auth + Database + User Storage requirement **PASSED**.

## Verified Passing
- `npm test`: **11/11** recommender tests passing (including regressions for veto reset, manual nudge preservation, budget-aware onboarding pairs, and explicit `Any price` override).
- `npm run test:api`: **4/4** API & Postgres adapter tests passing.
- `npm run build`: clean (`tsc && vite build`).
- **Auth & Database (`server/`)**:
  - `GET /api/health` -> `{"ok":true,"driver":"sqlite","catalogSynced":214,"dbReady":true}`
  - Passwords hashed with `scrypt` + random 16-byte salt + `timingSafeEqual`.
  - Session tokens stored as SHA-256 hashes with `HttpOnly; SameSite=Lax; Path=/` (`Secure` on HTTPS/Vercel).
  - Dual DB adapters (SQLite local + Postgres for Neon/Supabase/Vercel Postgres).
  - **Playwright E2E verified**: Guest onboarding + swipe -> Sign up merged guest state into DB (`Saved 1`, `1 swiped`) -> `localStorage.clear()` + full page reload hydrated `QA Tester`, `Saved 1`, and the exact ranked next card directly from SQLite via the HttpOnly cookie -> Sign out cleared session cleanly.
- **Bug fixes verified**:
  - Inline SVG favicon -> **0 console errors, 0 warnings**.
  - Onboarding Step 2 pairs respect Step 1 budget (`Under ₹4,000` showed ₹1,399 & ₹2,479) and no longer repeat hero items.
  - `TasteProfile`: Resetting `Fitted & bodycon` removes it immediately (`27 -> 26` active attributes); `Reset all data` now requires inline `Confirm reset` / `Keep data`.
  - Mobile (`390x844`): **0 horizontal overflow**, duplicate inspector aside eliminated (`Visit on ...` + `Piece notes` only).

## Minor Follow-Up Found in Iteration 2
1. **Men's item leaked into women's catalog (`scripts/ingest-catalog.mjs`)**:
   - `Daily Loose Solid Color Long Sleeved Shirt` from `offduty.in` has description: `"Introducing our new Daily Loose Solid Color Long Sleeved Shirt for men..."`
   - Add a negative filter in `scripts/ingest-catalog.mjs` to exclude listings whose title/description/tags explicitly target men (e.g., `/\bfor men\b|\bmen's\b|\bmenswear\b/i` unless also explicitly unisex/women's), then re-run `npm run ingest`.
2. **Test account cleanup**:
   - E2E testing created `qa.verify.173549@example.com` in the local `server/data/kora.db` (safe to delete anytime).
