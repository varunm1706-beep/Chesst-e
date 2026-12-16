# Architecture and evidence

## Catalog and rules

`scripts/generate.py` reads bounded source windows. It accepts rated standard games with numeric ratings, matching decisive PGN results, normal termination and a legal mainline. It records source, move history and evidence separately from the public projection. The opening files build a transposition index keyed by piece placement, turn, castling and legal en passant. Every replay retains a full starting FEN. Only legal moves change material. `python-chess` validates moves on the server. `chess.js` drives board interaction, SAN, piece identity and navigation. The opening solution starts at the standard initial position. Its clue starts at the real book exit.

`scripts/engine.py` runs one Stockfish thread with 32 MiB of hash. The cache key includes executable fingerprint, settings, root FEN, history, depth, number of lines and any constrained root. A request deadline bounds search. Incomplete depths and bound-only scores are excluded. The admin generator and on-demand mate analysis share a nonblocking semaphore in the Python process. Normal daily deals, practice deals and grading perform no UCI search. Command-line ingestion has its own process and budget.

`server/database.py` creates private SQLite tables with WAL and foreign keys. Puzzle identifiers hash normalized scenario identity. Matching positions and sources cannot cross between practice and daily pools. Catalog columns index mode, use, side, evaluation, phase, difficulty, target rating, mate distance, classification, theme, opening, ECO, variation and continuation length. Evidence includes engine details when applicable. Only the operator can see a full record. Run `scripts.review` to inspect current coverage. The old bank and screenshots document v0.1 only.

## How Chesstle rates moves

The labels are independent heuristics. They have no guaranteed equivalence to another service. The engine evaluates root choices from the mover's perspective. Convert centipawns to a winning-chance proxy `(1 + tanh(cp / 385)) / 2`. Forced wins and losses are separate signed mate scores with proxy values 1 and 0. Store and display numeric evidence in White's perspective. A candidate's loss is the best available chance minus its own. A root line includes the expected opposing response.

- A single legal reply is Forced. Indexed continuations are Book.
- A Best candidate must lead the runner-up by at least 38 centipawns in the ordering used for ranking. Forced mate scores sort outside the centipawn range. Closely tied roots are excluded from top-move questions.
- Great and Brilliant require a consequential gap, at least 45% estimated mover chances, a runner-up below 85% and more than three legal moves. Obvious recaptures, routine captures and mate in one do not earn these labels. A sustained concession of two material points after both the second and fourth plies, an actual capture in reply and a chance gap of at least 12 percentage points can qualify as Brilliant. Otherwise the Great threshold is 23 points.
- Miss requires an identifiable capture, check or forced win in the better line, at least 82% initial chances, an outcome around equality and 25 to under 41 points lost. Excellent, Good, Inaccuracy and Mistake use separated loss bands in `scripts/classification.py`. Blunder starts at 41 points. The gaps intentionally leave some moves inconclusive.
- Hunter and Judge enumerate legal roots at depths 14 and 16. The best root and target label must agree. Candidate and best chance estimates must drift by less than seven and six points respectively. Hunter rejects a target if even one review label of that type lacks qualifying evidence. It accepts every qualifying move. Borderline midpoint labels support review only. Rating replay labels use depth 14, with a deeper confirmation attempt for exceptional moves. Only the six labels in `shared/scoring.json` can be puzzle targets.
- Rating, evaluation and move labels remain estimates from the selected sample and depth. Difficulty thresholds are initial calibration choices. Phase uses remaining non-pawn material, with 20 or fewer weighted points classified as endgame. The generator records mode-specific complexity from volatility, replay quality and length, mate distance and branching, viable alternatives, tactical loss or opening familiarity and transpositions.

## Shortest mate

`scripts/mates.py` checks distance against optional Gaviota tables for covered sparse positions, or requires two Stockfish analyses plus bounded proof. A shorter mate must be excluded. An attacking node needs one winning choice and a defending node must lose against every legal reply. A budget overrun is inconclusive. No candidate is published on an engine line alone. Exact table lines follow distance-optimal legal children. The engine-assisted route records up to three verified roots. Other roots can be checked after grading. The server recovers the original position from the player's ticket and validates the played prefix. It returns an opposing move and the available finding. An inconclusive search is distinct from losing the forced mate. The numerical guess alone controls the points.

## Public protocol

All API calls use same-origin JSON POST with `X-Chesstle: 1` and cookies. The player cookie is random. The server uses its digest, an opaque play ticket and a round suffix. Public responses are constructed from public fields. Puzzle IDs, catalog metadata and unrevealed secrets stay private. Only the grading transaction adds answers. The server ignores client score claims.

| Endpoint | Purpose |
| --- | --- |
| `/api/overview` | Server date, zone, resumed status and most recent prior completion |
| `/api/daily` | Bind or resume one play per anonymous player and server date |
| `/api/daily/answer` and `/api/daily/next` | Grade or advance once under an immediate transaction |
| `/api/practice` and `/api/practice/answer` | Independent uniform draws over available difficulties, then validated practice positions in that level. Previously dealt tickets exclude those puzzles for the same player. A bounded background queue generates replacements using randomized source offsets. Each ticket is graded once. |
| `/api/mate` | Analyze a legal continuation for the owner's submitted mate ticket |
| `/api/admin/login` | Rate-limited key verification and one-hour opaque session |
| `/api/admin` and `/api/admin/search` | Authenticated overview, drafting, publication, logout and candidate searches |

The admin digest uses a high-entropy random key. Session tokens are stored as hashes. Cookies are HttpOnly and SameSite Strict, with Secure and the host prefix on HTTPS. Requests require the configured origin, Host, content type, header and bounded body. See the [OWASP session guidance](https://cheatsheetseries.owasp.org/cheatsheets/Session_Management_Cheat_Sheet.html) and [CSRF guidance](https://cheatsheetseries.owasp.org/cheatsheets/Cross-Site_Request_Forgery_Prevention_Cheat_Sheet.html). These controls assume private filesystem access and a trusted loopback host. Anonymous cookies cannot establish a unique human identity. Clearing a profile loses access to that identity. This release does not include account recovery or competitive anti-cheating guarantees.

## Publication and results

`server/publishing.py` selects a mixed set of distinct positions. It prefers infrequently used puzzles, winning players and an evaluation endgame every third day when available. Easy, medium and hard count as 1, 2 and 3. Automatic selection requires at least two levels and a total from 10 through 14. A bounded search favors 12. Only an explicit override permits another mix. Search tolerances are evaluated in tenths. All other predicates remain mandatory.

A publication creates an immutable edition with six slots in one immediate transaction. Version, draft revision and affected attempt count are checked inside it. Replacements never rebind attempts. Recovery copies configuration to a draft. Promotion retires the old schedule atomically upon publication. The latest unretired edition for the server calendar date is active. Automatic deals exclude positions reserved on other current or future dates. Previous editions remain addressable only through their bound player tickets or administrator history.

Every completed play contributes one server-computed score to its edition. The histogram has twenty 30-point bins, with 600 included in the final bin. Percentile counts lower scores and half of ties, divided by the observed population. A single participant receives the count and mean only alongside the histogram. Normal overlays require at least 40 scores, positive variance, absolute skew below 0.75, excess kurtosis magnitude below 1 and a bounded empirical CDF discrepancy. This conservative display heuristic is not a formal normality test. The curve is scaled to counts per bin. The 600-point visual uses cumulative score, independent of which round earned the points.
