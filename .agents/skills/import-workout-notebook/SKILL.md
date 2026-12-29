---
name: import-workout-notebook
description: >-
  Extract handwritten workout pages from a phone video or photos, transcribe
  them into data/workouts.json, map Swedish or custom exercise names in
  data/exercises.json, and validate the updated JSON. Use whenever the user
  shares a workout notebook video or photos to import into Training Buddy.
---

# Import Workout Notebook (Video or Photos → JSON)

Follow this fast, repeatable workflow whenever the user provides a video of
flipping through their workout notebook (especially phone `.mp4` files that may
exceed `read_file`'s 100 MB limit or be rotated sideways).

## Prerequisites

The helper script [extract_pages.py](./scripts/extract_pages.py) uses `ffmpeg`
from `PATH` or the repo-local gitignored `.tools/pylibs` (`imageio-ffmpeg`).
If `.tools/pylibs` is missing on a fresh machine, install it once:

```powershell
python -m pip install --target ".tools/pylibs" imageio-ffmpeg
```

## Workflow

### 1. Copy External Video to Scratch (if outside workspace)

If the video lives outside the workspace (e.g. `C:\Users\chris\Downloads\...`),
copy it into your conversation scratch folder first (or pass it directly if
already inside the workspace/inbox):

```powershell
Copy-Item -LiteralPath "C:\Users\chris\Downloads\<file>.mp4" -Destination "<scratch>\input.mp4" -Force
```

*(Note: copying from `Downloads` may require `BypassSandbox: true`; everything
after this step runs inside the sandbox.)*

### 2. Extract 1-FPS Frames & Contact Sheet

Run `preview` to extract 1 frame/second and generate a single tiled
`contact_sheet.jpg` (7 columns, numbered left-to-right starting at 1):

```powershell
python .agents/skills/import-workout-notebook/scripts/extract_pages.py preview "<scratch>\input.mp4" --out "<scratch>\notebook" --fps 1
```

View `<scratch>\notebook\contact_sheet.jpg` with `read_file` (`MediaResolution: "medium"`).
Identify:
1. One crisp, hand-free frame number for each distinct notebook spread.
2. Whether the pages need rotation (`ccw` if dates are on the right edge reading
   downwards, `cw` if on the left edge, `none` if already upright).

### 3. Export Selected Spreads Upright

Run `pick` with the chosen frame numbers:

```powershell
python .agents/skills/import-workout-notebook/scripts/extract_pages.py pick "<scratch>\notebook" --frames 2,9,15,23 --rotate ccw
```

### 4. Transcribe at High Resolution

Read all exported `<scratch>\notebook\pages\page_*.jpg` files **in parallel**
using `read_file` with `ImageOptions: { MediaResolution: "high" }`.

When transcribing:
- Check `data/exercises.json` first to match known exercise names and Swedish /
  custom aliases.
- Apply the user's established notebook conventions (see below).
- Preserve optional workout-level and exercise-level comments in `"comment"`
  fields (never include comments in math).
- If any *new* exercise name, muscle mapping, or ambiguous digit appears, ask
  the user before modifying `data/exercises.json` or `data/workouts.json` so
  mappings stay clean and consistent.

## User's Notebook Conventions

- **Set format**: `reps x weight` (in kg, decimal comma `,` → `.`), e.g. `10 x 80` → `{ "reps": 10, "weight": 80 }`. Bodyweight (`BW`) → `"weight": 0`.
- **Partial reps (`12+1 x 27`)**: The `+N` are partial reps counted separately: `{ "reps": 12, "partials": 1, "weight": 27 }`.
- **Drop sets (`7 x 85 + 8 x 40`)**: Count as **1 working set** with `"dropSets": [{ "reps": 8, "weight": 40 }]`.
- **Dumbbells**: Record weight **per dumbbell** as written (do NOT double).
- **Parentheses weights (`11 x 70 (70)`, `Facepulls (36)`)**: Reference weights from the previous session — ignore them in JSON.
- **Gym tags (`Mjär` / `Mjärdevi`)**: Different gym with different machine stacks; store `"gym": "Mjärdevi"` on the workout object (do NOT convert weights).
- **Sick notes (`Sjuk`, `1 vecka sjuk`, `Sjuk länge`)**: Store in workout `"comment"` (explains time off / lighter weights).
- **Dorian Deadlift `2+1` note**: Means alternating 2 Dorian deadlifts + 1 regular deadlift throughout the set — record in `"comment"` (do not alter set reps).
- **Cable stack top add-on weight icon (`+` weight drawing on 2:1 pulley)**: 2.3 kg top plate ≈ `+1.1 kg` effective on the 2:1 pulley (e.g. `6.8` → `7.9`, `4.5` → `5.6`); note in `"comment"`.
- **Muscle-group math**: Primary muscle groups only (no fractional secondary-muscle credit).
- **Custom / Swedish exercises already mapped in `data/exercises.json`**:
  - `Cbum utfall` / `Cbum` → `cbum-lunges` (Quads)
  - `Clown curl` → `clown-curl` (Biceps — angled bench curl variation)
  - `T-bar squat` → `t-bar-squat` (Quads)
  - `Dorian deadlift` → `dorian-deadlift` (Back)
  - `Släde` (`vändor` = laps) → `sled` (Quads; `reps` = laps, `weight` = sled weight)
  - `Uppsteg (61cm)` (`1ben`) → `step-up` (Quads)
  - `1H Tri ext` / `Tri 1H push` / `Tri pulldown 1H` → `single-arm-tricep-pushdown` (Triceps)
  - `Latsdrag` / `Latsdrag maskin` → `lat-pulldown` (Back)
  - `Benpress maskin` → `leg-press` (Quads), `DB fly` → `db-fly` (Chest)
  - `Adductor` / `Abductor` → separate `Adductors` / `Abductors` muscle groups
  - `Bänk` → `bench-press`, `Incline DB` → `incline-db-press`, `Hörn flyes` → `cable-fly`, `Rope lat delt` / `Lat delt` / `Lat raise` / `laterar delt` → `cable-lateral-raise`, `Tri rope pushdown` / `Rope tri push` / `Rope tri` / `Tri rope` → `tricep-rope-pushdown`, `Rope ab` / `Rope Abs` → `rope-ab`, `Preacher` → `preacher-curl`.

### 5. Update Data & Validate

After updating `data/exercises.json` and `data/workouts.json`, run the validator:

```powershell
python .agents/skills/import-workout-notebook/scripts/extract_pages.py validate
```

Verify that zero exercises are unmapped and all muscle group references match
`data/exercises.json`.
