# Chesstle

Chesstle runs a React chess arcade and Python service on one machine. Each daily edition contains Guess the Eval Bar, Guess the Rating, Mate Sequence, Move Hunter, Opening Detective and Judge the Move. Practice uses separate deals. A perfect daily scores 600.

This development branch requires a new private catalog. The check-in contains source code and artwork. No new engine analysis, populated database, administrator key or production build is bundled.

## Prepare the local instance

Use Python 3.12+, Node.js 22.12+ and Stockfish. All commands below are for the operator after runtime authorization. Work in the project root. Keep the data directory private and back up the existing database files while the service is stopped. The schema is additive in a separate file, `data/arcade.sqlite3`. The previous `questions.sqlite3`, `ratings.json`, `attempts.sqlite3` and v1 browser records are preserved as archives. The old puzzle criteria and player identifiers are incompatible with verified editions. Old results are excluded from the new statistics.

```powershell
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
npm.cmd ci
$env:CHESSTLE_TIMEZONE = 'UTC'
$env:CHESSTLE_STOCKFISH = (Resolve-Path '.cache\stockfish\stockfish\stockfish-windows-x86-64-avx2.exe').Path
$env:CHESSTLE_GAMES = (Resolve-Path '.cache\rated-2013-01.pgn.zst').Path
$env:CHESSTLE_PUZZLES = (Resolve-Path '.cache\puzzles-part.csv.zst').Path
.\.venv\Scripts\python.exe -m server.database
```

The paths above match the inspected checkout. Adjust them for your local CPU, engine and data. Restore environment settings in each new terminal. Use a single IANA zone such as `Asia/Kolkata` across the service and operator tools. The server uses this setting at midnight. Windows needs `tzdata` for portable IANA lookup. Node dependencies are unchanged.

## Fill both pools

Provide real rated standard PGN and puzzle CSV from the [Lichess open database](https://database.lichess.org/) in plain or Zstandard form. Place the [Lichess opening TSV files](https://github.com/lichess-org/chess-openings) `a.tsv` to `e.tsv` under `.cache`. The existing checkout has local copies. The earlier source revision was `48a8c0e733facfdc9a3723fe882e51ec28014074`. Treat local inputs and the engine binary as trusted operator files. Never serve the checkout or cache as a public web root.

Optional `CHESSTLE_GAVIOTA` points to a local directory of Gaviota DTM tables. This is particularly useful for longer mates. Coverage is limited by available material sets, PGN samples and proof budgets. A valid request for a rare classification, rating, opening or distance may return zero results.

```powershell
.\.venv\Scripts\python.exe -m scripts.generate --scan 4000 --limit 12 --seconds 900
.\.venv\Scripts\python.exe -m scripts.generate --practice --offset 4000 --scan 4000 --limit 12 --seconds 900
.\.venv\Scripts\python.exe -m scripts.review
```

Limits and time budgets apply per mode. Use `--mode evaluation`, `elo`, `mate`, `hunter`, `opening` or `judge` for selective replenishment. Increase `--offset` for fresh source windows. Use a larger local sample if the offset exceeds its length. Positions or sources already in the other pool are skipped. Analysis is cached in `.cache/arcade-analysis.sqlite3`. Keep one ingestion process at a time. Generation only inserts validated candidates. It never publishes an administrator's draft.

Review counts for both pools, difficulty variety, evaluation phases and mate distances. Aim for multiple distinct positions per mode. When there is no scheduled edition, the first daily deal attempts a balanced selection from the validated daily pool. A shortage returns an explicit error. Practice also needs its own validated rows. Existing published attempts remain pinned through later ingestion and replacement.

## Initialize the Control Room

Run this once in a private interactive terminal. Disable terminal recording. The command generates 32 random bytes, prints the key once, stores a SHA-256 verifier in the private database and refuses redirected output. Save the value directly to your password manager. There is no plaintext retrieval command or frontend environment variable.

```powershell
.\.venv\Scripts\python.exe -m server.admin_key init
```

After runtime authorization and setup, `.\start.ps1` builds the UI and starts the loopback service. Visit [Chesstle](http://127.0.0.1:4173) or [Control Room](http://127.0.0.1:4173/admin) on that exact origin. Enter the saved key in the password field. Sign out from the header. Sessions expire after one hour. To replace a lost or old key use `.\.venv\Scripts\python.exe -m server.admin_key rotate`. To revoke every session and retain the current key use `.\.venv\Scripts\python.exe -m server.admin_key revoke`. Rotation also revokes all sessions.

The service binds to loopback. When using a trusted HTTPS proxy, set `CHESSTLE_ORIGIN` to the exact HTTPS scheme and host including non-default port, preserve the Host header and restrict upstream access. Configure rate limits at that proxy as well. The app limits by direct peer, so proxied clients can share a budget. For a local Vite proxy use `CHESSTLE_ORIGIN=http://127.0.0.1:5173` on the Python service and use that precise frontend origin. Serve only `dist` and the API in normal use.

## Schedule, replace and restore

1. Pick a date and mode. Search validated candidates. Regenerate to exclude the current page. A cache miss starts a bounded local scan when the engine is free. Expand evidence to see provenance, the recorded answer, legal moves and analysis.
2. Use **Accept & save draft** for explicit selection. Exact evaluation matches rank first. The optional tolerance applies only to the displayed evaluation. Review the signed difference. Recover a candidate through Recent previews. A balanced draft can also be generated from the private pool.
3. Fill all six modes. Select **Schedule** for future dates or **Publish** for today. Review the affected attempt count and confirm. Refresh if another operator changed the draft, publication or participation. Difficulty overrides do not bypass validity checks.
4. To replace a scheduled slot, select the date and accept a replacement. Publish the resulting draft. To roll back, restore an edition to the chosen date's draft, then publish a new version. To promote tomorrow, select today, promote to draft, then confirm publication. The transaction retires the original schedule. Prepare a fresh tomorrow edition.
5. Publication history retains previous versions and counts. The dashboard lists the last 100 audit events. The complete log stays in `audit`.

## Media and play

Right-drag to draw an arrow on release, right-click to mark a square, repeat to remove and left-click to clear. Shift, Ctrl and Alt change color. Use left/right for replay. Focused board buttons use arrows to select squares. Mate Sequence allows independent exploration before submission. After grading choose **Try another line** for defensive replies.

The game defaults to original Web Audio cues. The six reference requests returned 403. No third-party audio or interview video was included. Only if authorized, place `promote.mp3`, `game-end.webm`, `move-check.mp3`, `castle.mp3`, `capture.mp3` and `move-self.mp3` in `public/licensed` and set `VITE_LICENSED_MOVES=1` before a later build. The exact reference mappings are in `src/audio.ts`. Missing or undecodable files use the original tones. For the extended Brilliant reveal, put the full authorized video in `public/licensed/brilliant.mp4` and the separate authorized song in `public/licensed/brilliant.mp3` before building. The video stays muted and loops from six seconds while the song plays from zero through forty seconds. The player uses a two-file by three-rank footprint outside protected squares and moves beside the board when necessary. The supplied Blunder image is bundled unchanged. Confirm rights before redistribution.

See [architecture](docs/ARCHITECTURE.md) and [implementation report and future QA](docs/REPORT.md).
