# AGENTS.md — GapFinder Architecture & Guardrails

## 1. Product & Layout Rules
- **Single mobile-first screen**: All controls, status badges, count summaries, and linked papers live on one mobile-first screen (`100dvh`-friendly, thumb-reachable controls, responsive up to desktop without multi-page navigation or heavy chrome).
- **Centered on a 3D animated orb**: The focal point of the screen is a real-time 3D animated orb rendered on `<canvas>` using self-contained 3D projection math (no fragile external CDN runtime dependencies) that reacts visually to query state (`idle`, `loading`, `live`, `cached`, `offline`).

## 2. Honest Counts & Epistemic Rules
- **No "0 papers = fast acceptance" claims**: Never equate low or zero search hits with guaranteed novelty, easy publication, or fast peer-review acceptance.
- **Transparent scope**: Display OpenAlex's `meta.count` as a **broad query count** (matching title, abstract, and full text) and clearly note that low/zero counts can stem from terminology differences, synonyms, negative results, non-indexed venues, or query phrasing.
- **Neutral framing**: Label result volume neutrally (e.g., *Sparse in this phrasing*, *Emerging / Niche*, *Active*, *High-density*) rather than making acceptance or novelty promises.

## 3. Data Sources & Google Scholar Policy
- **Google Scholar note**: Always surface a clear UI and documentation note stating that **Google Scholar has no official public bulk API** and is therefore not queried or scraped.
- **OpenAlex querying**: Query `https://api.openalex.org/works` with `search=<query>`, `per-page=<n>`, and `select=id,title,publication_year,doi,primary_location,open_access,cited_by_count` so a single request cleanly returns:
  1. `broadCount` (`meta.count`)
  2. Top linked papers (`title`, `year`, and best available clickable `url` resolved from `primary_location.landing_page_url`, `doi`, `open_access.oa_url`, or OpenAlex `id`).

## 4. Caching & Offline Fallbacks
- **`localStorage` caching**: Cache normalized responses by normalized query key with a timestamp/TTL (`24h` default), wrapped in safe `try/catch` blocks to handle quota or restricted storage contexts cleanly.
- **Offline fallbacks**: When offline (`navigator.onLine === false`), timed out, or rate-limited (`HTTP 429` / budget exhausted), fall back gracefully to stale `localStorage` entries first and then to curated offline snapshots in `src/gaps.js`, always tagging the UI state honestly (`Live`, `Cached`, or `Offline fallback`).

## 5. Module Boundaries (ES Modules Only)
- `src/api.js`: Key-free OpenAlex client, response normalization (`broadCount`, `topWorks[]` / `papers[]` with `{ title, year, url, citations, venue }`), `localStorage` cache, offline fallback resolution, and optional `generateGapBrief` proxy client (with no API keys in client code).
- `src/gaps.js`: Curated gap presets, honest density interpretation helper, query normalization, `buildGapSummary()` fallback brief generator, and offline snapshot data.
- `server.mjs` (optional): Local static + env-based backend proxy (`POST /api/brief`, `GET /api/health`) that reads `GEMINI_API_KEY` exclusively on the server and falls back cleanly when unconfigured.
- `index.html`: Single mobile-first UI, 3D animated orb renderer, Google Scholar API note, and `<script type="module">` orchestration importing `./src/api.js` and `./src/gaps.js` with zero embedded API keys.

## 6. Verification Checklist
- Serve via a local HTTP server (ES modules require HTTP/HTTPS, not `file://`).
- Confirm broad counts and top linked papers (`title`, `year`, `url`) render cleanly for live OpenAlex queries and starter gap presets.
- Confirm `localStorage` caching and offline fallback behavior.
- Confirm **zero console errors** and **zero uncaught page/network exceptions** in the browser.
