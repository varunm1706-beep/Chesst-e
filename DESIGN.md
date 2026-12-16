# Chesstle

Chesstle is a small, interactive chess playground. The opening screen should invite a move. During a round the position holds the player's attention. At the end, the score becomes a row of pieces.

## Type and spacing

Use locally bundled **Space Grotesk Variable** for the wordmark, titles and figures and **Manrope Variable** for buttons, instructions and supporting text. Use tabular numbers for changing scores. Keep display tracking at or above −0.04em. The title screen alone gets the large wordmark, with the rook-shaped t. Round headings range from 20 to 36px, prompts from 13 to 17px and controls from 13 to 16px. Tiny labels belong only on coordinates, compact status text and decoration.

Use a 4px spacing rhythm. Group icons and text with 4–8px gaps. Leave 12–20px between related controls and 24–48px between groups. Give the board and the title clear space. Reserve space for changing text, answer feedback and scores.

## Color

| CSS token | Value | Purpose |
| --- | --- | --- |
| --paper | #f8f8f1 | Warm page background |
| --ink | #19251e | Text, silhouettes and strong outlines |
| --muted | #5c665e | Instructions, metadata and secondary labels |
| --line | #d3d9cb | Rules and quiet boundaries |
| --panel-hi | #ebeee3 | Hover surfaces |
| --lime | #c1ed58 | Primary action and active square |
| --accent | #426221 | Dark green for focus, links and earned pieces |
| --square-light | #f0eed8 | Light board square |
| --square-dark | #90a68b | Dark board square |
| --histogram | #a9bf91 | Distribution bars |

Use dark text on lime and both square colors. Keep semantic color local to the symbol and its selection cue. Brilliant uses turquoise, Great blue, Best green, Mistake orange, Miss peach and Blunder red. Always pair color with a shape, label or both. Preserve visible keyboard focus and a distinct pressed outline.

## Controls and motion

Desktop icons are 35px, standard controls 32–40px and primary actions 42px high. Use modest padding, a 7px corner radius and 1px rules. Use at least 44px height for primary touch controls. Keep numerical grids compact and preserve focus and keyboard navigation. A 188px submission button keeps the label and arrow stable through pending, revealed and next states.

| Event | Timing and response |
| --- | --- |
| Hover and press | 130ms for color and border. Press down 1px and scale to 97.5%. |
| Selection | Grow a short underline over 180ms and tip the selected symbol slightly. |
| Pointer | Translate the four home studies by at most about 8px in opposing directions. |
| Home moves | Slide for 460ms. A knight takes two perpendicular steps in 490ms. Stamp its badge on arrival. |
| Game moves | Preserve the existing board transform, drag state and 175ms timing. |
| Route and puzzle | Fade routes over 130ms. Let the new position settle over 200ms. |
| Submission | Cross into the answer in 200ms in the space reserved for the form. Keep the action in place. |
| Results | Count toward the actual total. Each completed piece briefly lifts, followed by one final score accent and the statistics reveal. |

Use the shared easing curve in `src/styles.css`. Respect the player's motion preference, initially taken from the operating system. Disable automatic travel, pointer drift and animation when reduced motion is on. Manual piece moves must still work instantly. Keep the existing sound preferences, cue mapping, replay timings and cinematic triggers, including Skip. Never let a classification effect reveal a pending answer.

## Title screen and artwork

Frame the title with four interactive checkerboard fragments. Leave the center free for the daily action, practice link and current daily status. Keep the six direct practice links visible as a compact rank. On phones, place pairs of studies above and below the title.

Each study is a real, keyboard-operable button. Click, tap, Enter or Space moves its piece between the named squares. Update notation and destination together. Move a single piece every 3.65 seconds while idle, skipping the hovered or keyboard-focused study. Pause automatic movement in hidden tabs, offscreen or while a dialog is open.

Use the original SVG silhouettes in `src/Figure.tsx` for the title screen, mode selector and score sequence. Use the established board pieces and keep their attribution available. Paths, notation, marks and pieces must be independent elements. Never flatten the interface into artwork.

## Practice, rounds and results

- Practice uses a single alternating rank of six pieces, wrapping to two ranks on phones. Hover or focus previews the description. Activation goes directly to the named mode. Follow the game mode definitions in `shared/modes.json`.
- Keep the board dominant. On wide screens put the prompt and answer beside it. On narrow screens stack prompt, board, transport and answer. Keep stats below play. Avoid unnecessary scroll without shrinking the board or tap targets.
- Judge uses compact, labeled symbols in two columns on desktop and three on phones. An inactive choice has a quiet surface. Show the actual rating on the board only after submission.
- Overlap the answer and inert form in the same grid cell. Test the Submit Guess and Next Puzzle rectangles including scroll position across all six modes.
- Fill Pawn → Bishop → Knight → Rook → Queen → King sequentially. Clip each silhouette to its own ink bounds. Only earned milestones fill completely. Keep score, distribution, counts and percentile tied to the completed edition. Omit unavailable statistics.
- Before shipping visual changes, inspect live desktop and mobile renders, including a 320px-wide phone, a touch run, keyboard use and reduced motion. Check a complete round and a partial score. Record movement to verify it.

## Exclusions

No pixel art, golden horse, floating islands, static hero artwork, marketing sections, dashboard card grids, generated UI images, ornamental gradients, oversized actions, rainbow answer blocks, clipped button corners or fabricated player data. Keep new motion brief and tied to a move, input or game event.
