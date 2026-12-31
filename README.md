# Quiz App

[![CI](https://github.com/rajak73/quiz-app/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/rajak73/quiz-app/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)
[![Live demo](https://img.shields.io/badge/Live_demo-Quiz_World-4f46e5?logo=netlify&logoColor=white)](https://majestic-praline-3d0121.netlify.app)
![Node.js](https://img.shields.io/badge/Node.js-20-339933?logo=nodedotjs&logoColor=white)
![Express](https://img.shields.io/badge/Express-4-000000?logo=express&logoColor=white)
![MongoDB](https://img.shields.io/badge/MongoDB-Mongoose-47A248?logo=mongodb&logoColor=white)
![Tests](https://img.shields.io/badge/Tests-Jest_%2B_Playwright-C21325?logo=jest&logoColor=white)
[![CodeQL](https://github.com/rajak73/quiz-app/actions/workflows/codeql.yml/badge.svg?branch=main)](https://github.com/rajak73/quiz-app/actions/workflows/codeql.yml)
[![OpenSSF Scorecard](https://api.securityscorecards.dev/projects/github.com/rajak73/quiz-app/badge)](https://securityscorecards.dev/viewer/?uri=github.com/rajak73/quiz-app)

📐 **Architecture:** see [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) for diagrams, the data model and key design decisions.

A full-stack quiz web app with two distinct modes:

- **📖 Study Mode** — a personal, offline-first self-study tool. Everything lives in the
  browser's `localStorage`: subjects, question libraries, file uploads, spaced-repetition review
  in "Read & Remember" (Leitner boxes: a card you get comes back after 1, 3, 7, then 16 days),
  AI-assisted explanations/translation, and quiz history. No account data
  ever leaves the browser for this mode, and it needs no account: guests can open it, load the
  demo questions or download `frontend/samples/sample-questions.csv` to see the sheet format.
- **🏆 Compete Mode** — a real multiplayer quiz system backed by the API + database: create
  personal/groupwise/public tests, join by secret code, take a timed quiz with a live countdown,
  see a ranked leaderboard, and (as the creator) view per-question analytics and manage your
  tests (edit/end/delete).

Users switch between the two with a tab at the top of the home page; the choice is remembered
per browser.

## Project structure

```
backend/     Node.js + Express + MongoDB API (auth, tests, question bank)
frontend/    Static HTML/CSS/vanilla JS — no build step, no framework
e2e/         Playwright end-to-end tests that drive the real app in a browser
```

- Backend: `backend/README`-worthy bits — MVC-ish layout (`models/`, `controllers/`,
  `routes/`, `middleware/`, `utils/`), JWT auth via httpOnly cookies, `helmet` + rate limiting +
  `express-mongo-sanitize` for baseline security, Jest + Supertest + `mongodb-memory-server` for
  integration tests (`backend/tests/integration/`).
- Frontend: no bundler — plain `<script>` tags. `frontend/js/quiz/quizEngine.js` (Study Mode +
  Compete Mode UI logic) must load *after* `frontend/js/features/{history,library,search}.js`
  and `frontend/js/analytics/results.js`, since it references functions those files define.
  `frontend/js/api/*.js` are ES modules (`apiClient.js`, `authApi.js`, `testApi.js`) that wrap
  backend calls.

## Running locally

[![Open in GitHub Codespaces](https://github.com/codespaces/badge.svg)](https://codespaces.new/rajak73/quiz-app?quickstart=1)

The quickest start is the dev container. Open the repo in GitHub Codespaces (button above), or in VS Code with **Dev Containers: Reopen in Container**. It has Node 22, Python 3 and MongoDB 7. It installs the backend dependencies and writes `backend/.env` with a fresh `JWT_SECRET`. Then start the backend and the frontend as in steps 1 and 2 below (skip `cp` and `npm install`).

Open the frontend from VS Code (desktop), which forwards port 5500 to `localhost`. In a browser-only Codespace the page isn't on `localhost`, so `frontend/js/config.js` would send its API calls to the production API.

To set it up on your own machine instead:

You need: Node.js, a local MongoDB (or an Atlas connection string), and Python 3 (just for a
throwaway static file server — nothing else uses it).

1. **Backend**
   ```bash
   cd backend
   cp .env.example .env   # local defaults; change JWT_SECRET, add Google/email keys if you need them
   npm install
   npm run dev             # or: node server.js
   ```
   Runs on `http://localhost:5001` (see `PORT` in `.env`) against the local MongoDB in `MONGODB_URI`.

2. **Frontend** (separate terminal)
   ```bash
   cd frontend
   python3 -m http.server 5500
   ```
   Open `http://localhost:5500/login.html`. `frontend/js/config.js` auto-points API calls at
   `localhost:5001` when the page itself is served from `localhost` or `127.0.0.1`.

   Port 5500 isn't arbitrary — it's one of the origins already allowed in
   `backend/config/allowedOrigins.js` alongside `localhost:3000`/`5000`. Serving from a different port will hit CORS
   errors unless you add it there too.

## Testing

- **Backend tests**: `cd backend && npm test` runs two Jest projects:
  - `npm run test:unit` — pure logic (answer scoring, OTP helpers, cookie/origin config,
    CSRF origin check). No database, runs anywhere.
  - `npm run test:integration` — HTTP tests with Supertest against an in-memory MongoDB
    (`mongodb-memory-server` downloads a MongoDB binary on first run, so it needs internet
    access once).
  Both run in CI on every push/PR via `.github/workflows/ci.yml`. Locally they need
  `backend/.env` (the copy of `.env.example` is enough), because `server.js` refuses to load
  without `MONGODB_URI`, `JWT_SECRET` and `FRONTEND_URL`.
- **End-to-end tests**: `cd e2e && npm install && npx playwright install chromium && npm test`
  — drives signup/login, the Study/Compete mode switcher, and the full Compete-mode lifecycle
  in a real Chromium browser against your local backend + MongoDB. See `e2e/README.md`.

## Security model (short version)

- **Sessions**: a JWT in an `httpOnly` cookie named `token` (never stored in `localStorage`).
  The frontend (Netlify) and API (Render) are on different sites, so in production the cookie
  is `SameSite=None; Secure; Partitioned` and every fetch uses `credentials: 'include'`.
- **CSRF**: because that cookie is sent cross-site, the API refuses POST/PUT/DELETE requests
  whose `Origin` (or `Referer`) is not in the allow-list built from `FRONTEND_URL`
  (`backend/middleware/originGuard.js`).
- **Rate limits**: global + per-route limits (login, Google sign-in, forgot/reset password).
  `app.set('trust proxy', 1)` makes them per visitor behind Render's proxy (`TRUST_PROXY`).
- **Password reset**: 6-digit code from `crypto.randomInt`, stored hashed, 10-minute expiry,
  at most 5 guesses per code (then it is burned), same error for unknown emails.
- **Google sign-in**: only accepted when Google marks the email as verified.
- **Group tests**: questions and participant names from `GET /api/tests/:id` are only
  returned to the creator and to people who joined (with the secret code for groupwise tests).
- **Rendering**: anything from the API that ends up in `innerHTML` goes through DOMPurify.
- **Public test pages**: `GET /api/public/tests` and `GET /api/public/tests/:id` need no login and
  power `frontend/tests.html` and `frontend/test.html`. They serve only active public, non-draft
  tests, never the creator's name or the participant list, and include correct answers only
  after a test has finished. Those pages put API text on screen with `textContent` only.

## Deploying

See `DEPLOYMENT_GUIDE.md`. Short version: backend → Render (`render.yaml`, root dir `backend`),
frontend → Netlify (`netlify.toml`, publishes `frontend/` as a static site).

## Known limitations

- New accounts are marked verified at signup; there is no verification email. Password-reset
  emails need `EMAIL_USER`/`EMAIL_PASS` (Gmail SMTP) in `backend/.env`; without them,
  forgot-password emails fail to send.
- The Compete-mode quiz-taking UI is functional but intentionally minimal (no rich media,
  question types are single-choice only).

## Contributing

Pull requests are welcome. Issues labelled [good first issue](https://github.com/rajak73/quiz-app/issues?q=is%3Aissue+is%3Aopen+label%3A%22good+first+issue%22) touch a few files and
say where to start and how to test; [help wanted](https://github.com/rajak73/quiz-app/issues?q=is%3Aissue+is%3Aopen+label%3A%22help+wanted%22) issues are bigger and come with a
suggested approach. Comment on one to claim it, then follow [CONTRIBUTING.md](CONTRIBUTING.md). Found a bug or have an idea? Open an issue.
