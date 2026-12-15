# Closed-Loop Evals for a Multimodal Agent

An image agent for merchant food photos, plus the evaluation loop that scores it.

A merchant sends a photo. Agent 1 decides whether it is good enough to publish
and holds back the calls it is unsure about. The rest go to Agent 2 for an edit
plan and Agent 3 for a candidate image, which an LLM judge scores against the
original. A failed verdict feeds back into the plan until a candidate passes or
the attempts run out. Every hop is logged, so the loop is scored with pass@k and
a confusion matrix against human labels instead of being trusted.

- **Frontend:** https://evals-fe.vercel.app
- **API:** https://evals-server-production.up.railway.app (`GET /health`)

## Repository layout

This repo pins two submodules:

| Path | Repo | Stack |
|---|---|---|
| [`evals-server`](https://github.com/ozyirl/evals-server) | API and agent graph | NestJS 10, LangGraph, Gemini, Postgres (Drizzle), Uploadcare, sharp |
| [`evals-fe`](https://github.com/ozyirl/evals-fe) | Evaluation console | Next.js 16 (App Router), Clerk, Tailwind CSS 4 |

Clone with both:

```sh
git clone --recurse-submodules https://github.com/ozyirl/Closed-Loop-Evals-for-a-Multimodal-Agent.git
# or, in an existing clone
git submodule update --init --recursive
```

## The loop

```mermaid
flowchart LR
  input[Input: URL or upload] --> a1[Agent 1: quality understanding]
  a1 --> gate{Confidence >= 0.6?}
  gate -->|no| held[Held for human review]
  gate -->|yes| router{Router}
  router -->|KEEP| out[Output: publish original]
  router -->|ENHANCE| a2[Agent 2: prompting]
  a2 --> a3[Agent 3: generate image]
  a3 --> qa{LLM QA}
  qa -->|fail, attempts left| retry[Revise prompt]
  retry --> a2
  qa -->|pass| post[Post-process + last QA]
  post --> pub[Output: publish enhanced]
  qa -->|fail, no attempts left| rejected[Not published]
  held --> log[(Logger: pipeline_events)]
  out --> log
  pub --> log
  rejected --> log
  log --> evals[pass@k + confusion matrix]
```

**First pass: decide.**

1. **Input.** A merchant photo by URL or multipart upload. JPEG, PNG or WebP, 10 MB max.
2. **Agent 1, quality understanding.** Gemini scores lighting, sharpness, composition, background and colour, and decides `ENHANCE` or `KEEP`.
3. **Confidence gate.** Below 0.6 confidence the run is held for a person: nothing is edited or published automatically.
4. **Router.** `KEEP` publishes the original. `ENHANCE` enters the second pass.

**Second pass: generate, judge, publish.**

5. **Agent 2, prompting.** Turns the assessment into a structured edit plan: what to change (with priorities), what to preserve, and what never to add.
6. **Agent 3, generate image.** An image-edit model applies the plan to the original.
7. **LLM QA.** A Gemini judge compares the candidate with the original. Each QA goal has its own bar.
8. **Retry.** A failed verdict feeds back into prompting, up to `k` attempts (3 by default).
9. **Post-process and last QA.** Deterministic checks on the accepted candidate before it is allowed out.
10. **Output.** The approved image is stored on Uploadcare and its URL returned.

**Logger.** Every node writes a paired `started` and `completed`/`failed` event to
`pipeline_events` with latency, model, prompt version and structured output.
Image bytes are never stored in the log.

### QA policy (v1)

A candidate passes only when every goal clears its threshold and the judge is
confident enough. An unscored attempt never counts as a pass.

| Goal | Threshold |
|---|---|
| Improvement | ≥ 0.7 |
| Edit adherence | ≥ 0.8 |
| Preservation | ≥ 0.9 |
| Artifact-free | ≥ 0.9 |
| Judge confidence | ≥ 0.6 (below it, held for review) |

These are starting values and still need calibrating against human labels.

## Evaluation

The [150-photo benchmark](evaluation/benchmark/REPORT.md) compares six routing
approaches against human labels. A classifier combining Gemini quality scores
and Jev defect probabilities matched 51 of 60 held-out labels (85%), compared
with 49 for Gemini alone. The [protocol](evaluation/benchmark/README.md)
covers the split, paired retries and framing experiment. The combined model
can log predictions alongside Jev without changing live routing.

- **pass@k (pass-by-k).** The share of judged runs with an accepted candidate
  within the first `k` attempts, overall and per QA goal. A later failure does
  not erase an earlier pass. This is a cumulative observation of the retry loop,
  not the independent-sample pass@k estimator.
- **Confusion matrix.** Agent 1's `ENHANCE`/`KEEP` decision against a human label
  set in the console, with `ENHANCE` as the positive class. Reports accuracy,
  precision and recall over labelled runs only.
- **Outcomes.** Where each run ended: `published_enhanced`, `published_original`,
  `held_for_review`, `rejected` or `error`.

## API

All routes except `/` and `/health*` need a Clerk bearer token.

| Method | Path | Purpose |
|---|---|---|
| `GET` | `/health`, `/health/db` | Liveness, and database reachability |
| `POST` | `/agent/assess-image` | Run the loop on `{ "imageUrl": "..." }` |
| `POST` | `/agent/assess-image/file` | Run the loop on a multipart `file` |
| `POST` | `/upload/image` | Store on Uploadcare, then run the loop |
| `GET` | `/agent/assessments` | The caller's runs |
| `GET` | `/agent/assessments/:runId/events` | A run's hop log, in order |
| `PUT` | `/agent/assessments/:runId/label` | Set or clear the human label |
| `GET` | `/agent/evals/summary` | pass@k, confusion matrix and outcomes |

A client may send its own `runId`, which lets the console poll the hop log while
the run is still in flight.

## Running locally

### Server

```sh
cd evals-server
npm install
# create .env with the variables below
npm run db:migrate
npm run start:dev       # http://localhost:8080
```

| Variable | Required | Notes |
|---|---|---|
| `DATABASE_URL` | yes | Postgres connection string |
| `CLERK_ISSUER`, `CLERK_PEM_PUBLIC_KEY` | yes | Verifies Clerk JWTs |
| `GEMINI_API_KEY` | yes | Agent 1, prompting, QA, and the Gemini enhancer |
| `IMAGE_ENHANCER_PROVIDER` | yes | `gemini` or `fal` (default `fal`, which needs `FAL_KEY`) |
| `UPLOADCARE_PUBLIC_KEY`, `UPLOADCARE_SECRET_KEY` | yes | Image storage |
| `CORS_ORIGIN` | no | Comma-separated origins; defaults to `http://localhost:3000` |
| `IMAGE_MAX_ATTEMPTS` | no | Retry limit `k`, default 3 |
| `GEMINI_MODEL`, `IMAGE_PROMPTER_MODEL`, `IMAGE_QA_MODEL`, `IMAGE_ENHANCER_MODEL` | no | Model overrides |
| `LANGSMITH_TRACING`, `LANGSMITH_API_KEY`, `LANGSMITH_PROJECT` | no | Tracing |
| `KIMI_API_KEY` | no | Only for `POST /agent/ask` |

Tests: `npm test`.

### Frontend

```sh
cd evals-fe
npm install
npm run dev             # http://localhost:3000
```

| Variable | Notes |
|---|---|
| `NEXT_PUBLIC_API_URL` | Server URL, e.g. `http://localhost:8080` |
| `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY`, `CLERK_SECRET_KEY` | Clerk application keys |

## Deployment

- **API on Railway.** `evals-server` and Postgres share a project, so the server
  reaches the database over the private network (`postgres.railway.internal`).
  Build with `npm run build`, start with `npm run start:prod`, and run
  `npm run db:migrate` inside the service after adding a migration. The database
  has no public proxy, so a local server can't reach it; use a local Postgres for
  development.
- **Frontend on Vercel.** Set `NEXT_PUBLIC_API_URL` to the Railway URL, and add the
  Vercel URL to the server's `CORS_ORIGIN`.

## Known gaps

- Runs held for review stay held: nothing yet lets a reviewer approve one and
  continue to enhancement or publishing. Human labels only feed the eval metrics.
- QA thresholds and the 0.6 confidence gate are uncalibrated first guesses.
- Unit tests use fixture model responses; the e2e suite only covers `GET /`.
