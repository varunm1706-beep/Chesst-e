from pathlib import Path
import json

ROOT = Path(__file__).resolve().parents[1]
DATA = ROOT / "data"
MODES = json.loads((ROOT / "shared/modes.json").read_text(encoding="utf-8-sig"))
MODE_IDS = tuple(mode["id"] for mode in MODES)
SCORING = json.loads((ROOT / "shared/scoring.json").read_text(encoding="utf-8"))
CLASSES = tuple(SCORING["similar"])
TARGETS = tuple(SCORING["targets"])
