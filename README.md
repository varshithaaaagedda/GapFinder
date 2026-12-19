# GapFinder

Minimal, mobile-first 3D research-gap radar for engineering students scoping literature and paper angles.

**Live Demo:** [https://gapfinder-chi.vercel.app/](https://gapfinder-chi.vercel.app/)

> **Honest-counts note:** Low or zero counts do **not** mean "fast acceptance" or guaranteed novelty—treat results as a triage shortlist, check synonyms, and verify baselines. Google Scholar has no official public bulk API for automated app queries, so GapFinder queries OpenAlex instead.

## Features

- **Single-screen 3D orb UI (`index.html`):** Interactive `<canvas>` 3D Fibonacci-lattice orb with touch/mouse drag inertia, tappable orbiting gap-angle nodes synced to the bottom sheet, `prefers-reduced-motion` support, and a `100dvh` mobile-first layout.
- **OpenAlex scanning & caching (`src/api.js`):** Key-free OpenAlex client (`https://api.openalex.org/works`) populating `broadCount` (`meta.count`) and `topWorks` / `papers` (`title`, `year`, `url`, `citations`, `venue`), cached in `localStorage` (`24h` TTL) with graceful offline fallbacks.
- **Gap summary & brief export (`src/gaps.js`):** Neutral density classification (`0 query matches`, `Sparse / niche`, `Emerging intersection`, `Active field`, `High-density field`, `Count unavailable`), curated starter presets, and `buildGapSummary()` with a `Copy Brief` button and clipboard fallback.
- **Optional local server & brief route (`server.mjs`):** Serves static files on `http://127.0.0.1:5173/` with `GET /api/health` and `POST /api/brief`, using `process.env.GEMINI_API_KEY` (loaded from a gitignored `.env` file) on the server only when configured and falling back to `buildGapSummary()` when unset or offline.

## Quick Start

```bash
node server.mjs
```

Open `http://127.0.0.1:5173/` in your browser. To enable optional server-side Gemini briefs (`gemini-4-hydrogen`), add `GEMINI_API_KEY=...` to a local `.env` file (gitignored via `.gitignore`) and restart `node server.mjs`.

## Project Structure

```text
GapFinder/
├── .gitignore       # Ignores .env, .env.*, node_modules/, and OS files
├── AGENTS.md        # Agent guardrails and UI/data rules
├── index.html       # 3D orb screen, bottom sheet, and ES-module wiring
├── server.mjs       # Local static server + /api/health and /api/brief
├── src/
│   ├── api.js       # OpenAlex client, caching, offline fallback, /api/brief client
│   └── gaps.js      # Gap presets, density classification, buildGapSummary()
└── README.md
```
