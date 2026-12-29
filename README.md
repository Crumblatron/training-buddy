# Training Buddy

A zero-build, offline-capable Progressive Web App (PWA) for tracking gym volume and progress over time from clean JSON files.

## Run Locally (Windows)

Python 3 is all you need—no build step or `node_modules` required:

```powershell
python -m http.server 8000
```

Open `http://localhost:8000` in Chrome or Edge. You can click **Install App** in the top bar (or browser address bar) to install it as a standalone Windows app.

## Install on Android (Free Hosting via GitHub Pages)

1. Push this folder to a GitHub repository.
2. In your repo: **Settings → Pages → Build and deployment → Source: Deploy from a branch (`main` / root)**.
3. Open your GitHub Pages URL in Chrome on Android and tap **Menu → Install app** (or **Add to Home screen**).
4. Whenever you push updated `data/workouts.json`, the app fetches the latest data automatically next time you open it online, and continues working offline in the gym.

## Data Format

- **`data/exercises.json`**: Exercise catalog mapping canonical names and handwritten aliases (e.g. `"Incline DB press"`) to primary and secondary muscle groups.
- **`data/workouts.json`**: Chronological sessions with sets (`{ "reps": 10, "weight": 80 }`) and optional `comment` fields on both workouts and individual exercises. Comments are shown in the Log and Exercise History views without affecting numerical volume calculations.

## Adding Workouts (Chat-to-Git Workflow)

1. Take photos or a short video slowly flipping through your handwritten notebook pages.
2. Share them in a chat session to transcribe and append to `data/workouts.json`.
3. Commit and push—both Windows and Android update automatically.
