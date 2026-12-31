# Architecture

This guide describes how Quiz World works as the code stands. File paths are relative to the
repository root.

## Overview

Quiz World has two modes on one home page (`frontend/index.html`), switched with a tab whose
choice is kept in `localStorage` under `homeMode` (`frontend/js/quiz/quizEngine.js`).
**Study Mode** runs entirely in the browser: subjects, imported question files, history, notes
and saved questions live in `localStorage` and are never sent to the API. **Compete Mode** uses
the Express + MongoDB API in `backend/` to create tests, join them, submit answers and rank
participants on a leaderboard.

## System diagram

```mermaid
flowchart LR
    subgraph Browser["User's browser"]
        UI["Static pages: index.html, login.html, signup.html, tests.html, test.html"]
        LS[("localStorage: Study Mode data, isAuthenticated flag, homeMode")]
        CK["httpOnly cookie 'token' (JWT)"]
    end

    Netlify["Netlify: publishes frontend/ (netlify.toml, no build step)"] -->|"HTML, CSS, JS"| UI
    UI <-->|"Study Mode reads and writes"| LS
    GIS["Google Identity Services (gsi/client)"] -->|"ID token (credential)"| UI

    subgraph Render["Render: backend/ (render.yaml)"]
        APP["Express app (backend/server.js)"]
        MW["helmet, CORS, originGuard, JSON parser (1 MB), mongoSanitize, rate limits"]
        AUTH["/api/auth"]
        TESTS["/api/tests (protect)"]
        QB["/api/question-bank (protect)"]
        PUB["/api/public/tests (no login, read-only)"]
    end

    UI -->|"Compete Mode: fetch, credentials 'include'"| APP
    UI -->|"public pages: fetch, credentials 'omit'"| APP
    APP --> MW
    MW --> AUTH
    MW --> TESTS
    MW --> QB
    MW --> PUB
    AUTH -.->|"Set-Cookie"| CK
    CK -.->|"sent with Compete Mode requests"| APP

    AUTH & TESTS & QB & PUB -->|"Mongoose"| DB[("MongoDB")]
    AUTH -->|"verifyIdToken"| GOOG["Google OAuth2 (google-auth-library)"]
    AUTH -->|"password-reset code"| SMTP["Gmail SMTP (nodemailer)"]
    UI -.->|"Study Mode AI chat and translation"| EXT["text.pollinations.ai, api.mymemory.translated.net"]
```

Notes:

- `frontend/js/config.js` sets `API_BASE_URL` to `http://localhost:5001/api` when the page is
  served from `localhost`, and to the Render URL otherwise.
- `netlify.toml` rewrites unknown paths to `/index.html` with status 200.
- The Study Mode AI chat and translation popup call third-party services directly from the
  browser with the question text (`frontend/js/quiz/quizEngine.js`); the backend is not involved.

## Request flow: join by code, submit, get a rank

Every `/api/tests` request first passes the middleware chain in `backend/server.js`, then
`protect` (`backend/middleware/authMiddleware.js`).

```mermaid
sequenceDiagram
    autonumber
    actor P as Participant browser
    actor C as Creator browser
    participant API as Express API
    participant DB as MongoDB

    Note over API: helmet, CORS, originGuard, mongoSanitize, global rate limit, protect (JWT)
    P->>API: POST /api/tests/find-by-code with code
    API->>DB: Test.findOne by secretCode and type groupwise
    API-->>P: testId
    P->>API: POST /api/tests/:id/join with secretCode
    API->>DB: findById, verifySecretCode, addParticipant, save
    API-->>P: Joined test successfully
    C->>API: POST /api/tests/:id/start
    API->>DB: status active, endTime = now + duration
    P->>API: GET /api/tests/:id
    API-->>P: questions and options, without correctAnswer
    P->>API: POST /api/tests/:id/submit with answers array
    API->>API: autoExpireIfNeeded, scoreAnswers (backend/utils/scoring.js)
    API->>DB: findOneAndUpdate where test is active and participant not completed
    API-->>P: score and totalQuestions
    P->>API: GET /api/tests/:id/results
    API->>DB: findById, populate participants.user
    API-->>P: participants sorted by score with rank, plus myRank
```

Details from `backend/controllers/testController.js`:

- `joinTest` refuses personal tests, requires the secret code for groupwise tests, and
  `addParticipant` (`backend/models/Test.js`) refuses duplicates and full tests.
- `submitAnswer` returns 409 if the conditional update matches nothing, so a second or
  concurrent submission cannot overwrite a scored attempt.
- `getResults` sorts all participants by score only (ties are not broken) and is open only to
  the creator and participants.

## Data model

