# E-Commerce Website Development Project

## 1. Project Overview

The E-Commerce Website is a web-based platform designed to allow customers to browse products, add products to their shopping cart, place orders, and make payments online. The platform will also provide vendors with the ability to manage their products, inventory, and orders, while administrators will manage users, vendors, products, transactions, and overall platform activities.

## 2. Project Objectives

- Develop a user-friendly e-commerce platform.
- Enable customers to purchase products online.
- Allow vendors to manage products and inventory.
- Provide administrators with centralized platform management.
- Implement secure authentication and authorization.
- Develop REST APIs for frontend and backend communication.

## 3. User Roles

### Customer
- Register and log in.
- Browse and search products.
- View product details.
- Add products to cart.
- Place orders.
- Track orders.
- Manage profile and addresses.

### Vendor
- Register and log in.
- Manage vendor profiles.
- Add and update own products, including product images.
- Manage inventory.
- View and process customer orders.

### Administrator
- Manage customers and vendors.
- Approve or reject vendor registrations.
- Manage product categories.
- Monitor orders and payments.
- View platform reports and analytics.

## 4. Technology Stack

| Layer | Technology |
|---|---|
| Frontend | Next.js, HTML, CSS, JavaScript |
| Backend | Python, FastAPI, SQLAlchemy(ORM) |
| Database | PostgreSQL |
| Authentication & Security | JWT Authentication, Role-Based Access Control (RBAC)|
| Payment Integration | Razorpay |
| Development & Version Control | Git, Visual Studio Code, Postman  |



python
## Product image storage

Product image uploads are handled by the FastAPI backend and stored in
Cloudinary. Configure `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, and
`CLOUDINARY_API_SECRET` in the backend runtime environment only. Do not expose
these settings to the frontend.

Before deploying the image schema, take and verify a database backup, then
apply the additive migrations in order:

1. `backend/migrations/2026_12_07_add_product_image_fields.sql` adds nullable
   image URL and Cloudinary public ID columns.
2. `backend/migrations/2026_12_07_add_product_image_cleanup_outbox.sql` adds
   the cleanup outbox table.
3. `backend/migrations/2026_12_07_add_product_image_cleanup_requeue_audit.sql`
   adds bounded manual-requeue tracking and the admin audit history table.

Neither migration is applied automatically. Existing product records are not
modified by these migrations. An active admin can inspect cleanup jobs with
`GET /products/image-cleanups`, inspect one job and its requeue history with
`GET /products/image-cleanups/{job_id}`, trigger one bounded batch of due jobs
with `POST /products/image-cleanups/retry`, and explicitly requeue an exhausted
job with `POST /products/image-cleanups/{job_id}/requeue`. Automatic attempts
are limited to eight per cycle; manual requeues are audited and limited to
three per job. Exhausted jobs remain recorded for operator review.

## 5. Core Features

1. User Registration and Login
2. Role-Based Access Control
3. Product Management
4. Product Search and Filtering
5. Shopping Cart
6. Order Management
7. Payment Integration
8. Inventory Management
9. Customer Dashboard
10. Vendor Dashboard
11. Admin Dashboard

## 6. Development Lifecycle

1. Business Requirements Document (BRD)
2. Functional Requirements Document (FRD)
3. Use Case Diagrams and User Stories
4. UI/UX Wireframes
5. Database Design (ER Diagram)
6. Backend Development
7. API Development and Testing
8. Frontend Development
9. Frontend and Backend Integration
10. End-to-End Testing
11. Deployment

## 7. Git Development Workflow

- Initialize Git repository.
- Create and manage development branches.
- Commit changes regularly.
- Push code to GitHub.
- Track project changes using Git.
- Maintain project documentation.

## 8. Project Status

The repository includes an operational FastAPI backend and a Next.js storefront foundation with customer authentication, catalog, cart, checkout/payments, customer orders, vendor onboarding/product management, and admin vendor/order/image-cleanup workflows. Several marketplace capabilities remain incomplete; the current audited status and next implementation phases are documented in:

- [Frontend feature status](docs/frontend-feature-status.md)
- [Frontend API contract matrix](docs/frontend-api-contract-matrix.md)
- [Frontend implementation roadmap](docs/frontend-implementation-roadmap.md)


