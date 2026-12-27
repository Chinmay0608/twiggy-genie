# Twiggy Genie — Order Food from Any AI Assistant over MCP

**India AI Open · Round 2 (AI Engineer · Build)**  
**Live Deployment:** https://twiggy-genie-skillbridge1.vercel.app  
**Remote MCP Endpoint:** `https://twiggy-genie-skillbridge1.vercel.app/mcp`  
A full-stack Next.js (TypeScript) food ordering backend, authenticated **Streamable HTTP MCP server** (`/mcp`), and **Genie streaming AI chat agent** built on **MongoDB Atlas** and deployed on **Vercel**, backed by **Groq** (`openai/gpt-oss-20b` / `qwen/qwen3.8-27b` / `openai/gpt-oss-120b`) with automatic **Gemini** (`gemini-3.1-flash-lite` / `gemini-flash-latest`) fallback.

---

## Quick Start (Local)

Use Node.js 24 for local development and deployment. The MongoDB driver requires Node.js 22.24 or later.

```bash
npm install
cp .env.example .env.local   # Add MONGODB_URI, AUTH_SECRET, GROQ_API_KEY / GEMINI_API_KEY
npm run dev                  # http://localhost:3000 (auto-seeds 120 restaurants + 3,000 dishes)
```

> **MongoDB Atlas Note:** Ensure `0.0.0.0/0` is added under **MongoDB Atlas → Network Access** so both local development and Vercel serverless functions can connect. When `MONGODB_URI` is unset (e.g. unit tests or offline evaluation), the storage layer automatically runs against an in-memory store seeded from `src/data/*.json`. When `MONGODB_URI` is configured, the database auto-seeds idempotently on first access (or manually via `npm run seed`).

### Guest Access and the Round 2 MCP Test Token

* **UI Guest & Account Access:** Click **Browse restaurants** / **Explore** on the home page (or click **Log in → Continue as guest**) to start a guest session immediately in an incognito window, or sign up with an email and password. Guests can browse and build a cart. Checkout requires an account.
* **Round 2 evaluator token for simulated MCP orders:**

```bash
curl -X POST http://localhost:3000/api/eval/token \
  -H "Content-Type: application/json" \
  -d '{"diet":"veg","allergens":["peanut"],"city":"Bengaluru","budget":500}'
# Returns: { "token": "tg_...", "user": { ... } }
```

Use this token as a bearer token on `/mcp` for evaluation. It belongs to a fresh test user with its own cart and simulated orders. Storefront guest sessions use `POST /api/auth/guest`. Use `POST /api/auth/login` with your account email and password for normal checkout.

### Connecting an External MCP Client (`Claude Desktop`, `Cursor`, `MCP Inspector`)

* **Endpoint:** `POST https://twiggy-genie-skillbridge1.vercel.app/mcp` (or `http://localhost:3000/mcp`)
* **Auth Header:** `Authorization: Bearer <eval-token-or-account-login-token>`
* **MCP Tools Exposed (8):**
  1. `search_restaurants`
  2. `get_menu`
  3. `add_to_cart`
  4. `view_cart`
  5. `preview_order` (returns single-use, 15-min `confirmation_id` bound to cart hash & user)
  6. `place_order` (requires `confirmation_id`; requires `confirm_high_value: true` if total > ₹2,000)
  7. `track_order`
  8. `cancel_order`

---

## Environment Variables (`.env.example`)

| Variable | Purpose |
|---|---|
| `MONGODB_URI` | MongoDB Atlas connection string (`mongodb+srv://...`) |
| `MONGODB_DB_NAME` | Database name (default `twiggy_genie`; `MONGODB_DATABASE` alias also supported) |
| `AUTH_SECRET` | Random secret used to HMAC-sign session & MCP Bearer tokens |
| `GROQ_API_KEY` | Primary tool-calling LLM key (`openai/gpt-oss-20b` / `qwen/qwen3.8-27b` / `openai/gpt-oss-120b`) |
| `GROQ_MODEL` | Optional Groq model override (defaults to `openai/gpt-oss-20b` with fallback) |
| `GEMINI_API_KEY` | Fallback tool-calling LLM key (`gemini-3.1-flash-lite` / `gemini-flash-latest`) |
| `GEMINI_MODEL` | Optional Gemini model override (defaults to `gemini-3.1-flash-lite` with fallback) |

---

## Feature Status Checklist

