# Chesstle development plan

Base is origin/main bc752e834092c33084dad18d7653700ad7c7b531. Keep React, Vite, Motion, chess.js, Lucide, Python chess, the UCI cache, SQLite and the existing score curves. Preserve legacy bank and attempts for archival access. No branch merge, launch, build, browser automation or test execution in this pass.

1. Define strict puzzle evidence and legal replay contracts. Ingest bounded rated PGN, puzzle CSV and opening TSV samples privately. Use two depths, MultiPV, root alternatives, exact mate proof where feasible and explicit rejection on uncertainty. Keep offline work separate from ordinary play.
2. Build an indexed private catalog with provenance and difficulty. Select balanced daily sets with rotation and immutable version membership. Bind anonymous players and practice deals to server-issued credentials. Expose a public projection until transactional grading succeeds.
3. Add local administrator initialization, session management and same-origin checks. Implement indexed search, bounded generation on shortage, candidate recovery, explicit acceptance, drafts and atomic publication with participant-aware confirmation and history.
4. Reuse board identities, move generation, promotion and replay. Add orientation, keyboard and pointer handling, accessible move symbols, feedback and persistent audio preferences. Gate cinematic events on grading. Handle interrupted playback and unavailable media.
5. Connect the six variants, post-answer exploration, stable submit control, settings and responsive control room. Drive final piece fills from the total. Draw empirical statistics from eligible completed attempts within the exact edition.
6. Finish homepage art and interactions. Review source and contracts, document operations, unresolved asset rights and future checks.

## Visual direction

An amber pixel-art knight rises from floating chess squares in an indigo sky. The home page pairs the existing Chesstle wordmark with “Six puzzles. One daily score.”, Play daily challenge, Practice and the server date. A cream Practice room uses six ruled rows and pixel pieces. Preserve the existing knight mark, board SVG set and pixel pieces. Use the separate generated sky illustration without a color wash. A short entrance, pointer-driven parallax and stepped knight-route accents lead into a quieter board. Reduce motion and pause offscreen.

Use midnight #101426, panel #1b233e, ivory #fff1d3, amber #ffbf62, muted #b0b9d6 and the existing caramel board. Georgia display headings, Manrope controls and body. Use a 4/8/12/16/24/32 spacing scale, modest corner radii, Lucide outlines, saturated move glyphs and amber primary actions. Desktop puts the board left, one prompt and fixed action slot right. Mobile stacks the prompt, board and controls. Results use one sequential score strip, one histogram and a ruled breakdown. Control Room prioritizes date, filters, board, evidence and explicit publication actions.
