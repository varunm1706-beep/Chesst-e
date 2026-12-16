# Chesstle implementation report

Branch `feature/chesstle-experience-overhaul` starts at GitHub `origin/main` commit `bc752e834092c33084dad18d7653700ad7c7b531`. The working tree was clean and its prior tree matched the base. No separate checkout was needed. The original branch, detached worktree, local cache and historical data remain in place. Changes are local and uncommitted.

**Implemented but not runtime-tested** applies to each source implementation below unless another status is specified. This report covers implementation, static review and preparation. No service, engine, ingestion job, migration, administrator initializer, test suite, browser session, production build, deployment or merge was run. The new catalog has no measured coverage yet. The old dist directory and screenshots are not evidence for this branch.

## Requirements and approved proposals

| Brief | Status | Source and decision | Remaining dependency or limitation |
| --- | --- | --- | --- |
| 1–3. Scope, sequence and Git | Implemented | `docs/OVERHAUL.md`, local Git history. Fetched and confirmed the default branch. | GitHub metadata connector failed. Direct Git returned the remote HEAD. |
| 4–5. Tools and references | Implemented | Inspected four PDF pages, both December videos, bot PNG and July video. The latter is unrelated. | No separate player-rating closeup was supplied. No SwiftUI target or Figma file was present. Used image concepts and the existing web components. |
| 4. Managed security scan | Not implemented | Defensive source review and hardening in `server/app.py`, `server/admin_key.py` and `vite.config.ts`. | No managed vulnerability-discovery scan or security certification. |
| 6. Shared architecture | Implemented but not runtime-tested | `scripts/engine.py`, `server/store.py`, `src/chess.ts`, `src/Board.tsx` and `src/Round.tsx` share evidence, frames and rules. | Install dependencies and prepare the private pools. |
| 7. **P1** indexed database | Implemented but not runtime-tested | `server/database.py`, `scripts/generate.py`, `server/catalog.py` and `scripts/review.py`. Bounded ingestion, indexed selection and engine cache. | Operator supplies trusted PGN, CSV, TSV and local Stockfish. Populate both pools. |
| 8. **P4** classification | Implemented but not runtime-tested | `scripts/classification.py` and `scripts/generate.py`. All 11 labels, MultiPV, loss, sacrifice and stability gates. | Original heuristics. Calibrate using real samples. No proprietary algorithm claim. |
| 9. **P11** difficulty | Implemented but not runtime-tested | `scripts/generate.py` and `server/publishing.py`. Mode-specific estimates, rotating selection, mixed levels and deliberate override. | Difficulty and endgame frequency depend on available evidence. |
| 10. Board interaction | Implemented but not runtime-tested | `src/Board.tsx`, `src/notes.tsx`, `src/replay.ts` and `src/arcade.css`. Transforms, drops, promotions, captures, keyboard and release-only arrows in both orientations. | Verify pointer capture, touch and keyboard in browsers. Upper Draw/Done controls removed. |
| 11. Sound engine | Implemented but not runtime-tested | `src/audio.ts` and `src/Settings.tsx`. Single priority per move, preloading, synthesized feedback and volume buses. | Requires a user gesture and supported audio context. |
| 11. Exact third-party sounds | Blocked by external permissions | All six requested URLs remain mapped in `src/audio.ts`. HTTP HEAD returned 403 for each. | No permission to redistribute was supplied. Original synthesized cues are active by default. |
| 12. Move symbols | Implemented but not runtime-tested | `src/Badge.tsx`, `src/arcade.css`. Shared symbols, corner placement, labels, history, choices, review, results and homepage. | Check edge squares and badge legibility on phones. |
| 13. **P2** delayed reveal | Implemented but not runtime-tested | `server/store.py`, `server/scoring.py`, `src/Round.tsx`. Opaque deals, projection before grading, owner-bound post-answer analysis. | Anonymous identities are browser-specific. |
| 14–15. Brilliant effect and player | Implemented but not runtime-tested | `src/Board.tsx`, `src/Cinema.tsx`. Staggered waves, protected attack cells, fallback placement, skip and cleanup. | Extended playback is opt-in at build time once licensed media exists. |
| 15. Exact Fischer edit and soundtrack | Blocked by missing assets | [Possible matching edit](https://www.youtube.com/watch?v=PNAm0D02KdE) and [requested song](https://www.youtube.com/watch?v=g2i-u-9A7UA). | Exact cut and cue timing unverified. Supply a rights-cleared synchronized MP4. No substitute footage or music included. |
| 16. Blunder | Implemented but not runtime-tested | `public/evil.png` and `src/Cinema.tsx`. Reversed wave, silence, full board image and a 3,000 ms timer from image load. | Browser scheduling and background throttling require measurement. |
| 17. **P3** cinematics | Implemented but not runtime-tested | `src/Cinema.tsx`, `src/Round.tsx`. Default on, per-position deduplication, disabled and interrupted states. | Check rapid history navigation and cleanup. |
| 18. **P9** settings | Implemented but not runtime-tested | `src/audio.ts`, `src/Settings.tsx` and `src/App.tsx`. Persistent mute, move, UI, music, cinema and motion preferences. | Check autoplay denial and reduced motion. |
| 19. Check and mate | Implemented but not runtime-tested | `src/chess.ts`, `src/Board.tsx`, `src/arcade.css`. Checked king and separate winner and mate states. | Compare to supplied timing in runtime review. |
| 20. Shared round | Implemented but not runtime-tested | `src/Round.tsx`, `server/store.py`. Shared action slot, pointer and submission guards, 720 ms cooldown and idempotent transactions. | Check exact button coordinates at phone and desktop widths. |
| 21. Guess the Eval Bar | Implemented but not runtime-tested | `scripts/generate.py`, `src/Round.tsx`. Move 20+, minor-piece filter, no check or engine mate, numerical cap, White perspective and estimate delta. | Validate phase mix and engine stability. |
| 22. Guess the Rating | Implemented but not runtime-tested | `scripts/generate.py`, `src/Round.tsx`. Genuine checkmate, last 35–60 plies, chosen side below, ratings and review only after grading. | Available games and rating bands depend on input. Source links remain private. |
| 23. **P12** Mate Sequence | Implemented but not runtime-tested | `scripts/mates.py`, `server/store.py`, `src/Round.tsx`. Mate 3–15, free pre-answer play, stored ties and post-answer alternate verification with defense. | Long mates can exceed proof budgets. Optional Gaviota data improves coverage. Unproved continuations remain inconclusive. |
| 24. Move Hunter | Implemented but not runtime-tested | `scripts/generate.py`, `server/scoring.py`. Six eligible target classes, all validated answers, submitted line and alternatives. | Full-root analysis can be expensive. Ambiguous targets are rejected. |
| 25. **P8** Opening Detective | Implemented but not runtime-tested | `scripts/openings.py` and `src/Round.tsx`. Legal continuation after a hidden book position, aliases, transpositions, ECO and full replay. | Book coverage depends on the local index. Default three visible plies. |
| 26. Judge the Move | Implemented but not runtime-tested | `shared/scoring.json`, `src/Round.tsx` and `src/Badge.tsx`. Six symbol choices, no evaluation bar and post-answer consequences. | Confirm target coverage after ingestion. |
| 27–28. Final scoring | Implemented but not runtime-tested | `src/Finale.tsx`, `src/App.tsx` and `shared/scoring.json`. Existing points retained. Pawn, bishop, knight, rook, queen, king fill from the cumulative score. | Verify 0, partial scores, boundaries, perfect scores and sound timing. |
| 29. **P7** distributions | Implemented but not runtime-tested | `server/store.py` and `src/Finale.tsx`. Verified edition-local counts, midrank percentile, conditional fit and limited-data states. | Real participant data required. No synthetic population. |
| 30. Homepage | Implemented but not runtime-tested | `src/Arcade.tsx`, `src/App.tsx`, `src/arcade.css`, `public/arcade.png`. Interactive pixel sky, controlled parallax, rule-separated mode links. | Generated concept reviewed. Browser comparison outstanding. |
| 31–33. Control Room and access | Implemented but not runtime-tested | `server/admin_key.py`, `server/app.py`, `src/ControlRoom.tsx`. Key bootstrap, authenticated operations, expiry, login limits, date and history screens. | Owner must initialize once privately. See [setup](../README.md). |
| 34. **P5** evaluation search | Implemented but not runtime-tested | `server/catalog.py`. Exact tenths ranked first, optional ±0.1, disclosed difference and explicit acceptance. | Candidate availability varies. |
| 35–36. **P10** management | Implemented but not runtime-tested | `server/catalog.py`, `server/publishing.py` and `src/ControlRoom.tsx`. Per-mode filters, regeneration, history, interactive preview, save, scheduling, promotion and restore. | Verify real search latency and sample coverage. |
| 37. **P6** versioning | Implemented but not runtime-tested | `server/database.py` and `server/publishing.py`. Atomic publication, stale-edit checks, count confirmation, pinned attempts and auditable new editions. | Legacy attempts remain archived separately. |
| 38–39. Integrity and performance | Implemented but not runtime-tested | `server/app.py`, `server/store.py`, `scripts/engine.py`, `src/audio.ts`. Server scoring, limits, protected projections, lazy media, one in-process engine job. | Loopback service. Proxy and multi-process limits require operational review. |
| 40–43. Sequencing and handoff | Implemented | [Plan](OVERHAUL.md), [architecture](ARCHITECTURE.md), [operator guide](../README.md) and this report. | Runtime permission and licensed media remain outstanding. |

## Design review record

Concepts were generated in the current Codex image directory. The home study is `exec-0f3abf89-9f6e-4cdb-8114-5699ddedb5c8.png`, the round is `exec-a5c51021-4f0b-45e4-a150-41a172df8102.png` and results and administration are `exec-dbf6dd20-4a64-4bce-aaba-c04e94769366.png`. These are visual directions, without user sign-off or a runtime screenshot. The separate production illustration is in the repository.

| Comparison point | Source review and intentional differences |
| --- | --- |
| Copy | Preserved Chesstle, Six puzzles. One daily score., daily and practice actions. Server date, zone, status and returning-player actions replace illustrative content. Real six mode names supersede invented concept examples. |
| Layout | Full-width sky and cream practice rows. Board and answer region stack on small screens. Control Room separates editing from preview. |
| Typography | Existing pixel wordmark and sprite set, Georgia display and Manrope controls. |
| Palette | Indigo and cream, amber actions, caramel squares, clipped colorful Judge choices and turquoise fitted curve. |
| Art | Generated separate 3:1 scene. Retained local Cburnett board assets, original pixel pieces and supplied PNG. Native icons, arrows, chart and square effects remain scalable. |
| Motion and states | Parallax pauses outside the viewport. Replay and cinematic effects respond to settings. Actual scores replace sample numbers. |

Static copy and asset inspection only. No browser, native-size screenshots, above-the-fold render diff, interaction measurements or visual fidelity sign-off under the user's runtime restriction.

## Future runtime checklist

1. Use a private test instance and set `CHESSTLE_QA=1` before migration, ingestion and service startup to isolate `data/arcade-qa.sqlite3`. For Playwright set `CHESSTLE_QA_DB` to its absolute SQLite URI, for example `file:///F:/Chesstle/data/arcade-qa.sqlite3`. Give the test runner access only to that QA file. Keep the normal database unchanged.
2. Generate both pools and inspect coverage. Confirm source provenance, legal replays, evaluation exclusions, classification and theme coverage, endgame share, shortest mates, equivalent answers and timeouts. Verify 3- and 15-move edge cases with trusted DTM data.
3. After authorization, run `.\.venv\Scripts\python.exe -m unittest discover -s tests -v`. Check a separate build, start the local QA service and run `npm.cmd run test:browser` with the QA database. Review failures before any release. No tests were run during development.
4. Exercise fresh and resumed daily play, every practice mode, underpromotion, castling, en passant, pinned pieces, annotations in both orientations, keyboard focus, rapid double clicks and retries. Confirm the same action position before and after grading.
5. Inspect desktop, narrow phones, touch and reduced motion. Compare home, gameplay, results and admin to the design studies. Verify cue priority, autoplay denial, repeated navigation, clip skip, protected placement, image-load failure, three-second silence and cleanup.
6. Check sign-in, session expiry, logout, rotation and revocation in the isolated instance. Confirm server rejection of invalid inputs and access outside the current player's submitted rounds. Check simultaneous draft edits, participant-count changes, scheduling, promotion, rollback and midnight boundaries.
7. Compare final scores and observed population statistics to database aggregates, including ties, single-player results, outliers and replacement editions. Confirm legacy archive preservation. Review rights before shipping media.
