# ClearTrip (TripSplit) — Collaborative Multi-Stop Trip Planner & Smart Settlement

[![Live Demo](https://img.shields.io/badge/Live%20Demo-cleartrip--d58f1.web.app-E86C4A?style=flat-square&logo=firebase)](https://cleartrip-d58f1.web.app)
[![License: MIT](https://img.shields.io/badge/License-MIT-10B981?style=flat-square)](LICENSE)
[![Vitest](https://img.shields.io/badge/Unit%20Tests-25%20Passing-3B82F6?style=flat-square)](tests/)
[![Stack](https://img.shields.io/badge/Stack-React%20%7C%20TypeScript%20%7C%20Firebase-0F172A?style=flat-square)](#tech-stack--declared-open-source-libraries)

> **GDG IIT Patna × Hack2Skill · PromptWars 2026 · Built by Raj Aryan**  
> **Event Window:** `7th Dec 2026, 09:00 IST` → `8th Dec 2026, 18:00 IST`  
> **Live Hosting URL:** https://cleartrip-d58f1.web.app (also https://cleartrip-d58f1.firebaseapp.com)  
> **Demo Trip Access Code (1-Click Open):** `RAJ2026` *(No login required)*

**ClearTrip** *(built for the TripSplit Problem Statement)* is a responsive, mobile-first collaborative web application for planning multi-stop group trips, logging shared expenses with date-aware late-joiner/early-leaver rules, protecting return-trip funds, and computing provably minimal end-of-trip settlements.

> **Deterministic Money Guarantee:** All expense splitting, integer-paise rounding, date eligibility, return-reserve math, and debt settlement run **100% deterministically in pure TypeScript** (`src/engine/`). Core features work 100% without external APIs — optional AI helpers never compute or alter financial balances.

---

## Live Links & 60-Second Judge Walkthrough

- **Live Web App:** https://cleartrip-d58f1.web.app
- **GitHub Repository:** https://github.com/Raj-Aryan-07/ClearTrip

### 60-Second Judge Verification Path (`RAJ2026`)
1. Open https://cleartrip-d58f1.web.app and click **Try Rajasthan Demo (Aman)** *(instant `RAJ2026` sandbox, zero sign-up needed)*.
2. **Route & Pinboard Map:** Insert a mid-route stop (`+ Insert stop here`), switch travel modes, and watch the live taut-red-yarn SVG pinboard update.
3. **Spend & Late-Joiner Proof:** Click **Add Expense** for Day 2 — notice **Neha** (joined Day 4) is automatically excluded with reason `Joined on <Day 4 date>` while **Admin Override** / **Edit Expense** allows explicit adjustment.
4. **Settle & Zero-Leakage Summary:** Open **Balances & Settle** to see Exact Bitmask DP transfers + custom UPI QR / partial payment modal, then click **Summary & Audit** (`3/3 Invariants PASS`, `Share / Copy` WhatsApp digest, and `Print / PDF`).

---

## Architecture & Google/Firebase Flow

```mermaid
flowchart LR
    UI["React + Tailwind + Framer Motion UI (Mobile-First)"] --> Engine["Pure Deterministic TS Engine (src/engine/)\nInteger Paise · Date Periods · Exact Bitmask DP · Budget Guard"]
    Engine --> Repo["Atomic Sync Layer (tripRepo.ts)"]
    Repo --> FB["Google Firebase\nAuth · Firestore runTransaction & writeBatch · persistentLocalCache · firestore.rules · Hosting"]
    UI -. "Optional Read-Only Fallback" .-> AI["Optional FastAPI AI Proxy (backend/app/main.py)\nRate Limit · CSP · XSS Filter · OpenRouter/Gemini"]
```

---

## Core Features Implemented (PS Section 4)

### 1. Trip & Group Management (`src/context/TripContext.tsx`, `CrewTab`, `TripEntryModal`)
- **1-Click Open Rajasthan Demo (`RAJ2026`):** Instant sandboxed workspace mirroring the PS Section 9 scenario with a Demo Role Switcher (`Aman [Admin]`, `Riya`, `Karan`, `Neha [Day 4 Late Joiner]`).
- **Cloud Collaboration, Join Link & Spot Claiming:** Create trips or join via shareable `?join=CODE` link / cryptographically generated 6-character code using Firebase Anonymous Auth, Email/Password, or Google Sign-In. Pre-added placeholder members (`unclaimedPlaceholders`) can be claimed directly when joining so expenses & active dates carry over seamlessly without duplicates.
- **Cross-Device Trip Discovery:** Both Trip Admins (`adminIds`) and joined Members (`memberUids`) see their saved cloud trips across devices.
- **Role-Based Access Control (`firestore.rules` + UI):** Trip Admins vs. Members; Admin-only `Mark Left` / `Rejoin` (with custom date pickers and gap-period preservation), `Promote / Demote Admin`, `Remove Member` (blocked while owing money `netMinor < 0`, allowed once settled, or auto-merging duplicate accounts), `Trip Settings`, `Admin Override`, and `Close / Reopen Trip`.
- **Realtime Atomic Sync:** Cloud Firestore `onSnapshot` listeners with multi-tab `persistentLocalCache`, atomic `writeBatch` / `runTransaction` commits, live sync indicator (`Synced`, `Syncing`, `Offline`, `Error`), plus `BroadcastChannel` local sandbox sync.

### 2. Multi-Stop Route Planner (`RouteTab`, `RoutePinMap`, `src/engine/route.ts`)
- Ordered route timeline (`Origin` → intermediate stops → `Destination`) using lexicographic fractional `orderKey` midpoints (`generateOrderKeyBetween`).
- Insert stops at any point (`+ Insert stop here`), drag-and-drop or Up/Down button reordering (`@dnd-kit/core`), edit arrival/departure timestamps, auto-computed `stayMinutes`, and route notes with timeline conflict warnings (`validateRouteTimes`).
- Deleting the Origin automatically promotes the next stop cleanly (`modeFromPrevious = null`).
- Independent travel modes per leg (`Car / Cab`, `Bus`, `Train`, `Flight`, `Bike / Two-wheeler`, `Walking`).
- Optimistic versioned stop updates & reorders (`applyStopUpdateWithVersion` + Firestore `runTransaction`) to prevent silent overwrites on concurrent edits.

### 3. Expense Tracking & Date-Aware Splitting (`SpendTab`, `src/engine/money.ts`, `src/engine/eligibility.ts`)
- **3-Tap Add & Edit Expense:** Log or update title, amount, category (`stay`, `food`, `transport`, `activities`, `shopping`, `other`), date, payer, and participants (`updateExpense` enforces optimistic `expectedVersion` checks).
- **Equal & Exact Splits in Integer Minor Units (Paise):** Zero floating-point drift; rotated `+1 paisa` fairness remainder (`computeEqualSplit`); live *"Remaining to allocate"* validation (`validateExactSplit`).
- **Late-Joiner & Early-Leaver Eligibility (`periods[]`):** Date-inclusive calendar comparison in trip timezone; explicit exclusion reasons; fixed up-front costs (`isFixed`) and Admin-only overrides (`overrideIncluded`) logged in the audit trail.
- **Safety & Reliability:** Double-submit `idempotencyKey` deduplication (`applyExpenseWithIdempotency`), soft-delete with Undo toast, and closed-trip write locks.

### 4. Live Balances, Charts & Minimal Settlement (`CrewTab`, `SettleTab`, `SummaryTab`)
- **Live Net Balances:** Reactive `paid - consumed + settledPaid - settledReceived` totals across any currency (`INR`, `USD`, `EUR`, `GBP`).
- **Minimal Settlement Solver (`simplifyDebtsExact`):** Uses **Exact Bitmask DP** (`n <= 14` non-zero balances) to partition disjoint zero-sum sub-groups for fewer transfers than greedy matching, with greedy fallback for larger groups.
- **End-of-Trip Analytics (`Close Trip` → `SummaryTab`):** Total trip spend, per-person average, Category Breakdown Donut, Day-wise Spending Trend, Day-by-Day Spend Rail filter, Paid vs. Consumed comparison, **Final Member Balances & Minimised Settlement Plan** card, filterable CSV-safe export, **Share / Copy** WhatsApp digest, and clean white-paper A4 **Print / PDF** output (`@media print`).

---

## PS Section 5 Edge Cases Covered

| Edge Case | How ClearTrip Handles It |
|---|---|
| **Person joins mid-trip** | Excluded from expenses dated before their `periods[0].from`; Admin may explicitly include via `overrideIncluded` |
| **Person leaves early / rejoins** | Excluded strictly after `period.to`; rejoining adds a new `{ from }` period while gap days stay uncharged |
| **Expense split among subset** | Shares map only debits selected participants; everyone else has `0` impact |
| **Payer included in split** | `netMinor = paid - consumed`, cancelling self-share automatically (zero self-debt) |
| **Uneven amounts (rounding)** | Integer minor units (`paise`) + rotated `+1` paisa remainder guarantees `sum(shares) === amountMinor` |
| **Circular debts (`A→B→C→A`)** | Exact Bitmask DP partitions disjoint zero-sum cycles and eliminates redundant transfers |
| **Concurrent edits** | Firestore `runTransaction` + version checks on stops, reorders, and expenses + `idempotencyKey` deduplication |
| **Mid-route stop insertion** | Lexicographic `orderKey` midpoint inserts between any two adjacent stops cleanly |
| **Travel mode change per leg** | Updated atomically on destination stop's `modeFromPrevious` and reflected immediately on map & route |

---

## Verified Extra Features (PS Section 6)

1. **Interactive Pure-SVG Pinboard Route Map (`RoutePinMap.tsx`):** Taut red-yarn routes, 3D pushpins, travel-mode badges, click-to-inspect details, full-screen board view, and smooth horizontal pan on mobile.
2. **Return-Safe Budget Guard (`src/engine/budget.ts`):** Tracks total budget, deducts logged spend, locks a protected Return Travel Reserve (20% floor + outbound surge buffer or custom reserve), and displays `Safe to Spend Now` + daily spend cap.
3. **SplitBot Interactive Graph & Ledger Explainer (`SplitBotPage.tsx`, `src/engine/explainer.ts`):** Animated SVG guide with voice/text explanations, deterministic `buildMemberExplainPacket()` breakdowns, multi-period eligibility timeline, settlement morph graph, and optional AI phrasing over verified read-only JSON.
4. **UPI Deep-Link, Custom QR Upload, Partial Settlements & WhatsApp Plan (`SettleTab` & `CrewTab`):** Generates verified `upi://pay?pa=...` deep links (preserving literal `@` for PSP compatibility, an amountless P2P fallback to avoid bank-limit rejections, `Copy Amt` / `Copy UPI`, and an NPCI ₹2,000 gallery-scan notice), supports crisp client-compressed PNG/JPEG/WebP UPI QR uploads (≤ 5 MB input, auto-scaled under 135 KB), **Custom / Partial** payment recording (`UPI`, `Cash`, `Bank Transfer`), double-click lock, Admin **Remove payment**, and 1-tap WhatsApp **Copy Plan**.
5. **Zero-Leakage Verification, Print/PDF & WhatsApp Wrap (`SummaryTab`):** Continuously proves `Shares = Totals`, `Sum(Nets) = 0`, and `Settlement Clears All Debts` with live `Ledger Integrity %` gauge, **Share / Copy** mobile/WhatsApp wrap, **Print / PDF** report, and formula-safe CSV export.
6. **Optional FastAPI AI & Safety Proxy (`backend/app/main.py`):** IP rate-limited, CORS-restricted, prompt-injection-filtered, security-header-hardened proxy for route suggestions, NL expense pre-fill, stop tips, and SplitBot narration (silently falls back to deterministic local logic when offline).

---

## Security Controls Implemented

- **No Secrets in Client or Git:** `OPENROUTER_API_KEY` / `GEMINI_API_KEY` live strictly in gitignored `backend/.env`; `vite.config.ts` disables production source maps (`sourcemap: false`).
- **Firebase Authentication & RBAC (`firestore.rules`):** Server-enforced Admin/Member permissions, one-time `claimingPlaceholderId` claim transitions, locked `role`/`periods`/`isActive`/`id`/`uid` on member self-updates, Admin-only settlement edits/deletes, and immutable append-only `/audit` logs.
- **XSS, Homoglyph, Upload, CSP & Prototype Hardening:** `dangerouslySetInnerHTML`-free React rendering, `NFKC` + zero-width/HTML sanitization (`src/utils/sanitize.ts`), CSV formula neutralization, PNG/JPEG/WebP + 5 MB QR upload restrictions, `crypto.getRandomValues` join codes/IDs, prototype-pollution key checks, strict CSP/HSTS headers with `/__/**` Firebase Auth iframe scoping & `no-cache` root HTML (`firebase.json` & `backend/app/main.py`), and `APP_DEBUG=false` in production.

---

## Tech Stack & Declared Open-Source Libraries

- **Frontend:** `react` (`^18.3.1`), `react-dom` (`^18.3.1`), `typescript` (`^5.7.3`), `vite` (`^6.1.1`), `tailwindcss` (`^3.4.17`)
- **UI, Motion, Charts & DnD:** `lucide-react` (`^0.475.0`), `framer-motion` (`^12.4.10`), `recharts` (`^2.15.1`), `@dnd-kit/core` (`^6.3.1`), `@dnd-kit/sortable` (`^10.0.0`), `@dnd-kit/utilities` (`^3.2.2`), `clsx` (`^2.1.1`), `tailwind-merge` (`^3.0.2`)
- **Cloud Sync & Auth:** `firebase` (`^11.4.0` — Auth, Firestore, Hosting)
- **Testing & Optional AI Backend:** `vitest` (`^3.0.7`), FastAPI, Pydantic, HTTPX, Pytest
- **Typography:** Google Fonts (`Space Grotesk`, `DM Sans`, `JetBrains Mono`)

---

## Environment Variables

### Frontend (`.env` — copied from `.env.example`, leave Firebase blank for offline/local demo)
| Variable | Purpose |
|---|---|
| `VITE_FIREBASE_API_KEY` | Firebase Web App public API key |
| `VITE_FIREBASE_AUTH_DOMAIN` | Firebase Auth domain (`cleartrip-d58f1.firebaseapp.com`) |
| `VITE_FIREBASE_PROJECT_ID` | Firebase project ID (`cleartrip-d58f1`) |
| `VITE_FIREBASE_APP_ID` | Firebase Web App ID |
| `VITE_ENABLE_AI_SUGGESTIONS` | Enable optional AI route/tips/narration UI (`true`/`false`) |
| `VITE_API_BASE_URL` | Optional external backend URL (if not using `/api` proxy, add its origin to `firebase.json` `connect-src`) |

### Optional Backend (`backend/.env` — copied from `backend/.env.example`, never committed)
| Variable | Purpose |
|---|---|
| `OPENROUTER_API_KEY` | Optional OpenRouter API key for AI route/expense/narration helpers |
| `OPENROUTER_MODEL` | Model identifier (e.g., `nvidia/nemotron-3.5-super-vl:free`) |
| `OPENROUTER_BASE_URL` | OpenRouter chat completions endpoint |
| `GEMINI_API_KEY` / `GEMINI_MODEL` | Optional Gemini fallback key and model |
| `ALLOWED_ORIGINS` | Comma-separated CORS allowlist (`http://localhost:5173`, `https://cleartrip-d58f1.web.app`) |
| `APP_DEBUG` | Keep `false` in production (hides `/docs`, `/redoc`, and internal tracebacks) |

---

## Local Setup & Running Tests

### 1. Environment Configuration
```powershell
Copy-Item .env.example .env
# Optional backend:
Copy-Item backend\.env.example backend\.env
```

### 2. Frontend Setup, Tests & Build
```powershell
npm install
npm test        # Runs Vitest suite (tests/engine.test.ts + tests/section5.test.ts — 25 tests)
npm run build   # Runs TypeScript check (tsc -b) + Vite production bundle (dist/)
npm run dev     # Starts local dev server at http://localhost:5173
```

### 3. Optional Backend Setup & Tests
```powershell
cd backend
python -m venv venv
.\venv\Scripts\pip install -r requirements.txt
.\venv\Scripts\python.exe -m pytest tests\test_api.py
.\venv\Scripts\python.exe -m uvicorn app.main:app --app-dir . --host 127.0.0.1 --port 8000
```

### 4. Firebase Hosting & Security Rules Deployment
```powershell
firebase deploy --only firestore:rules
firebase deploy --only hosting
```

---

## How Late-Joiner Eligibility & Exact Settlement Work

### 1. Date-Aware Late-Joiner, Early-Leaver & Rejoiner Eligibility (`src/engine/eligibility.ts`)
- Every member carries a `periods: Array<{ from: string; to?: string }>` timeline at `YYYY-MM-DD` trip-timezone granularity.
- **Same-day joiners (`from <= expenseDate`)** and **leave-day participants (`expenseDate <= to`)** are eligible; gap days between `to` and a subsequent rejoin `from` remain uncharged.
- When logging or editing an expense, ineligible members are unchecked by default with an explicit reason (`Joined on ...`, `Left after ...`, or `Inactive between ...`).
- **Admin Override & Fixed Costs:** Trip Admins can explicitly override eligibility (`overrideIncluded`) or mark up-front fixed costs (`isFixed`, e.g., hotel/cab/tickets) so all members share them.

### 2. Integer-Paise Splitting & Exact Bitmask DP Settlement (`src/engine/money.ts`, `src/engine/settlement.ts`)
- All amounts are stored and computed in integer minor units (**paise**, `1 INR = 100 paise`) — never floating-point rupees.
- **Rotated Remainder Split (`computeEqualSplit`):** Any `amountMinor % n` remainder paise is distributed `+1` paisa at a time starting from `rotationIndex % n`, guaranteeing `sum(shares) === amountMinor` with zero rounding drift.
- **Exact Bitmask DP Debt Simplification (`simplifyDebtsExact`):** For up to 14 non-zero balances, bitmask dynamic programming partitions members into the **maximum number of disjoint zero-sum subsets** (`minTransfers = n - maxZeroSumSubsets`), beating greedy on circular and subset-sum cases (e.g. `[-7, +10, +12, -5, -10]` → 3 transfers instead of 4), with automatic greedy fallback for larger groups.
- **Zero-Leakage Verification (`verifyLedgerInvariants`):** Continuously verifies `Shares = Totals`, `Sum(Nets) = 0 paise`, and `Settlement Clears All Debts`.

---

## Project Structure

```text
├── docs/screenshots/    # App screenshots for README documentation
├── src/
│   ├── engine/          # Pure deterministic TypeScript domain math, eligibility, route & DP solver
│   ├── data/            # Firebase initialization & Firestore/local trip repositories
│   ├── context/         # TripContext state, auth sync & audit actions
│   ├── components/      # Route, Spend, Crew, Settle, Summary, SplitBot, Settings & Auth UI
│   └── utils/           # Input/XSS sanitizers, optional AI client with silent fallbacks & sound FX
├── tests/               # Vitest unit tests (engine.test.ts, section5.test.ts)
├── backend/             # Optional FastAPI AI suggestion helper + pytest suite (tests/test_api.py)
├── firestore.rules      # Database-enforced Admin/Member RBAC & closed-trip locks
├── firebase.json        # Firebase Hosting, security headers & Firestore rules config
├── LICENSE              # MIT open-source license
└── .env.example         # Placeholder environment variable template
```

---

## Screenshots

### 1. Landing & Live OpenRouter AI Route Planner
![Landing & AI Planner](docs/screenshots/01-landing.png)

### 2. Multi-Stop Route & Interactive Pinboard Map
![Multi-Stop Route & Pinboard Map](docs/screenshots/02-route-map.png)

### 3. AI Stop Suggestions (Travel Note, Sights & Local Food)
![AI Stop Suggestions](docs/screenshots/03-Special.jpg)

### 4. Return-Safe Budget Guard & 3-Tap Expense Ledger
![Budget Guard & Expense Ledger](docs/screenshots/04-spend-split.png)

### 5. Expense Editor & Late-Joiner Protection
![Expense Editor & Late-Joiner Rules](docs/screenshots/05-Special.jpg)

### 6. Crew Eligibility Windows & UPI QR Upload
![Crew & UPI QR](docs/screenshots/06-crew-qr.png)

### 7. Balances, Exact Bitmask DP Settlement & UPI Pay
![Settle & UPI Pay](docs/screenshots/07-settle-qr.png)

### 8. SplitBot Interactive Ledger & Settlement Explainer
![SplitBot Interactive Explainer](docs/screenshots/08-splitBot.png)

### 9. End-of-Trip Charts, Audit Log & Zero-Leakage Proof
![Summary & Audit](docs/screenshots/09-summary-audit.png)