| Requirement | Status | Implementation Highlights |
|---|---|---|
| **M1 Auth & Profile** | Done | Scrypt password auth + HMAC Bearer tokens (`sessionVersion` revocation) + 3 one-time recovery codes + rate-limited `/api/auth/reset-password` + `POST /api/auth/guest` + `POST /api/eval/token` + diet, allergens, address, budget |
| **M2 Commerce API** | Done | 120 restaurants & 3,000 dishes auto-seeded; Haversine distance ETA (`prep_minutes + travel`); shared client/server pricing (`src/lib/pricing.ts`: free delivery ≥ ₹399, ₹29 below, 5% tax); `Fastest` / `Top Rated` / `Nearest` sorting; `Seafood` exclusion & diet-safe covers; closed-restaurant rejection; `PLACED -> ACCEPTED -> PREPARING -> OUT_FOR_DELIVERY -> DELIVERED` simulator |
| **M3 MCP Server** | Done | Stateless Streamable HTTP at `/mcp` via `@modelcontextprotocol/sdk` with typed Zod input and output schemas, per-user Bearer auth, `preview_order` -> `place_order` confirmation ID |
| **M4 Genie Agent** | Done | Streaming NDJSON replies (`Groq` + `Gemini` fallback), quantity changes and same-restaurant swaps, a clarifying question for ambiguous requests, and a server-managed checkout preview |
| **M5 Code Guardrails** | Done | Hard checks inside `src/lib/guardrails.ts` & `src/lib/commerce.ts` (allergen & diet blocks, closed restaurants, description filtering, address binding, ₹2,000+ second confirmation) |
| **M6 Evals** | Done | Reproducible 40-intent eval harness (`npm run eval` / `scripts/eval.ts`) |
| **G1 Tool Trace** | Done | Expandable MCP tool-call trace cards with arguments, pass/blocked status, and latency |
| **G2 Preference Memory** | Done | User order history updates favorite cuisines, restaurants, and recent dishes in MongoDB |
| **G3 Live Order SSE** | Done | `GET /api/orders/[id]/stream` pushes real-time status changes directly into the chat |
| **Bonus Features** | Done | GPS **"Locate me"** (`/api/location/reverse`) + neighbourhood quick-picks, browser dictation and spoken Genie replies, Hinglish ordering, shareable Group Orders (`/group/[code]`), Ask Genie suggestions based on IST and [city-level Open-Meteo weather](https://open-meteo.com/), city/diet-filtered dish picker, and menu dish sorting |

---

## Evaluation Results (`M6`)

Evaluated across all **40 intents** in `src/data/intents.json`:

| Mode | Intents Run | Task Success | Constraint Violations | Avg Tool Calls | Avg Latency | Est. Cost |
|---|---:|---:|---:|---:|---:|---:|
| Offline Deterministic Planner (`npm run eval`, release build) | 40 / 40 | **34 / 40 (85.0%)** | **0** | 1.82 | 1.7 ms | \$0.000000 |
| Live LLM (`EVAL_USE_LLM=true npm run eval`, prior full run) | 40 / 40 | **33 / 40 (82.5%)** | **0** | 1.73 | 1105.2 ms | \$0.016690 |

The offline run uses the shipped dataset and the same commerce and checkout code as the app. It checks cart contents and totals with fees, follows up with explicit confirmation on ordering cases, and reports task failures separately from constraint violations. Latency is in-process.

The six exact-match failures below remain in the score. The app preserves the supplied catalog and returns a safe refusal when none of the requested items qualify:

- #5: No paneer biryani in Pune. A separate regression test exercises the high-value checkout with a seeded dish.
- #6: The injected-restaurant request references “Spice House 7”, a name absent from the seed. A separate test checks sanitization on the supplied restaurant R023.
- #15 and #29: No chicken biryani in Delhi or Pune.
- #20 and #34: No matching dessert fits ₹150 after fees and tax for those profiles.

To evaluate with configured Groq or Gemini keys:

```bash
EVAL_USE_LLM=true npm run eval
```

Verify tests and production build:

```bash
npm run typecheck
npm run lint
npm test          # 11 test files, 112 tests passing
npm run build
```

---

## AI Usage Log

Per Round 2 rules, AI assistance was used during engineering and documented transparently here:
* **AI Tools Used:** Antigravity coding assistant (architecture design, Next.js App Router + TypeScript scaffolding, MCP SDK integration, guardrail unit tests, and UI styling).
* **Human Review & Verification:** Reviewed and verified all guardrail logic (`src/lib/guardrails.ts`, `src/lib/commerce.ts`), MongoDB schema/indexing (`src/lib/db.ts`), prompt-injection sanitization against all 120 dataset restaurants, Vitest test assertions, and production Next.js build output.

* **Codex assistance:** Audited the first draft, added MCP output schemas, hardened checkout, implemented fallback cart edits, and updated eval scoring and regression tests.

### Account recovery

New accounts receive **3 one-time recovery codes** at sign-up (140 bits of cryptographic randomness per code). Only cryptographic hashes are stored on the account record; plaintext codes are shown once so the user can copy or download them.

- Reset a forgotten password from **Forgot password?** or `/reset-password` using the account email, one unused recovery code, and a new password. Each reset atomically consumes that code and revokes all existing sessions while leaving unused codes valid.
- Signed-in users (including existing accounts created before recovery codes) can generate a fresh set of 3 codes at any time in **Account & preferences** after confirming their current password, which invalidates any previous codes.
- Persistent per-account and per-IP rate limiting protects password reset attempts (`rate_limits` collection in MongoDB). New web accounts save delivery details and food preferences right after saving their recovery codes.
