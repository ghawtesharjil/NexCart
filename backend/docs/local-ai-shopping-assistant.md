# Local AI Shopping Assistant

## Architecture

The authenticated `/api/chat` endpoint runs a unified **Hybrid RAG** pipeline
backed by `chat_sessions`, `chat_messages`, and `chat_rate_limits`:

- Product and policy retrieval uses `search_hybrid_knowledge` (`app/core/hybrid_rag.py`),
  combining **dense vector similarity** (`pgvector` cosine distance via
  FastEmbed `RAG_EMBEDDING_MODEL`) and **keyword/lexical search** (PostgreSQL
  `websearch_to_tsquery` + Okapi BM25 with 2x title weighting) over
  `product_knowledge`.
- Vector and lexical rankings are combined via weighted **Reciprocal Rank
  Fusion (RRF)** and normalized score fusion (`RAG_VECTOR_WEIGHT`,
  `RAG_KEYWORD_WEIGHT`, `RAG_RRF_K`), then reranked for exact title/phrase hits
  and cross-checked against `public_products_query` so deleted or unapproved
  vendor listings are never exposed.
- Order lookups filter by the authenticated user's ID and expose only order
  status, timestamps, totals, and item summaries. Shipping addresses and
  payment identifiers are not sent to the model.
- Cart and default-wishlist context is read-only. Chat does not call the
  existing list endpoints that create missing records.
- Exact product ID lookups use the public product query for details and
  availability.
- Return answers use the existing return service's seven-day, paid-and-delivered
  eligibility rules and can show only the authenticated customer's own recent
  return-request statuses.
- Non-small-talk queries with zero qualifying retrieved sources return a clear
  insufficient-evidence fallback instead of calling the LLM to guess. When
  evidence exists, the LLM cites sources inline (`[S1]`, `[S2]`, ...) and
  structured `citations` are returned alongside `products`.

The model receives retrieved context as data; it does not select arbitrary
tools, run SQL, or invoke state-changing operations. Chat is local-only and
does not send conversation or customer data to a remote model provider. If the
local model is unavailable, the API returns a safe error instead of switching
providers.

The server-side read-only tools are `search_products`,
`get_product_details`, `check_product_availability`,
`get_authenticated_user_orders`, `get_order_status`,
`get_return_information`, and `get_cart_summary`. Tool selection and execution
stay in the backend; model output never supplies a customer ID or SQL query.

The local client accepts only an HTTP loopback URL ending in `/v1`, uses
asynchronous HTTP with separate connect/read timeouts, and ignores
`reasoning_content`. Empty or reasoning-only model responses are rejected.
`chat_template_kwargs: {"enable_thinking": false}` was verified against the
configured Qwen model and llama.cpp server.

## Configuration

`backend/.env.example` lists the local provider settings. Do not copy secrets
into source control. The application does not read or require machine-specific
model paths; the llama.cpp executable and model stay on D:.

The local provider uses the pinned `httpx` dependency in
`backend/requirements.txt`. To install or refresh backend dependencies into the
existing D:-drive virtual environment, run from `D:\Ecommerce-Webiste\backend`:

```powershell
New-Item -ItemType Directory -Force -Path 'D:\NexCartAI\pip-cache','D:\NexCartAI\tmp' | Out-Null
$env:PIP_CACHE_DIR = 'D:\NexCartAI\pip-cache'
$env:TEMP = 'D:\NexCartAI\tmp'
$env:TMP = 'D:\NexCartAI\tmp'
& '.\.venv\Scripts\python.exe' -m pip install -r requirements.txt
```

The existing FastEmbed cache is configured through `FASTEMBED_CACHE_PATH` and
should remain on D:. No Qwen download is needed when using the supplied GGUF.

| Variable | Purpose |
| --- | --- |
| `LOCAL_LLM_BASE_URL` | Loopback OpenAI-compatible API URL; defaults to `http://127.0.0.1:9931/v1`. |
| `LOCAL_LLM_MODEL` | Model alias reported by `/v1/models`. |
| `LOCAL_LLM_API_KEY` | Optional shared local API key; set it in both backend and server environments. |
| `LOCAL_LLM_TIMEOUT_SECONDS` | Connect/read timeout ceiling, 1–300 seconds. |
| `LOCAL_LLM_MAX_TOKENS` | Response cap, 1–4096 tokens. |
| `LOCAL_LLM_TEMPERATURE` | Sampling temperature (default `0.15`). |
| `RAG_EMBEDDING_MODEL` | FastEmbed model ID for `product_knowledge` (default `BAAI/bge-small-en-v1.5`). |
| `RAG_KNOWLEDGE_INDEX_NAME` | Target knowledge index/table (`product_knowledge`). |
| `RAG_VECTOR_WEIGHT` / `RAG_KEYWORD_WEIGHT` | Hybrid RRF + score fusion weights (defaults `0.55` / `0.45`). |
| `RAG_VECTOR_TOP_K` / `RAG_KEYWORD_TOP_K` / `RAG_FINAL_TOP_K` | Candidate pool and final chunk count (defaults `12`, `12`, `5`). |
| `RAG_RRF_K` / `RAG_BM25_K1` / `RAG_BM25_B` | Fusion constant and BM25 parameters (defaults `60`, `1.5`, `0.75`). |
| `RAG_MIN_VECTOR_SIMILARITY` / `RAG_MIN_KEYWORD_SCORE` / `RAG_MIN_HYBRID_SCORE` | Grounding relevance cutoffs (defaults `0.35`, `0.12`, `0.18`). |
| `RAG_LLM_FALLBACK_MODE` | Behavior when local LLM is offline (`error` or `extractive`, default `error`). |

