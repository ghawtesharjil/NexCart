# Semantic product search

Sarvify's separately feature-flagged catalog semantic search stores text
embeddings in `public.product_embeddings`; existing product records remain
the source of product names, descriptions, categories, prices, stock, and
visibility. The grounded chat mode uses the separate `product_knowledge`
index with `BAAI/bge-small-en-v1.5` FastEmbed vectors. The local assistant mode
can also retrieve public products through this semantic-search service. Neither
mode can issue arbitrary SQL or access private products or another customer's
data.

## Dependencies and model

Install backend dependencies from the repository root:

```powershell
Set-Location 'D:\Ecommerce-Webiste\backend'
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
```

FastEmbed runs the `sentence-transformers/all-MiniLM-L6-v2` ONNX model locally;
its published model configuration reports 384 dimensions. The service also
checks each generated vector against the 384-dimensional database column and
rejects a configured model with a different output size. The model is fetched
the first time indexing or semantic search initializes it. Provide outbound
access to the model source during preloading, then use a persistent cache path.

Configure these values in the backend process/deployment environment (do not
commit secrets):

```text
PRODUCT_SEMANTIC_SEARCH_ENABLED=false
PRODUCT_EMBEDDING_DATABASE_NAME=marketnest_reconciliation_test
PRODUCT_EMBEDDING_MODEL=sentence-transformers/all-MiniLM-L6-v2
PRODUCT_SEMANTIC_SEARCH_MIN_SIMILARITY=0.25
FASTEMBED_CACHE_PATH=D:\Ecommerce-Webiste\backend\.cache\fastembed
```

Keep the model identifier identical for indexing and API workers. Only models
that produce 384-dimensional vectors are compatible with this migration.
Similarity is cosine-based; tune the minimum similarity after reviewing
relevant and irrelevant catalog queries. Search is disabled by default until
the migration and initial indexing are complete.
Indexing and search compare PostgreSQL's `current_database()` with
`PRODUCT_EMBEDDING_DATABASE_NAME` (default
`marketnest_reconciliation_test`) before any embedding-table operation. Point
the process's protected `DATABASE_URL` at that same target; do not change the
actual backend `.env` for this procedure. The migration itself is hard-guarded
to the reconciliation database.

## Migration review and application

The proposed up migration is
`migrations/2026_12_11_add_product_embeddings.sql`; rollback is
`migrations/rollback_2026_12_11_add_product_embeddings.sql`. The up migration
refuses any database other than `marketnest_reconciliation_test`, requires the
`vector` extension in `public`, and creates only the embedding table. It does
not create/drop the extension or alter existing products. Do not apply it until
the SQL has been reviewed and explicitly approved.

After approval, connect to the target test database using your protected
PostgreSQL connection configuration and run:

```powershell
Set-Location 'D:\Ecommerce-Webiste\backend'
psql -v ON_ERROR_STOP=1 -d marketnest_reconciliation_test -f migrations\2026_12_11_add_product_embeddings.sql
```

Rollback removes only the generated embedding table and its generated vectors:

```powershell
Set-Location 'D:\Ecommerce-Webiste\backend'
psql -v ON_ERROR_STOP=1 -d marketnest_reconciliation_test -f migrations\rollback_2026_12_11_add_product_embeddings.sql
```

The rollback deliberately leaves the shared `vector` extension installed.
Application startup excludes this table from `metadata.create_all`; schema
changes are never applied automatically.

## Index, refresh, and verify

Run an idempotent initial or incremental index after applying the migration:

```powershell
Set-Location 'D:\Ecommerce-Webiste\backend'
.\.venv\Scripts\python.exe -m app.scripts.index_product_embeddings --batch-size 100
```

To regenerate all vectors for the configured model:

```powershell
.\.venv\Scripts\python.exe -m app.scripts.index_product_embeddings --batch-size 100 --force
```

Product creation and semantic-field updates enqueue an in-process background
sync while semantic search is enabled. Deleted product embeddings are removed
by the product foreign key. Periodically run the idempotent index command to
recover from interrupted background work or to reconcile stale fingerprints.

Verify retrieval using the same model and environment as the API:

```powershell
.\.venv\Scripts\python.exe -m app.scripts.search_product_embeddings --query 'lightweight laptop for travel' --page-size 5
```

The search uses exact cosine distance initially, applies active/approved vendor,
category, stock, price, relevance, and pagination filters, and returns live
product rows. No HNSW index is created for the initial catalog. Review query
plans and latency under representative load before adding an HNSW cosine index
in a separately reviewed migration.

## Production deployment

Apply the approved migration before enabling search. Preload and persist the
same model cache on each API worker, run the index command, then set
`PRODUCT_SEMANTIC_SEARCH_ENABLED=true` and restart the backend. Model download
and indexing should be part of a controlled deployment/job, not application
startup. The initial implementation uses in-process background tasks for
incremental updates; run the periodic indexing command to repair work lost on
process restarts. Search has a two-second PostgreSQL statement timeout and a
bounded result candidate scan.