Three Mongoose models: `User`, `Test` and `QuestionBank` (`backend/models/`). Questions and
participants are subdocuments embedded in `Test`; answers are embedded in each participant.
Study Mode data is not part of this model.

```mermaid
erDiagram
    USER ||--o{ TEST : "creates (creator)"
    USER ||--o{ QUESTION_BANK : "owns (creator)"
    USER ||--o{ PARTICIPANT : "takes part as (participants.user)"
    TEST ||--o{ QUESTION : "embeds questions"
    TEST ||--o{ PARTICIPANT : "embeds participants"
    PARTICIPANT ||--o{ ANSWER : "embeds answers"

    USER {
        ObjectId _id PK
        string name
        string email UK
        string password "bcrypt hash, select false"
        string googleId UK "sparse, select false"
        string authProvider "local or google"
        string role "user, admin or moderator"
        boolean isVerified
        boolean isActive
        string otp "SHA-256 hash, select false"
        date otpExpiry
        number otpAttempts
        date lastLogin
    }
    TEST {
        ObjectId _id PK
        ObjectId creator FK
        string title
        string type "personal, groupwise or public"
        string status "draft, waiting, active or completed"
        string secretCode "select false"
        number maxParticipants "2 to 100"
        number duration "minutes, default 30"
        date startTime
        date endTime
        boolean isActive
        string subject
    }
    QUESTION {
        string question
        array options "strings"
        number correctAnswer "option index"
        string explanation
    }
    PARTICIPANT {
        ObjectId user FK
        date joinedAt
        number score
        string status "joined, in-progress or completed"
        date completedAt
    }
    ANSWER {
        number questionIndex
        number selectedOption
        boolean isCorrect
        number timeTaken
    }
    QUESTION_BANK {
        ObjectId _id PK
        ObjectId creator FK
        string question
        array options "strings"
        number correctAnswer
        string subject
    }
```

`Test` has indexes on `{ type, status, createdAt }`, `{ creator }` and `{ secretCode }`. Its
title, type and subject are required only when `status` is not `draft`, which lets the create
form auto-save incomplete drafts (`POST /api/tests/draft`, `PUT /api/tests/draft/:id`,
`POST /api/tests/:id/finalize`).

## Auth and security

- **Password accounts**: `signup` and `login` in `backend/controllers/authController.js`.
  Passwords are hashed with bcrypt (cost 12) in a `pre('save')` hook in `backend/models/User.js`.
  Signup creates accounts with `isVerified: true`; email verification is not implemented.
- **Session token**: `backend/utils/sendTokenResponse.js` signs a JWT (`backend/utils/generateToken.js`:
  user id and role, expiry `JWT_EXPIRE` or 7 days) and sets it as the `httpOnly` cookie `token`.
  In production the cookie is `SameSite=None; Secure; Partitioned` because the Netlify frontend
  and the Render API are different sites; `COOKIE_SAMESITE` can override this. The token is also
  in the JSON response, but the frontend does not store it (`frontend/login.html`).
- **Route protection**: `protect` (`backend/middleware/authMiddleware.js`) reads a Bearer header
  or the cookie, verifies the JWT, loads the user and rejects unverified or deactivated accounts.
  Ownership is checked inside controllers (creator-only start, end, update, delete, duplicate,
  analytics). The `authorize` and `optionalAuth` helpers exist but no route uses them.
- **Client-side gate**: Study Mode is open to guests. `frontend/js/init.js` only sets
  `window.isLoggedIn` from `isAuthenticated` in web storage, and Compete Mode shows a log-in
  prompt instead of its tests when that is false. This is UI only; the API enforces auth.
- **Google sign-in**: `login.html` and `signup.html` load Google Identity Services and post the
  ID token to `POST /api/auth/google`. `backend/controllers/googleAuthController.js` verifies it
  against `GOOGLE_CLIENT_ID`, requires `email_verified`, links `googleId` to an existing account
  with the same email or creates a new `google` account, and returns 503 in production when
  `GOOGLE_CLIENT_ID` is not set.
- **Password reset**: a 6-digit code from `crypto.randomInt`, stored as a SHA-256 hash, valid
  10 minutes, compared in constant time. `User.reserveOtpAttempt` atomically counts guesses and
  the code is cleared after 5 wrong ones. Reset-password gives one error for an unknown email,
  a missing, expired or wrong code, and a used-up code.
- **CSRF**: `backend/middleware/originGuard.js` rejects POST, PUT and DELETE requests whose
  `Origin` (or `Referer`) is not in the allow-list from `backend/config/allowedOrigins.js`
  (`FRONTEND_URL`, the deployed Netlify origin, and localhost origins outside production).
  The same list feeds CORS with `credentials: true` in `backend/server.js`.
