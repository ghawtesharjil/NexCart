# Sarvify Backend API — Frontend Integration Reference

This document describes the FastAPI implementation currently registered by `backend/app/main.py` and its route modules. It is not a specification of planned features. Browser requests use the same-origin frontend `/api/*` rewrite to reach backend paths.

> The verified, route-complete inventory includes product-image operations, image-cleanup administration and refund endpoints, which were added after portions of this reference were written. Use [docs/frontend-api-contract-matrix.md](docs/frontend-api-contract-matrix.md) as the current complete endpoint inventory and frontend integration-status source.

## Conventions and authentication

- Send JSON request bodies with `Content-Type: application/json`.
- Protected endpoints require the HttpOnly `sarvify_access` cookie set by `POST /auth/login`; the 30-minute JWT is never returned in JSON or exposed to frontend JavaScript.
- State-changing requests (`POST`, `PUT`, `PATCH`, `DELETE`) require a valid signed `sarvify_csrf` cookie value echoed in the `X-CSRF-Token` header. The frontend bootstraps the CSRF cookie with `GET /auth/csrf`.
- Roles are `customer`, `vendor`, and `admin`. Role-protected endpoints return `403` for a signed-in user with the wrong role. Inactive accounts are also denied with `403`.
- A vendor account can sign in while pending or rejected. Product management and vendor order listing require `vendor_status == "approved"`; vendor profile endpoints require only the vendor role.
- Examples use illustrative values. Passwords and Razorpay signatures are request data only; never place secrets or credentials in frontend source or logs.
- Timestamps are ISO-8601 strings. Monetary `Decimal` values in response models are serialized as JSON strings (for example `"19.99"`); Razorpay payment amounts are integer paise.
- Unless noted, FastAPI/Pydantic request validation failures return `422` with a `detail` array containing validation location, message, and error type.

## Endpoint index

| Feature | Method | Path | Access |
|---|---|---|---|
| Service | GET | `/` | Public |
| Service | GET | `/health` | Public |
| Service | GET | `/ready` | Public |
| Products | GET | `/products/catalog` | Public |
| Products | GET | `/products/categories` | Public |
| Authentication | POST | `/auth/register` | Public |
| Authentication | GET | `/auth/csrf` | Public |
| Authentication | POST | `/auth/login` | Public |
| Authentication | GET | `/auth/me` | Any active authenticated user |
| Authentication | POST | `/auth/logout` | CSRF protected |
| Products | POST | `/products/` | Admin or approved vendor |
| Products | GET | `/products` | Public |
| Products | GET | `/products/my` | Admin or approved vendor |
| Products | GET | `/products/{product_id}` | Public |
| Products | POST | `/products/{product_id}/image` | Owning approved vendor |
| Products | DELETE | `/products/{product_id}/image` | Owning approved vendor |
| Products | PUT | `/products/{product_id}` | Admin or owning approved vendor |
| Products | DELETE | `/products/{product_id}` | Admin or owning approved vendor |
| Vendor profile | POST | `/vendors/profile` | Any vendor |
| Vendor profile | GET | `/vendors/profile/me` | Any vendor |
| Vendor profile | PUT | `/vendors/profile/me` | Any vendor |
| Cart | GET | `/cart/` | Customer |
| Cart | POST | `/cart/items` | Customer |
| Cart | PUT | `/cart/items/{item_id}` | Customer |
| Cart | DELETE | `/cart/items/{item_id}` | Customer |
| Cart | DELETE | `/cart/` | Customer |
| Orders | POST | `/orders/` | Customer |
| Orders | GET | `/orders/my` | Customer |
| Orders | GET | `/orders/{order_id}` | Customer (own order) |
| Orders | GET | `/orders/vendor/my` | Approved vendor |
| Orders | GET | `/orders/admin/all` | Admin |
| Orders | PATCH | `/orders/admin/{order_id}/status` | Admin |
| Payments | POST | `/payments/orders/{order_id}` | Customer (own order) |
| Payments | POST | `/payments/verify` | Customer (own order) |
| Payments | POST | `/payments/webhooks/razorpay` | Razorpay signature |
| Chat | POST | `/api/chat` | Active authenticated user |
| Chat | GET | `/api/chat/history/{session_id}` | Session owner |
| Admin | GET | `/admin/vendors` | Admin |
| Admin | GET | `/admin/vendors/{vendor_id}` | Admin |
| Admin | PATCH | `/admin/vendors/{vendor_id}/approve` | Admin |
| Admin | PATCH | `/admin/vendors/{vendor_id}/reject` | Admin |
| Refunds | GET | `/payments/refunds/my` | Customer |
| Refunds | POST | `/payments/admin/refunds/{order_id}` | Admin |
| Refunds | GET | `/payments/admin/refunds/{refund_id}` | Admin |
| Refunds | POST | `/payments/admin/refunds/{refund_id}/refresh` | Admin |
| Product image cleanup | GET | `/products/image-cleanups` | Admin |
| Product image cleanup | GET | `/products/image-cleanups/{cleanup_job_id}` | Admin |
| Product image cleanup | POST | `/products/image-cleanups/retry` | Admin |
| Product image cleanup | POST | `/products/image-cleanups/{cleanup_job_id}/requeue` | Admin |

