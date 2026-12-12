# Chesstle architecture and question bank

## Runtime

React, TypeScript and Vite render the local game. `src/Board.tsx` handles accessible selection, dragging, legal targets and promotion. `src/chess.ts` reconstructs replay frames with chess.js and preserves piece identity through captures, castling and promotions. Motion and CSS handle short transitions, piece movement, evaluation and score reveals, with reduced-motion support.

A single Python 3.12 process serves the production build and a JSON API over loopback. The standard library HTTP server and SQLite fit a one-device prototype and keep installation smaller than a separate framework and web-server stack. `server/store.py` reads the versioned bank and stores daily attempts in a separate SQLite file. `server/scoring.py` validates answers and grades them. Python-chess provides authoritative move validation. Neither the production frontend nor the question retrieval API includes unrevealed answer fields, source game IDs, or move evaluations.

- `GET /api/overview?player=…` returns current daily status and the most recent prior daily result, when available.
- `GET /api/daily?player=…` returns the current round’s public fields and already submitted results.
- `POST /api/daily/answer` accepts a player, question ID and guess. `POST /api/daily/next` advances after grading. Each is transactional and safe to retry.
- `GET /api/practice?mode=…&exclude=…` deals a question, avoiding already seen IDs until the pool is exhausted. `POST /api/practice/answer` validates and grades.
- `src/contracts.ts` defines the discriminated public question and result types. `shared/modes.json` and `shared/scoring.json` are used by both runtime halves.

Daily selection hashes the UTC date, mode and question-bank version, then indexes into the sorted mode IDs. A normal refresh reuses the browser’s player ID and resumes the recorded round, including an answer already submitted. Storage is scoped to the current browser and local server data directory. Practice stores public and revealed state in browser storage.

## Scoring

Every round is capped at 100 points. The curves in [shared/scoring.json](../shared/scoring.json) linearly interpolate between these absolute errors:

| Mode | Full credit | Example partial credit | Zero |
| --- | --- | --- | --- |
| Evaluation | Within 0.15 pawns | 75 at a 1-pawn miss | 6+ pawns |
| Elo | Within 25 points | 76 at a 150-point miss | 700+ points |
| Mate | Exact | 65 if off by one, 30 if off by two | 4+ moves |
| Hunter and Opening | An accepted legal move or opening family | — | Any other answer |
| Judge | Exact label | 50 for an adjacent classification in the configured map | Other classifications |

Waiting carries no time penalty. The Daily Challenge collection fills a chess piece to the percentage earned in each round. Its six pieces and the round-by-round list accompany the total.

## Question sources and validation

