# Sarvify release checklist

This repository currently provides verification CI only. It has no
provider-specific deployment workflow; do not infer a production target or
automate deployment/migrations from the GitHub Actions checks.

## Required CI checks

`.github/workflows/ci.yml` runs for pushes and pull requests. Require both
`Backend tests` and `Frontend checks` to pass in the GitHub branch-protection
settings before merging. CI uses SQLite and generates short-lived test signing
keys for the backend. The PostgreSQL coupon integration test skips unless
`POSTGRES_TEST_DATABASE_URL` points to a dedicated test database; never use a
production database for tests.

The frontend CI build sets `NEXT_PUBLIC_API_URL` to the reserved example
origin `https://api.example.com` to verify that a production build receives a
valid HTTPS URL. This is not a deployment value. Set the actual public API
origin in the deployment build environment and rebuild: Next.js may embed
`NEXT_PUBLIC_*` values in generated browser assets.

## Reproduce checks locally

From `backend/`, install the pinned development requirements and run pytest
against an isolated in-memory SQLite database:

```powershell
$python = ".\venv\Scripts\python.exe"
if (-not (Test-Path $python)) { python -m venv venv }
& $python -m pip install -r requirements-dev.txt
$env:PYTHON_DOTENV_DISABLED = "1"
$env:APP_ENV = "test"
$env:DATABASE_URL = "sqlite+pysqlite:///:memory:"
$env:JWT_SECRET_KEY = (& $python -c "import secrets; print(secrets.token_urlsafe(48))").Trim()
$env:CSRF_SECRET_KEY = (& $python -c "import secrets; print(secrets.token_urlsafe(48))").Trim()
& $python -m pytest -q
```

From `frontend/`, run the locked dependency install and all frontend gates.
Use an HTTPS example origin for the production-build validation; replace it
with the actual deployment API origin when producing release assets:

```powershell
npm ci
npm test
npm run lint
$env:NEXT_PUBLIC_API_URL = "https://api.example.com"
npm run build
npx tsc --noEmit
```

`backend/.env.example` documents backend settings. A frontend `.env.example`
is not currently present; configure `NEXT_PUBLIC_API_URL` in the build
environment. Never copy backend secrets into frontend variables or source.
CI creates ephemeral signing keys for tests; never reuse them as deployed
service credentials.

## Pre-deployment gates

- [ ] Confirm the target API and frontend domains and the deployment platform.
- [ ] Set `NEXT_PUBLIC_API_URL` to the real HTTPS API origin before the Next.js
      production build. Set `NEXT_PUBLIC_SITE_URL` if canonical site URLs are
      required.
- [ ] Set backend `APP_ENV=production` and `CORS_ALLOWED_ORIGINS` to the
      exact HTTPS frontend origins. Do not use wildcard or localhost origins.
- [ ] Provision `DATABASE_URL`, distinct strong `JWT_SECRET_KEY` and
      `CSRF_SECRET_KEY`, and any required Cloudinary/Razorpay/local-model
      settings through the deployment secret manager. Keep secrets out of
      frontend build variables, CI logs, and committed files.
- [ ] Before enabling payments, verify the live Razorpay keys and webhook
      secret in the backend secret manager and register the deployed
      `/payments/webhooks/razorpay` URL with the supported events.
- [ ] Identify only the migrations required by the release. Application
      startup does not apply schema migrations. Follow the database runbooks
      in [the repository README](../README.md#customer-commerce-migrations)
      and the relevant migration-specific instructions.
- [ ] Confirm the database identity, take a backup, verify that it can be
      restored, inspect the target schema, and have the database operator
      review the migration and verification queries before applying changes.
- [ ] Apply migrations explicitly with `psql`, `ON_ERROR_STOP`, and a
      transaction when supported by that migration. Do not blindly run every
      SQL file or infer readiness from local development state. Some scripts
      are guarded to specific databases; do not bypass their safeguards.
- [ ] Verify required columns, tables, indexes, and constraints on the target
      database. The automated test suite's migration checks are static checks,
      not proof of deployment database state.
- [ ] After deployment, verify `/health` and `/ready`, then smoke-test the
      same-origin frontend API, cookie/CSRF login flow, catalog, and checkout
      in the intended environment. Use Razorpay TEST MODE in staging and do
      not treat a browser callback alone as proof of payment.

The read-only local `marketnest_db` inspection on 2026-12-15 confirmed
`orders.delivery_fee`, `coupon_redemptions.status`, and
`ck_orders_subtotal_discount_nonnegative`. This is local development evidence
only; staging and production must be inspected and migrated independently.