FastAPI's generated documentation routes may also be available at `/docs`, `/redoc`, and `/openapi.json` (unless disabled by deployment configuration). They are not business API endpoints.

## Service

### `GET /`

Public; no request body.

```json
{
  "message": "Welcome to Sarvify E-Commerce API",
  "status": "Running successfully"
}
```

### `GET /health`

Public; no request body.
This is a liveness probe only. It is intentionally fast and does not check the
database.

```json
{"status": "Healthy"}
```

### `GET /ready`

Public; no request body. Use this endpoint for the deployment readiness probe.
It checks PostgreSQL with `SELECT 1`; database connection/pool acquisition and
the readiness query are bounded to three seconds.

Ready response (`200`):

```json
{"status": "Ready", "dependency": "database"}
```

Database unavailable response (`503`):

```json
{"status": "Not Ready", "dependency": "database"}
```

The failure response does not include database errors or connection details.

## Authentication

### `POST /auth/register`

Public. Creates a customer or vendor. Email is normalized to lowercase and trimmed. Password must be at least 8 characters. `role` defaults to `"customer"` and accepts only `"customer"` or `"vendor"`; admin registration is not available here. New vendor accounts start with `vendor_status: "pending"`.

Request:

```json
{
  "full_name": "Asha Shah",
  "email": "asha@example.com",
  "password": "example-password",
  "role": "customer"
}
```

`role` may be omitted for a customer. Successful response: `201 UserResponse`.

```json
{
  "id": 12,
  "full_name": "Asha Shah",
  "email": "asha@example.com",
  "role": "customer",
  "is_active": true,
  "vendor_status": null,
  "created_at": "2026-01-15T10:30:00Z"
}
```

For a vendor, `role` is `"vendor"` and `vendor_status` is `"pending"`. Password and password hash are not returned.

Identifiable errors: `409 {"detail":"Email is already registered"}`; database/registration failure is reported as `500 {"detail":"Unable to register user"}`; invalid body is `422`.

### `POST /auth/login`

Public. Requires valid email and password.

```json
{"email":"asha@example.com","password":"example-password"}
```

Success `200`: returns the user profile and sets the HttpOnly `sarvify_access` and signed `sarvify_csrf` cookies. No access token is included in the response body.

Identifiable errors: missing/invalid CSRF `403`; invalid credentials `401 {"detail":"Invalid email or password"}`; inactive account `403 {"detail":"Your account is inactive"}`; invalid body `422`.

### `GET /auth/me`

Requires any active user's session cookie. Returns the same `UserResponse` structure as registration, including `vendor_status` and `created_at`.

### `GET /auth/csrf`

Public. Sets a signed, JavaScript-readable `sarvify_csrf` cookie for the double-submit header check and returns `{"status":"ok"}`. The CSRF value is not an authentication credential.

### `POST /auth/logout`

Requires a valid CSRF cookie/header pair. Clears the authentication and CSRF cookies and returns `204`. There is no refresh-token endpoint or server-side revocation before the access JWT's 30-minute expiry.

