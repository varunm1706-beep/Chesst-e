# Chesstle V0.1

Chesstle is a local chess puzzle game with six rounds in the Daily Challenge and unlimited practice for each puzzle type. You read positions, replay games and submit guesses without playing a full chess match.

## Start on Windows

Install Node.js 22.12+ and Python 3.12+ and make sure both are on PATH. From this repository in PowerShell, run:

```powershell
.\start.ps1
```

Open [Chesstle at http://127.0.0.1:4173](http://127.0.0.1:4173). The first run installs dependencies, builds the UI, and starts the Python service. Later starts reuse installed dependencies. The bundled question bank is ready to play offline after setup. Stockfish and the source datasets are needed only to generate questions. Stop the server with Ctrl+C.

If PowerShell script execution is unavailable, run the equivalent commands:

```powershell
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
npm.cmd ci
npm.cmd run build
.\.venv\Scripts\python.exe -m server.app
```

For UI development, run `npm.cmd run dev` alongside the Python service and use the Vite URL printed in the terminal.

## Play

| Mode | What you do | Bank |
| --- | --- | ---: |
| Evaluation Guesser | Estimate the Stockfish evaluation in pawns from White’s perspective | 24 |
| Elo Guesser | Replay a rated match and estimate the winner’s Lichess rating | 24 |
| Mate Count | Find the minimum moves to a forced mate against best defence | 24 |
| Move Hunter | Click or drag to play a legal move that fits the clue | 24 |
| Opening Detective | Identify an opening family from pieces missing on the starting squares | 24 |
| Move Judge | Replay a move and classify its quality | 24 |

The Daily Challenge changes at midnight UTC. Everyone with the same day and bank version gets the same six puzzles. Your anonymous player ID is stored in your browser, and progress is saved in `data/attempts.sqlite3`. Practice keeps scores and tracks questions already dealt in the current cycle on that browser. The daily total is capped at 600. The results screen copies a spoiler-free score and six-round summary to the clipboard.

### Board notes and review

Right-drag to draw arrows and right-click a square to highlight it. Hold Shift for green, Ctrl for red or Alt for blue. Repeat a mark to remove it, or left-click to clear the board. Use **Draw** for touch input, then **Done** to resume moving pieces.

Move badges appear only after answering. Move Judge and correct Move Hunter answers use the recorded puzzle classification. Other Move Hunter guesses and Elo replays use offline Stockfish depth-10 analysis with Chesstle’s classification rules. Review labels are estimates and never change the puzzle score. Engine solutions show the best move, opening lines show book moves, and mate lines show optimal play.

After replacing the question bank, run `python -m scripts.review PATH_TO_STOCKFISH` from the project root to rebuild `data/ratings.json` and restart the service.

## Verify and extend

```powershell
npm.cmd run build
.\.venv\Scripts\python.exe -m unittest discover -s tests -v
# With the server running and Microsoft Edge installed
npm.cmd run test:browser
```

Browser tests cover the complete challenge and all six practice modes, refresh recovery, play controls, click-to-move, drag-and-drop, copying results, answering on mobile, reduced motion, and recovering from a temporary API error. Browser tests write new screenshots to `.cache/screenshots/`. Prototype screenshots are in [docs/screenshots](docs/screenshots/).

[Architecture, scoring, data sources, bank generation and known limitations](docs/ARCHITECTURE.md)

[Chess-piece art attribution](public/pieces/NOTICE.txt)