- [Lichess Open Database](https://database.lichess.org/) provides CC0 rated PGN and puzzle records. The initial Elo sample comes from the beginning of the January 2013 standard rated export. Only complete decisive records marked Normal are accepted. The generator validates the moves, verifies the matching PGN result, keeps games with at most 39 moves per side, and uses the final position and termination header to distinguish checkmate from resignation. Winning ratings are sampled from multiple bands. Ratings remain platform-specific.
- Evaluation, Move Hunter and Move Judge sample positions from legally replayed rated games. Stockfish records centipawns or mate from the mover’s perspective, then the generator converts them to White’s perspective. Evaluation excludes positions with forced mate and scores beyond the input range.
- Mate Count checks each puzzle’s legal move sequence and confirms its minimum distance at two Stockfish depths. The final principal variation must terminate in checkmate in exactly the expected number of mating-side moves. Simple generated king-and-queen or king-and-rook endings add variety. Where supplied, the small [Syzygy WDL reference tables](https://github.com/niklasf/python-chess/tree/master/data/syzygy/regular) independently confirm these endings are wins. Stockfish supplies the distance to mate.
- [Lichess Chess Openings](https://github.com/lichess-org/chess-openings) provides the CC0 opening index for Opening Detective and Book moves. The generator tracks starting-piece identity through the opening sequence, groups identical patterns and drops clues shared by different named families. The result replays one matching named variation. Search recognises aliases where available.
- Each SQLite row stores public fields and its answer with source provenance separately. The metadata records input hashes, engine binary hash, depth, worker settings, seed and bank version.

## Move classification

Hunter and Judge use the same independent classifier in `scripts/classification.py`. A single legal move is Forced. Indexed continuations from a recognised opening path are Book, and every indexed move is accepted when Hunter asks for one. Other positions use Stockfish’s best and runner-up lines, an evaluation-to-winning-chances curve, the evaluation of the candidate move, and material changes along the principal variation. Clear top moves receive Best, Great, or Brilliant according to how far they lead and whether a sustained material sacrifice holds the position. Defined loss bands give Excellent, Good, Inaccuracy, Mistake, or Blunder. A move that lets a strong winning position slip back toward equality can be Miss.

Source-game candidates must retain the same classification at both analysis depths, and the top move must be stable between them. The classifier excludes gaps between confidence bands and questions where several moves are effectively tied for first. These original labels use Chessstle’s thresholds.

## Generate additional questions

Download [Stockfish 18](https://github.com/official-stockfish/Stockfish/releases/tag/sf_18) for your Windows CPU, unpack it, and set `$stockfish` to the executable path. The initial build used the AVX2 binary. The following pulls bounded samples and the pinned opening revision into the ignored cache:

```powershell
New-Item -ItemType Directory -Force .cache, .cache/syzygy | Out-Null
curl.exe --fail --location --range 0-1048575 https://database.lichess.org/standard/lichess_db_standard_rated_2013-01.pgn.zst -o .cache/rated-part.pgn.zst
curl.exe --fail --location --range 0-6291455 https://database.lichess.org/lichess_db_puzzle.csv.zst -o .cache/puzzles-part.csv.zst
$openingRevision = '48a8c0e733facfdc9a3723fe882e51ec28014074'
foreach ($letter in 'a','b','c','d','e') {
    curl.exe --fail --location "https://raw.githubusercontent.com/lichess-org/chess-openings/$openingRevision/$letter.tsv" -o ".cache/$letter.tsv"
}
foreach ($file in 'KQvK.rtbw','KRvK.rtbw') {
    curl.exe --fail --location "https://raw.githubusercontent.com/niklasf/python-chess/master/data/syzygy/regular/$file" -o ".cache/syzygy/$file"
}
.\.venv\Scripts\python.exe -m scripts.generate --stockfish $stockfish `
  --games .cache/rated-part.pgn.zst --puzzles .cache/puzzles-part.csv.zst `
  --syzygy .cache/syzygy --scan-games 3800 --scan-positions 360 --scan-puzzles 20000 --limit 24
```

The puzzle export changes over time. Exact reproduction requires source files matching the recorded hashes. Otherwise the same command produces a new reproducibly selected bank for those inputs. For more questions, increase `--limit` and the scan limits and supply larger local PGN and puzzle samples. The generator accepts both plain-text and Zstandard inputs. Engine output is cached by binary, position history and analysis settings. Use `--output` to review a new bank separately. Restart the service after installing a new bank so all questions and attempts use the new version.

## Assets and known limitations

- The original amber-knight hero artwork was generated for Chesstle. Cburnett’s pieces are redistributed under CC BY-SA 3.0. Manrope and Space Grotesk are bundled under the SIL Open Font License. The source attribution and bundled licence notices are in [public](../public/). Lucide icons are distributed under the ISC licence.
- The initial rating sample is historically narrow. Opening clues are multiple choice with alias-aware filtering. The initial move bank represents the classifications that met the generator’s confidence thresholds, so some offered labels have few or no examples. Local finite-depth evaluations and principal variations can differ from other depths and engine versions.
- Daily play requires the same browser profile and local attempts database to resume. The previous-date summary shows the most recent completed daily for that player. Screenshots and mobile verification use browser viewport emulation.