## Products

Product request fields:

- Create: required `name` (string), `price` (number greater than 0), `category` (string); optional `description` (string or null), `stock` (integer, default `0`, minimum `0`).
- Update: all fields optional; supplied `price` must be greater than 0, and supplied `stock` must be at least `0`. It uses `PUT` with partial fields accepted.
- Response: `id`, `name`, `description`, `price`, `stock`, `category`, nullable `vendor_id`, and nullable `image_url`.

### `POST /products/`

Admin or approved vendor. Vendor-created products are assigned to that vendor; admin-created products have `vendor_id: null`.

```json
{
  "name": "Canvas Tote",
  "description": "Reusable cotton tote",
  "price": 19.99,
  "stock": 25,
  "category": "Accessories"
}
```

Success `201 ProductResponse`, for example:

```json
{
  "id": 41,
  "name": "Canvas Tote",
  "description": "Reusable cotton tote",
  "price": 19.99,
  "stock": 25,
  "category": "Accessories",
  "vendor_id": 7
}
```

### `GET /products/my`

Admin or approved vendor; no body. Returns `ProductResponse[]`. For a vendor, only that vendor's products are returned; for an admin, all products are returned.

### `GET /products`

Public; no authentication or request body is required. Returns all products as a `ProductResponse[]`. An empty catalog returns an empty array (`[]`).

Each product contains `id`, `name`, `description`, `price`, `stock`, `category`, and nullable `vendor_id`. For example:

```json
[
  {
    "id": 41,
    "name": "Canvas Tote",
    "description": "Reusable cotton tote",
    "price": 19.99,
    "stock": 25,
    "category": "Accessories",
    "vendor_id": 7
  }
]
```

### `GET /products/{product_id}`

Public; no body. Returns one `ProductResponse`. Missing product: `404 {"detail":"Product not found"}`.

### `PUT /products/{product_id}`

Admin or owning approved vendor. Request is any subset of the product fields above. Returns `ProductResponse`.

### `DELETE /products/{product_id}`

Admin or owning approved vendor. Success `200`:

```json
{"message":"Product deleted successfully"}
```

Update/delete missing product: `404 {"detail":"Product not found"}`. A vendor attempting to change another vendor's product receives `403 {"detail":"You can only update your own products"}` or `403 {"detail":"You can only delete your own products"}`. Customers and unapproved vendors cannot use the management endpoints.

## Vendor profile and approval

### `POST /vendors/profile`

Vendor role required (approval not required). Creates the signed-in vendor's single profile.

Required: `business_name` (2–150 chars), `contact_phone` (7–20 chars), `business_address` (at least 5 chars). Optional: `business_description`.

```json
{
  "business_name": "Asha Handicrafts",
  "business_description": "Handmade home goods",
  "contact_phone": "+1-555-0100",
  "business_address": "12 Market Road, Pune"
}
```

Success `201 VendorProfileResponse`:

```json
{
  "id": 4,
  "user_id": 7,
  "business_name": "Asha Handicrafts",
  "business_description": "Handmade home goods",
  "contact_phone": "+1-555-0100",
  "business_address": "12 Market Road, Pune",
  "created_at": "2026-01-15T10:30:00Z",
  "updated_at": "2026-01-15T10:30:00Z"
}
```

Existing profile: `409 {"detail":"Vendor profile already exists"}`.

### `GET /vendors/profile/me`

Vendor role required; returns the caller's `VendorProfileResponse`. Missing profile: `404 {"detail":"Vendor profile not found"}`.

### `PUT /vendors/profile/me`

Vendor role required; updates any subset of profile fields from the create request, with the same constraints on fields supplied. Returns `VendorProfileResponse`. Missing profile: `404` as above.

### Approval workflow

Vendor registration starts pending. A vendor can create or edit their profile before approval. Admin approval/rejection endpoints require that a profile already exists. Approval status controls product management and vendor order visibility. There is no endpoint for a vendor to request re-review, nor an admin endpoint here to deactivate accounts or manage customers.

## Cart

All cart routes require the customer role and operate only on the current customer's cart.