- **Validation**: the auth controllers reject non-string fields with 400 (`allStrings` in
  `authController.js`), `submitAnswer` requires an array, controllers escape user text with
  `validator.escape`, and Mongoose schema validators apply on save. `express-mongo-sanitize`
  strips `$` operators from input, and JSON bodies are capped at 1 MB. Submitted answers are
  re-scored on the server by `backend/utils/scoring.js`.
- **Rate limiting** (`express-rate-limit`): 100 requests per 15 minutes on `/api/` (skipped when
  `NODE_ENV=test`), and per route in `backend/routes/auth.js`: signup 100 per hour, login 10 per
  15 minutes (successful logins not counted), Google 30, forgot-password 5 and reset-password 10
  per 15 minutes. `trust proxy` defaults to 1 hop so limits apply per visitor behind Render
  (`TRUST_PROXY`).
- **Other**: `helmet` sets security headers and a CSP; the global error handler returns generic
  messages for server errors; test content from `GET /api/tests/:id` is shown only to the creator
  and participants; the public endpoints never return creator names or participant lists.

## Key design decisions

- **Study Mode stays in the browser.** All Study Mode state is in `localStorage`
  (`frontend/js/features/library.js`, `frontend/js/features/history.js`), with `.xlsx`/`.csv`
  import through SheetJS and a JSON export of every key for backup. The Read & Remember review
  schedule (`frontend/js/features/review-schedule.js`) is one more key per subject,
  `rrSchedule_<subject>`, mapping question text to its Leitner box and due time, so deleting,
  renaming or backing up a subject carries it along. The README describes this
  mode as an offline-first personal tool, so it needs no API calls or server storage.
- **JWT in an httpOnly cookie, guarded by an Origin check.** Keeping the token out of
  `localStorage` means injected scripts cannot read it (`frontend/login.html`). Because the
  cross-site cookie must be `SameSite=None`, CORS alone would not stop a cross-site form POST, so
  `backend/middleware/originGuard.js` blocks foreign origins (reasoning in the comments of
  `backend/utils/sendTokenResponse.js` and `originGuard.js`).
- **Participants and answers embedded in the test document.** Submission is a single
  `findOneAndUpdate` with `$elemMatch` and the positional `$` operator, which makes "submit once"
  atomic without transactions (`backend/controllers/testController.js`, `backend/models/Test.js`).
- **The server never trusts the client's score.** `backend/utils/scoring.js` ignores
  out-of-range or duplicate question indexes and keeps only the first answer per question, so the
  score cannot exceed the number of questions.
- **Expiry on read instead of a scheduler.** `autoExpireIfNeeded` marks an active test as
  completed when it is read or submitted after `endTime`; the public controller reports such a
  test as completed without writing (`backend/controllers/testController.js`,
  `backend/controllers/publicTestController.js`).
- **Separate read-only public endpoints.** `/api/public/tests` serves `frontend/tests.html` and
  `frontend/test.html` without login so people and search engines can find public tests. It
  serves only active, non-draft public tests and returns correct answers only after a test has
  finished (comments in `backend/controllers/publicTestController.js`).

## Testing and CI

- **Jest** (`backend/jest.config.js`) has two projects:
  - `unit` (`backend/tests/unit/`): answer scoring, User OTP helpers, auth cookie options and
    allowed origins, `originGuard`, and the public test controller with a mocked model.
  - `integration` (`backend/tests/integration/`): Supertest against the app exported by
    `backend/server.js`, using `mongodb-memory-server` (`backend/tests/setup/db.js`, which also
    mocks `backend/utils/sendEmail.js`). Covers signup, login, `/me`, password reset and code
    burning, the CSRF origin check, logout, drafts, Google sign-in (with `google-auth-library`
    mocked), public test pages, the question bank, and the test lifecycle: create, update, join
    by code, content hiding, start, submit (including duplicate-answer and double-submit cases),
    results, delete and duplicate.
- **Playwright** (`e2e/`): `e2e/playwright.config.js` starts the real backend (`node server.js`,
  waiting on `http://localhost:5001/api/health`) and serves `frontend/` on port 5500. It needs a
  real MongoDB from `backend/.env` and runs one worker. Specs cover the auth pages
  (`auth.spec.js`), the Study/Compete switcher and adding a subject (`study-mode.spec.js`), and
  the Compete lifecycle, groupwise join by code, and creator edit/end/delete
  (`compete-mode.spec.js`).
- **CI**: `.github/workflows/ci.yml` ("Backend CI") runs on pushes and pull requests to `main`
  or `master`. It uses Node 20 on Ubuntu, runs `npm ci` and `npm test` in `backend/` with
  placeholder `MONGODB_URI`, `JWT_SECRET` and `FRONTEND_URL`, so both Jest projects run. The
  Playwright suite is not run in CI.