The API server's existing `CORS_ALLOWED_ORIGINS` must contain exact frontend
origins. The browser communicates only with FastAPI; the llama.cpp server is
loopback-bound, has its UI disabled, and is configured for same-origin CORS.
Use a local API key as defense in depth.

## Start the local model

In a PowerShell terminal, configure the same private key that will be available
to the backend process. Leave it empty only if intentionally running the
loopback-only server without API-key authentication.

```powershell
New-Item -ItemType Directory -Force -Path 'D:\NexCartAI\logs','D:\NexCartAI\tmp' | Out-Null
$env:TEMP = 'D:\NexCartAI\tmp'
$env:TMP = 'D:\NexCartAI\tmp'
$env:LLAMA_API_KEY = $env:LOCAL_LLM_API_KEY
& 'D:\NexCartAI\llama-server.exe' `
  --model 'D:\NexCartAI\models\Qwen3.5-4B-Q4_K_M.gguf' `
  --alias 'Qwen3.5-4B-Q4_K_M' `
  --host '127.0.0.1' `
  --port 9931 `
  --ctx-size 8192 `
  --gpu-layers 0 `
  --threads 4 `
  --no-webui `
  --cors-origins localhost `
  --log-file 'D:\NexCartAI\logs\qwen-server.log'
```

In the backend process environment, set `LOCAL_LLM_API_KEY` to the same value
as `LLAMA_API_KEY`. Keep the key in a private environment manager or process
environment; do not put it in a committed file. If no key is configured, leave
both settings empty.

Verify the server model list without printing credentials:

```powershell
Invoke-RestMethod -Uri 'http://127.0.0.1:9931/v1/models' |
  Select-Object -ExpandProperty data |
  Select-Object -ExpandProperty id
```

The verified alias is `Qwen3.5-4B-Q4_K_M`. The server must remain bound to
`127.0.0.1`; do not bind it to `0.0.0.0` or a LAN address. The model and log
paths above are runtime configuration, not application-code defaults.

## Start the Sarvify backend

Start the backend from `D:\Ecommerce-Webiste\backend` with the application's
approved database configuration:

```powershell
& '.\.venv\Scripts\python.exe' -m uvicorn app.main:app --host 127.0.0.1 --port 8000
```

Start the frontend from `D:\Ecommerce-Webiste\frontend`:

```powershell
npm run dev -- --hostname 127.0.0.1
```

For product search, enable `PRODUCT_SEMANTIC_SEARCH_ENABLED` only when the
existing pgvector migration and product embeddings are present in the
configured database. The embedding safety guard must continue to target
`marketnest_reconciliation_test`; do not point indexing or migration commands
at `marketnest_db`. See [semantic product search](./semantic-product-search.md)
for the already-approved schema, indexing, and rollback instructions. The
local-agent work adds no database migration.

## Tests and verification

Run backend tests without loading `backend/.env` and against isolated SQLite:

```powershell
$env:PYTHON_DOTENV_DISABLED = '1'
$env:DATABASE_URL = 'sqlite+pysqlite:///:memory:'
$env:JWT_SECRET_KEY = 'unit-test-only-secret-not-for-deployment-0123456789'
& '.\.venv\Scripts\python.exe' -m unittest discover -s tests -p 'test_*.py'
```

Run frontend checks from `D:\Ecommerce-Webiste\frontend`:

```powershell
npm test
npm run lint
.\node_modules\.bin\tsc.cmd --noEmit
npm run build
```

Manual checks:

1. Confirm `/v1/models` reports the configured alias.
2. Send a synthetic `/v1/chat/completions` request with
   `chat_template_kwargs: {"enable_thinking": false}`. Verify non-empty
   `choices[0].message.content`; never display `reasoning_content`.
3. Sign in and ask for an in-stock product under a stated budget. Confirm the
   response cards, prices, and stock match the returned database products.
4. Ask for the status of one of the signed-in customer's orders, then try
   another customer's order ID. The second lookup must not return that order.
5. Ask about an empty cart and wishlist and verify chat did not create either
   record.
6. Ask for a product's details and availability by ID; verify the response
   comes from a public product record. Ask for return rules and verify they
   match the return service's eligibility window.
7. Stop the local server and verify `/api/chat` returns a safe unavailable
   response without contacting an external provider.
8. Test a reasoning-only or empty model response and confirm it becomes a safe
   error rather than displaying internal reasoning.

Product cards are attached to the live chat response; existing persisted chat
history continues to store message text only.