Cart response:

```json
{
  "id": 9,
  "user_id": 12,
  "items": [
    {
      "id": 18,
      "product_id": 41,
      "product_name": "Canvas Tote",
      "quantity": 2,
      "unit_price": "19.99",
      "line_total": "39.98"
    }
  ],
  "total_amount": "39.98"
}
```

### `GET /cart/`

Returns the current cart; creates an empty cart if none exists.

### `POST /cart/items`

Adds a product or increments the existing cart line. Required `product_id` must be greater than zero; `quantity` is a positive integer defaulting to `1`.

```json
{"product_id":41,"quantity":2}
```

Returns the updated `CartResponse`. Product missing: `404 {"detail":"Product not found"}`. Out of stock or requested combined quantity exceeding stock: `400` with detail `"Product is out of stock"` or `"Requested quantity exceeds available stock"`.

### `PUT /cart/items/{item_id}`

Sets the cart line quantity (positive integer):

```json
{"quantity":3}
```

Returns updated `CartResponse`. A line not belonging to the caller's cart: `404 {"detail":"Cart item not found"}`. Quantity above current stock: `400 {"detail":"Requested quantity exceeds available stock"}`.

### `DELETE /cart/items/{item_id}`

Removes the caller's cart line; returns updated `CartResponse`. Missing/non-owned line: `404 {"detail":"Cart item not found"}`.

### `DELETE /cart/`

Clears the current cart and returns the resulting (empty) `CartResponse`.

## Orders

### `POST /orders/`

Customer role required. Creates an order from the current cart and empties the cart. Requires:

```json
{"shipping_address":"12 Market Road, Pune, Maharashtra"}
```

`shipping_address` must be 10–1000 characters. Product stock is checked and decremented during order creation. New order and payment statuses are both `"pending"`. Success `201 OrderResponse`:

```json
{
  "id": 52,
  "user_id": 12,
  "shipping_address": "12 Market Road, Pune, Maharashtra",
  "total_amount": "39.98",
  "status": "pending",
  "payment_status": "pending",
  "customer_can_cancel": true,
  "created_at": "2026-01-15T10:30:00Z",
  "items": [
    {
      "id": 84,
      "product_id": 41,
      "product_name": "Canvas Tote",
      "quantity": 2,
      "unit_price": "19.99",
      "line_total": "39.98"
    }
  ]
}
```

Empty cart: `400 {"detail":"Your cart is empty"}`. Missing product: `404` with product ID in detail. Insufficient stock: `400` with product name in detail. The route rolls back and re-raises other failures.

### `GET /orders/my`

Customer role required. Returns the caller's orders, newest first, as `OrderResponse[]`.

### `GET /orders/{order_id}`

Customer role required. Returns the caller's `OrderResponse`; another user's order is reported as `404 {"detail":"Order not found"}`.

### `POST /orders/{order_id}/cancel`

`OrderResponse` includes a server-derived `customer_can_cancel` boolean: it is true only when fulfillment status and payment status are both `"pending"` and no Razorpay order ID is recorded. The provider ID is not included in the response. This value is for display only; cancellation is still validated under the order lock.

Requires an authenticated, active customer and has no request body. Only the order owner can cancel; a missing or non-owned order returns `404 {"detail":"Order not found"}`. A non-pending fulfillment or payment status, paid order, or recorded Razorpay order ID returns `409`; authentication/role failures use the standard `401`/`403` responses. The backend remains authoritative if the response value becomes stale.

Success `200 OrderResponse` returns the updated existing response fields (`id`, `user_id`, `shipping_address`, `total_amount`, `status`, `payment_status`, `created_at`, and `items`), with status `"cancelled"`. The order is retained. The backend locks the order row, rechecks eligibility, locks each referenced product, restores every order-item quantity, and commits the status and stock changes in one transaction. If a referenced product is missing, cancellation returns `409` and the transaction rolls back without silently skipping stock. Concurrent cancellation attempts serialize on the order lock, so only the request that finds the order eligible can restore stock.

### `GET /orders/vendor/my`

Approved vendor required. Returns an array of vendor-specific order summaries, each containing `order_id`, `created_at`, `status`, and only that vendor's items:

```json
[
  {
    "order_id": 52,
    "created_at": "2026-01-15T10:30:00Z",
    "status": "pending",
    "items": [
      {
        "product_id": 41,
        "product_name": "Canvas Tote",
        "quantity": 2,
        "unit_price": "19.99",
        "line_total": "39.98"
      }
    ]
  }
]
```

### `GET /orders/admin/all`

Admin only. Returns all orders, newest first, as `OrderResponse[]`.

### `PATCH /orders/admin/{order_id}/status`

Admin only. Required body:

```json
{"status":"shipped"}
```

Allowed values: `"processing"`, `"shipped"`, `"delivered"`, `"cancelled"`. Returns updated `OrderResponse`. Missing order: `404 {"detail":"Order not found"}`. An order already `"delivered"` or `"cancelled"` cannot be changed (`400 {"detail":"This order can no longer be updated"}`). Setting status to cancelled restores stock for its order items.

When setting status to `"cancelled"`, the admin route locks and rechecks the order, rejects paid orders and orders with a recorded Razorpay order ID with `409`, and restores stock in the same transaction as the status change. A missing referenced product returns `409` and rolls back both stock restoration and status change. Admin cannot advance an unpaid order with a recorded Razorpay order ID to `"processing"`, `"shipped"`, or `"delivered"`; payment must be verified first. Other status updates remain available under these safeguards. A payment-linked order cannot be cancelled through this workflow; no provider cancellation, refund, or reconciliation operation is implemented.

**Limitations:** No vendor order-status update/fulfillment endpoint is implemented. No shipment tracking, address book, or order pagination is implemented. Order creation does not itself require successful payment; the client must call payment creation and verification separately.

## Razorpay payments

The customer routes require the customer role and restrict lookup to the caller's order. During development and testing, use Razorpay **TEST MODE credentials only**. The backend fails closed with `503 {"detail":"Razorpay TEST MODE is not configured"}` if the key ID is missing, is not prefixed with `rzp_test_`, or the key secret is missing. This check applies to payment-order creation and verification; the frontend check is an additional safeguard, not the security boundary. Razorpay credentials are read from backend environment configuration and are not part of frontend requests. The test key ID is intentionally returned for checkout initialization; the Key Secret must remain backend-only and must never be sent to the frontend.

### `POST /payments/orders/{order_id}`

No request body. Creates a Razorpay order for the caller's pending Sarvify order, or reuses its previously recorded Razorpay order ID. Fulfillment and payment statuses must both be `"pending"`. Amount is computed from the order total in paise and currency is INR.

Success `200 PaymentOrderResponse`:

```json
{
  "order_id": 52,
  "razorpay_order_id": "order_example",
  "razorpay_key_id": "rzp_test_example",
  "amount": 3998,
  "currency": "INR"
}
```

Errors: missing/other customer's order `404 {"detail":"Order not found"}`; non-pending fulfillment or payment status `409`; already paid or non-positive amount `400`; missing or non-test Razorpay configuration `503 {"detail":"Razorpay TEST MODE is not configured"}`; Razorpay order creation failure `502 {"detail":"Unable to create Razorpay order"}`. A previously recorded provider order is reused. If the provider creates an order but the database commit fails, the API returns `502` and the provider order may remain orphaned; a retry may create another provider order. There is no request idempotency key. The key ID is publishable checkout configuration, not the secret.

### `POST /payments/verify`

Requires all three request strings:

```json
{
  "razorpay_order_id": "order_example",
  "razorpay_payment_id": "pay_example",
  "razorpay_signature": "signature-from-razorpay-checkout"
}
```

The backend verifies the signature, fetches the payment from Razorpay, checks its order ID, amount in paise, INR currency, and requires status `"captured"` before marking the local order paid. It then locks and rechecks that the caller-owned order still has pending fulfillment and payment statuses and still references the submitted Razorpay order ID.

Success `200 PaymentVerificationResponse`:

```json
{
  "order_id": 52,
  "payment_status": "paid",
  "razorpay_payment_id": "pay_example",
  "message": "Payment verified and order updated successfully"
}
```

