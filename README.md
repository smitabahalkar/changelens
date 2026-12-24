# ChangeLens

**Understand the downstream impact and behavioral risks of a Pull Request before you merge.**

ChangeLens is a full-stack developer tool for React and TypeScript teams that combines **deterministic TypeScript AST dependency tracing** with **evidence-grounded AI risk analysis** (`OpenAI gpt-4o-mini`). Instead of reading a Git diff in isolation, developers can see what other files depend on their changes, which behavioral regressions are plausible, and which targeted tests to run.

- **Live Demo:** [https://changelens-red.vercel.app/](https://changelens-red.vercel.app/)
- **Repository:** [https://github.com/smitabahalkar/changelens](https://github.com/smitabahalkar/changelens)

---

## Why ChangeLens?

Code reviews usually start with a raw diff. While diffs show *which lines changed*, they rarely make it obvious:

- Which components or modules depend on the changed files—directly or several hops away.
- Whether a change introduces subtle behavioral risks (such as stale async state updates or broken consumer expectations).
- What specific manual or regression checks matter most before merging.

ChangeLens separates **verified static dependency facts** from **AI-inferred behavioral risks**, presenting a structured **Change Impact Report** that is easy to scan at a glance while keeping full technical evidence one click away.

---

## Key Features

- **GitHub Pull Request Workflow:** Browse accessible repositories, open Pull Requests, and expandable per-file diffs backed by a secure GitHub App integration.
- **Multi-Level Static Dependency Analysis:** Traces direct (1-hop) and indirect (multi-hop) reverse dependencies across TypeScript and TSX files using the TypeScript Compiler API.
- **Evidence-Grounded AI Risk Analysis:** Uses OpenAI `gpt-4o-mini` (with optional Google Gemini support) to surface plausible behavioral risks and concrete regression test recommendations, backed by strict post-validation.
- **Hybrid Change Impact Report:** Organizes findings into an always-visible **Quick Overview**, **Before You Merge** checks, **AI Risk Analysis**, and a collapsed-by-default **Technical Evidence** drawer.
- **Analysis History & Dashboard:** Automatically saves completed reports in browser `localStorage`, populates the Dashboard's **Recent Analyses** table, and lets developers reopen or delete saved reports.
- **Live Settings & API Safeguards:** Displays live GitHub App status and safe backend AI provider metadata without exposing credentials, alongside IP-based API rate limiting.

---

## How ChangeLens Works

1. **Select a Repository & Pull Request:** ChangeLens fetches accessible repositories, open PRs, and file diffs through the Express backend.
2. **Fetch Source at PR Head Commit:** When you click **Analyze Pull Request**, the backend retrieves the repository's `.ts` and `.tsx` source files at the PR's exact head commit SHA.
3. **Trace Static Dependencies:** The TypeScript Compiler API parses imports, re-exports, dynamic imports, and exports to build a reverse-dependency graph of directly and indirectly affected files.
4. **Analyze Behavioral Risks with AI:** A focused, token-budgeted context is sent to OpenAI `gpt-4o-mini`, and every candidate finding is validated against actual source lines, snippets, and existing code safeguards before being shown.
5. **Review & Revisit Reports:** Results are presented in the **Change Impact Report** (clearly distinguishing full AI+static runs from static-only runs) and saved locally for quick access from the Dashboard and Analysis History.

---

## Technology Stack

| Layer | Technologies |
| --- | --- |
| **Frontend** | React 19, TypeScript, Vite 8, Lucide React, CSS Design Tokens |
| **Backend** | Node.js, Express, TypeScript (`NodeNext` ESM), `express-rate-limit`, `cors`, `dotenv` |
| **Static Analysis** | TypeScript Compiler API (`typescript`) |
| **GitHub Integration** | `@octokit/auth-app`, `@octokit/rest` |
| **AI / LLM** | OpenAI Chat Completions API (`gpt-4o-mini` default), optional Google Gemini (`gemini-2.5-flash`) |
| **Testing** | Node.js built-in test runner (`node:test`) + `tsx` (47 backend tests, 8 frontend unit tests) |
| **Hosting** | Vercel (Frontend) + Render (Backend API) |

---

## Architecture Overview

```mermaid
flowchart TD
    U[Developer] --> UI[React 19 Frontend]
    UI --> API[Express Backend API]
    UI --> LS[(Browser localStorage)]
    API --> GH[GitHub App / Octokit]
    GH --> PR[PR Diff and Source at Head SHA]
    PR --> AST[TypeScript AST Dependency Analyzer]
    AST --> CTX[Focused AI Context Builder]
    CTX --> AI[OpenAI or Google Gemini]
    AI --> VAL[Evidence and Risk Validator]
    AST --> REPORT[Change Impact Report Data]
    VAL --> REPORT
    REPORT --> UI
```

### Repository Structure

```text
.
├── src/
│   ├── app/App.tsx                        # Navigation shell, lazy-mounted NewAnalysis, history state
│   ├── components/layout/                 # Sidebar and MainLayout
│   ├── features/
│   │   ├── dashboard/                     # Dashboard, QuickStart, RecentAnalyses
│   │   ├── analysis/                      # NewAnalysis, GitHubConnection, PR diff viewer, Impact Report, history service
│   │   ├── history/                       # AnalysisHistory list and saved-report detail view
│   │   └── settings/                      # Live GitHub App status, AI metadata, and app info
│   ├── services/githubApi.ts              # Typed frontend API client
│   └── styles/index.css                   # Dark developer-SaaS styling and tokens
├── tests/                                 # Frontend unit tests (asyncRequest, analysisHistory)
└── server/
    ├── src/
    │   ├── app.ts / server.ts             # Express app, CORS, trust proxy, port binding
    │   ├── middleware/rateLimit.middleware.ts
    │   ├── routes/                        # /api/health, /api/settings, /api/github/*
    │   └── services/
    │       ├── github.service.ts          # GitHub App JWT/installation auth & PR retrieval
    │       ├── impactAnalysis.service.ts  # Multi-level TypeScript AST static analyzer
    │       └── aiAnalysis.service.ts      # Focused context builder, LLM client & validator
    └── tests/                             # Backend tests (static analysis, AI validation, deployment readiness)
```

---

## Screenshots

### Dashboard

*Quick-start entry point and recent saved pull request analyses.*

![ChangeLens Dashboard](docs/screenshots/Dashboard.png)

### New Analysis

*Live GitHub App connection status, repository picker, and open pull request selection.*

![New Analysis — Repository and Pull Request Selection](docs/screenshots/New_Analysis_01.png)

*Pull request preview with expandable changed files and syntax-highlighted diffs.*

![New Analysis — Changed Files and Diff Viewer](docs/screenshots/New_Analysis_02.png)

*Change Impact Report quick overview, Before You Merge checks, and AI behavioral risk findings.*

![New Analysis — Change Impact Report and AI Risk Analysis](docs/screenshots/New_Analysis_03.png)

*Expandable Technical Evidence drawer with multi-level dependency tree, changed-file AST details, and coverage warnings.*

![New Analysis — Technical Evidence and Dependency Tree](docs/screenshots/New_Analysis_04.png)

### Analysis History

*Locally persisted pull request impact reports with quick reopen and delete actions.*

![ChangeLens Analysis History](docs/screenshots/Analysis_History.png)

### Settings

*Live GitHub App installation status, safe backend AI provider metadata, and application details.*

![ChangeLens Settings](docs/screenshots/Settings.png)

---

## Technical Deep Dive

### Static Dependency Analysis

Implemented in `server/src/services/impactAnalysis.service.ts` using the TypeScript Compiler API (`ts.createSourceFile`):

- Parses `.ts` and `.tsx` source files retrieved at the PR's head commit SHA.
- Extracts static imports (default, named, namespace, type-only), `export ... from` re-exports, dynamic `import()` calls, and exported symbols.
- Resolves relative module paths across `.ts`, `.tsx`, `.js`, `.jsx`, and `index.*` files.
- Traces reverse dependencies across multiple levels (default max depth `5`), handling circular imports and duplicate edges safely.
- Keeps **changed files** separate from **unique additional impacted files**, preserves per-changed-file hop counts across overlapping chains, and reports unresolved imports separately as coverage warnings rather than assuming broken application imports.

### AI / LLM Integration (OpenAI `gpt-4o-mini`)

Implemented in `server/src/services/aiAnalysis.service.ts`, treating LLM output as untrusted inference that must be grounded in code evidence:

- **Focused Context Budget:** Builds a 38,000-character context containing verified static facts, PR diffs, line-numbered changed-file excerpts (distributed across imports, handlers, cleanup/error paths, and JSX), dependent files, and relevant helper modules—avoiding sending entire repositories to the model.
- **Evidence Grounding:** Validates that every candidate risk cites known repository paths, positive integer line numbers, and verbatim code snippets present in the retrieved source or diff.
- **Regression Test Matching:** Rejects generic suggestions (e.g., *"test the application"*) and requires each accepted risk to map to a concrete regression test.
- **Outdated React Warning Filter:** Filters out speculative React <=17 post-unmount `setState` console-warning/memory-leak claims while preserving genuine external resource leaks (such as unremoved event listeners or intervals).
- **AST-Backed Safeguard Verification:** Uses `ts.createSourceFile` (`hasPrecedingBlockAbortGuard`) to reject hallucinated missing-signal-check claims when the cited statement is directly preceded in the same block by an unconditional early-return abort guard (`if (signal.aborted) return` or `if (isAbortedRequest(...)) return`) with no intervening `await`.
- **Provider Flexibility & Graceful Fallback:** Defaults to OpenAI (`gpt-4o-mini`) and also supports Google Gemini (`gemini-2.5-flash`) via `AI_PROVIDER=gemini`, with optional `OPENAI_BASE_URL` / `GEMINI_BASE_URL` overrides. If AI credentials are missing, rate-limited, or validation rejects unsupported output, ChangeLens still returns the complete static dependency analysis and labels the result as static-only.

### GitHub App Integration

Implemented in `server/src/services/github.service.ts`:

- Uses `@octokit/auth-app` and `@octokit/rest` strictly on the backend to sign a GitHub App JWT and mint short-lived installation access tokens per request.
- Never exposes private keys, JWTs, or installation tokens to the browser or server logs.
- Supports loading the private key either from `GITHUB_PRIVATE_KEY` (normalizing escaped `\n` sequences for platforms like Render) or from a local file via `GITHUB_PRIVATE_KEY_PATH`.
- Protected by `express-rate-limit` (default `60` GitHub reads / 15 min and `10` impact analyses / 15 min per IP) with explicit `TRUST_PROXY` configuration.

---

## Local Installation & Setup

### Prerequisites

- Node.js 20+ and npm
- A [GitHub App](https://docs.github.com/en/apps/creating-github-apps) installed on at least one repository with Read permissions for **Contents**, **Metadata**, and **Pull requests**
- An OpenAI API key *(optional—static dependency analysis works without AI credentials)*

### 1. Clone & Install

```bash
git clone https://github.com/smitabahalkar/changelens.git
cd changelens

# Install frontend dependencies
npm install

# Install backend dependencies
npm --prefix server install
```

### 2. Configure Environment Files

```bash
cp .env.example .env
cp server/.env.example server/.env
```

Update `server/.env` with your local credentials (see [Environment Variables](#environment-variables)). Never commit `.env` files or `.pem` private keys.

### 3. Run Locally

Start the backend and frontend in separate terminals:

```bash
# Terminal 1 — Backend API (http://localhost:5001)
npm --prefix server run dev

# Terminal 2 — Frontend Client (http://localhost:5173)
npm run dev
```

Verify the API is running at `http://localhost:5001/api/health`.

### 4. Run Checks & Tests

```bash
# Frontend lint & production build
npm run lint
npm run build

# Frontend unit tests (8 tests)
./server/node_modules/.bin/tsx --test tests/analysisHistory.test.ts tests/asyncRequest.test.ts

# Backend typecheck, tests (47 tests) & production build
npm --prefix server run typecheck
npm --prefix server test
npm --prefix server run build
```

---

## Environment Variables

### Frontend (`.env`)

| Variable | Example | Description |
| --- | --- | --- |
| `VITE_API_BASE_URL` | `http://localhost:5001` | Base URL of the ChangeLens backend API (set to your deployed Render URL in production). |

### Backend (`server/.env`)

| Variable | Example | Required | Description |
| --- | --- | --- | --- |
| `PORT` | `5001` | No | Server port (defaults to `5001`; injected automatically on Render). |
| `CLIENT_ORIGIN` | `http://localhost:5173` | Yes (prod) | Allowed CORS frontend origin(s), comma-separated, without trailing slashes. |
| `TRUST_PROXY` | `false` (`1` on Render) | No | Express proxy hop setting for rate-limit client IPs (`false` locally, `1` behind Render). |
| `GITHUB_APP_ID` | `123456` | Yes | Numeric GitHub App ID. |
| `GITHUB_PRIVATE_KEY` | `-----BEGIN RSA PRIVATE KEY-----\n...` | One of key vars | GitHub App private key directly in env (preferred on Render; `\n` escapes are normalized). |
| `GITHUB_PRIVATE_KEY_PATH` | `./keys/private-key.pem` | One of key vars | Local path to the GitHub App `.pem` key file (used when `GITHUB_PRIVATE_KEY` is unset). |
| `AI_PROVIDER` | `openai` | No | Active AI provider: `openai` (default) or `gemini`. |
| `OPENAI_API_KEY` | `sk-...` | Optional | OpenAI API key for AI behavioral risk analysis. |
| `OPENAI_MODEL` | `gpt-4o-mini` | No | OpenAI model name (defaults to `gpt-4o-mini`). |
| `OPENAI_BASE_URL` | `https://api.openai.com/v1` | No | Optional override for OpenAI-compatible API endpoints (not required in `.env.example`). |
| `GEMINI_API_KEY` | `AIza...` | Optional | Google Gemini API key when using `AI_PROVIDER=gemini`. |
| `GEMINI_MODEL` | `gemini-2.5-flash` | No | Gemini model name (defaults to `gemini-2.5-flash`). |
| `GEMINI_BASE_URL` | `https://generativelanguage.googleapis.com/v1beta` | No | Optional override for Gemini API endpoints (not required in `.env.example`). |
| `RATE_LIMIT_WINDOW_MS` | `900000` | No | Rate-limit window in ms for GitHub read routes (default: 15 minutes). |
| `RATE_LIMIT_GITHUB_MAX` | `60` | No | Max GitHub read requests per IP per window. |
| `RATE_LIMIT_IMPACT_WINDOW_MS` | `900000` | No | Rate-limit window in ms for `POST .../impact` (default: 15 minutes). |
| `RATE_LIMIT_IMPACT_MAX` | `10` | No | Max impact analysis requests per IP per window. |

---

## Current MVP Limitations & Future Possibilities

### Current Limitations

- **Advisory Only (No Merge or Conflict Detection):** ChangeLens surfaces static dependency relationships, AI-inferred behavioral risks, and suggested regression tests. It **does not** execute test suites, detect Git merge conflicts, modify code, or merge Pull Requests.
- **Relative Imports Only:** The static analyzer resolves relative `.ts`, `.tsx`, `.js`, and `.jsx` imports; TypeScript `paths` aliases (such as `@/`), monorepo workspace packages, and non-TypeScript assets are reported as unresolved analyzer imports rather than traced.
- **Single GitHub App Installation:** Authentication uses one backend-configured GitHub App installation rather than per-user GitHub OAuth sign-in.
- **Browser-Local History:** Saved analyses are persisted in browser `localStorage` (up to 50 records per browser) rather than a shared database.
- **Lightweight Model Trade-offs:** `gpt-4o-mini` keeps cost and latency low, though complex multi-file control flow can benefit from larger models (configurable via `OPENAI_MODEL`).

### Future Possibilities

- `tsconfig.json` path alias and monorepo workspace resolution in the static analyzer.
- Database-backed analysis history and shareable report links.
- Per-user GitHub OAuth and organization-scoped workspaces.
- Automated GitHub PR review comments summarizing downstream impact.
- Short-lived caching of repository trees and file blobs keyed by `owner/repo@headSha`.