Errors: order not found `404`; non-pending fulfillment or payment status `409`; already paid, failed signature, wrong order/amount/currency `400`; payment not captured `409 {"detail":"Payment is verified but not captured yet"}`; Razorpay fetch failure `502`; missing or non-test Razorpay configuration `503 {"detail":"Razorpay TEST MODE is not configured"}`.

Order cancellation, Razorpay order creation, payment verification, and admin status updates synchronize on the local order row. Provider-order creation rechecks the pending order while holding its lock until the returned provider order ID is committed; customer and admin cancellation reject orders with a recorded Razorpay order ID. Verification checks the provider response first, then locks and rechecks current fulfillment status, payment status, ownership, and provider-order matching before marking it paid.

The frontend handles Razorpay Checkout's documented `payment.failed` event as a failure of that attempt only. It does not mark the Sarvify order paid or clear its provider order ID; closing Checkout or retrying does not itself make the order cancellable. Razorpay's TEST MODE card flow may display a mock bank authentication/OTP step; this screen is controlled by the selected payment method and Razorpay Checkout, not by Sarvify. See [Razorpay Standard Checkout integration](https://razorpay.com/docs/payments/payment-gateway/web-integration/standard/integration-steps/) and [Razorpay test card details](https://razorpay.com/docs/payments/payments/test-card-details/).

**Race limitation:** Database locking cannot prevent a customer from completing a Razorpay Checkout that was already open. An unpaid order with a saved Razorpay order ID cannot be cancelled or advanced to fulfillment by the current customer/admin workflows; verification still rechecks the pending state before marking it paid. Signed webhooks and the reconciliation script handle provider updates; mismatches and late captures can require manual review/refund.

### `POST /payments/webhooks/razorpay`

Provider callback; it does not use a browser session or CSRF token. Configure the
public callback URL in Razorpay and set the matching `RAZORPAY_WEBHOOK_SECRET`
in the backend environment. The backend verifies the raw request body against
`X-Razorpay-Signature`, requires `X-Razorpay-Event-Id`, and stores event receipts
to deduplicate retries. `payment.captured`, `payment.failed`, and `order.paid`
are reconciled against the local Razorpay order ID, amount, and INR currency.
Other well-formed events are recorded without changing payment state. Events
that cannot safely reconcile are marked for manual review. A duplicate receipt
returns `{"status":"duplicate"}`.

The separate `backend/app/scripts/reconcile_razorpay_orders.py` command can
reconcile stale provider orders. Do not treat a browser Checkout callback as
proof of payment; verify through the backend.

## Admin vendor management

All endpoints require an active admin session cookie. Admin vendor responses contain `id`, `full_name`, `email`, `is_active`, nullable `vendor_status`, `created_at`, and nullable `vendor_profile`. Password fields are not exposed.

### `GET /admin/vendors`

No body. Returns all users with role vendor, newest first, as `AdminVendorResponse[]`.

### `GET /admin/vendors/{vendor_id}`

No body. Returns one `AdminVendorResponse`. Nonexistent ID or non-vendor user: `404 {"detail":"Vendor not found"}`.

### `PATCH /admin/vendors/{vendor_id}/approve`

No body. Requires the vendor to have submitted a profile. Returns updated `AdminVendorResponse`; missing vendor `404`, missing profile `400 {"detail":"Vendor must submit a profile before approval"}`, already approved `409 {"detail":"Vendor is already approved"}`.

### `PATCH /admin/vendors/{vendor_id}/reject`

No body. Also requires a profile. Returns updated `AdminVendorResponse`; missing vendor `404`, missing profile `400` with the same profile detail, already rejected `409 {"detail":"Vendor is already rejected"}`.

**Admin scope gap:** No admin customer management, account deactivation, managed category/campaign management, transaction/reporting, product moderation, or general user listing endpoints are present in the registered routes.

## Shopping chat

The authenticated chat router is mounted at `/api/chat`. `POST /api/chat`
accepts chat messages and returns either a grounded reply with `sources_used`,
or an assistant response with a session ID and product context, depending on
the request mode. The grounded mode retrieves product/policy documents from
`product_knowledge` with FastEmbed; it does not call an external paid LLM.
`GET /api/chat/history/{session_id}` returns messages only to the owning
authenticated user. Requests are rate-limited; callers should honor
`Retry-After` on `429`. Chat content is not a substitute for verified order or
payment status.

## Database model overview

The backend declares models in `backend/app/models.py`; `Base.metadata.create_all()` runs at application import/startup. This documentation does not request or imply schema changes.

- `User`: unique email, role, active flag, optional vendor status, and creation time. One-to-many `User.products`; one-to-one `User.vendor_profile`; one-to-one `User.cart`.
- `VendorProfile`: unique `user_id` foreign key; one vendor profile belongs to one user. Profile is not automatically created at vendor registration.
- `Product`: optional `vendor_id` foreign key to `User`; a product may therefore be unassigned (including admin-created products).
- `Cart`: unique `user_id` foreign key to `User`; one cart per user.
- `CartItem`: foreign keys to `Cart` and `Product`, with a unique `(cart_id, product_id)` pair.
- `Order`: `user_id`, shipping address, total, order/payment statuses, optional unique Razorpay order/payment IDs, and timestamps.
- `OrderItem`: belongs to an order and stores product ID plus product name, quantity, unit price, and line total as an order-time snapshot. The model stores product ID but defines no ORM relationship to `Product`.

## Frontend integration and deployment notes

- **CORS:** The backend enables credentials only with comma-separated exact origins from `CORS_ALLOWED_ORIGINS`; wildcards and URL paths are rejected. The browser normally uses the same-origin `/api/*` frontend rewrite.
- **Base URL:** Next.js reads `NEXT_PUBLIC_API_URL` on the server to rewrite same-origin `/api/*` requests to the backend. Local development uses `http://127.0.0.1:8000`; configure an environment-specific upstream API URL before deployment.
- **Current frontend:** Customer authentication, catalog, cart, checkout, customer order/return history, Razorpay Checkout, shopping chat, vendor onboarding/product management, and admin vendor/order/image-cleanup workflows are implemented to varying scope. See the route matrix and feature-status document linked above.
- **Session handling:** The frontend sends same-origin cookies and the CSRF header automatically. Access JWTs are HttpOnly, SameSite=Lax, and Secure outside local development/when using HTTPS. There is no refresh-token rotation; expired sessions require signing in again.
- **Security headers:** Next.js sets a nonce-based Content Security Policy and baseline frame, MIME, referrer, permissions, and production HSTS headers. The CSP allowlists same-origin API, Cloudinary media, Razorpay checkout/API endpoints, and Razorpay telemetry at `lumberjack.razorpay.com`.
- **Errors:** Parse FastAPI JSON `detail`; validation errors use the framework's `422` detail-array format. Role/access failures use `403`.
- **Catalog:** Public discovery uses `GET /products/catalog` and `GET /products/categories`; legacy `GET /products` remains available, and individual product lookup uses `GET /products/{product_id}`.
- **Authentication details:** Registration creates customers/vendors only. Admin accounts must be provisioned outside the public API; `backend/create_admin.py` is an interactive setup script.
- **Payment flow:** Create the Sarvify order first, then request a Razorpay order, use the returned public key/order/amount with Razorpay Checkout, and submit all verification fields to `/payments/verify`. The server expects a captured INR payment with the exact order amount; signed webhook events and the reconciliation command also update/review provider state.
- **Operational setup:** Backend requires database and JWT configuration at startup; Razorpay credentials are required for payment operations. Configure these only in the backend environment, never in frontend code. Values are intentionally omitted here.
- **Not implemented in routes:** Vendor fulfillment/status mutation, guest-cart merging, saved addresses, and admin user/reporting APIs.

## Integration readiness

The frontend can integrate the implemented authentication, public product catalog and individual product lookup, product management, vendor profiles/approval, customer cart and order operations, shopping chat, admin vendor/order management, and Razorpay flow. Configure the backend origin and the deployed frontend's exact CORS origin for production. Payment state must be verified by the backend; signed webhooks and the reconciliation command supplement the customer verification flow.
