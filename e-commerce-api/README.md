# E-commerce API

Backend for an e-commerce store, built with Bun, Hono, Drizzle ORM, PostgreSQL, Zod, and Xendit. It covers authentication, products, carts, checkout, orders, payments, and admin product management.

All money values are integers in IDR. The API stores no decimal amounts.

## Requirements

- Bun
- PostgreSQL

## Setup

```sh
bun install
createdb ecommerce
cp .env.example .env
```

Fill in `.env`, then create the tables and start the server:

```sh
bunx drizzle-kit migrate
bun run dev
```

The server listens on `http://localhost:3000`.

## Environment

| Variable | Required | Description |
| --- | --- | --- |
| `DATABASE_URL` | yes | PostgreSQL connection string. |
| `JWT_SECRET` | yes | JWT signing secret, at least 32 characters. |
| `XENDIT_SECRET_KEY` | for payments | Xendit API secret key. |
| `XENDIT_CALLBACK_TOKEN` | for payments | Token Xendit sends in the `x-callback-token` header. |
| `XENDIT_API_URL` | no | Defaults to `https://api.xendit.co`. |
| `XENDIT_SUCCESS_REDIRECT_URL` | no | Redirect after a successful payment. |
| `XENDIT_FAILURE_REDIRECT_URL` | no | Redirect after a failed payment. |
| `ORDER_PENDING_TTL_MINUTES` | no | Age before the cleanup job cancels a pending order. Defaults to `1440`. |

Without the Xendit variables, the payment endpoints return `503`.

## Scripts

| Command | Description |
| --- | --- |
| `bun run dev` | Start the API with hot reload. |
| `bun test` | Run the checkout and payment tests. |
| `bun run cleanup-orders` | Cancel pending orders older than `ORDER_PENDING_TTL_MINUTES`. |
| `bunx drizzle-kit generate` | Generate a migration from schema changes. |
| `bunx drizzle-kit migrate` | Apply pending migrations. |

Run the cleanup job from cron or another scheduler. A failing invoice expiry leaves the order pending and makes the job exit with code 1.

## Endpoints

Authenticated routes take a bearer token in the `Authorization` header. Admin routes also require a user with the `admin` role.

### Auth

| Method | Path | Auth | Body |
| --- | --- | --- | --- |
| `POST` | `/auth/signup` | no | `{ email, password, name }` |
| `POST` | `/auth/login` | no | `{ email, password }` |
| `GET` | `/auth/me` | yes | |

### Products

| Method | Path | Auth | Notes |
| --- | --- | --- | --- |
| `GET` | `/products` | no | Filters: `q`, `page`, `limit`, `sort`, `minPrice`, `maxPrice`, `inStock`. Sorts: `newest`, `price_asc`, `price_desc`, `name_asc`. |
| `GET` | `/products/:slug` | no | Returns one active product. |
| `POST` | `/products` | admin | Creates a product. |
| `GET` | `/admin/products` | admin | Same filters plus `isActive`. |
| `PATCH` | `/admin/products/:productId` | admin | Updates price, stock, description, active status, or other product fields. |
| `DELETE` | `/admin/products/:productId` | admin | Deactivates the product. |

### Cart

| Method | Path | Auth | Body |
| --- | --- | --- | --- |
| `GET` | `/cart` | yes | |
| `POST` | `/cart/items` | yes | `{ productId, quantity }` |
| `PATCH` | `/cart/items/:productId` | yes | `{ quantity }` |
| `DELETE` | `/cart/items/:productId` | yes | |

`GET /cart` reports `checkoutable` and `unavailableItems` so the client can warn before checkout.

### Orders

| Method | Path | Auth | Notes |
| --- | --- | --- | --- |
| `POST` | `/orders` | yes | Converts the active cart into a pending order, snapshots prices, decrements stock, and marks the cart converted. |
| `GET` | `/orders` | yes | Pagination with `page`, `limit`, and optional `status`. |
| `GET` | `/orders/:orderId` | yes | Includes order items and payments. |
| `POST` | `/orders/:orderId/cancel` | yes | Cancels a pending order, expires its Xendit invoice, and restores stock. |
| `POST` | `/orders/:orderId/payments` | yes | Creates a Xendit invoice for a pending order. Repeated requests return the existing pending payment with `200` instead of creating another invoice. |

### Payments

| Method | Path | Auth | Notes |
| --- | --- | --- | --- |
| `POST` | `/payments/xendit/webhook` | callback token | Handles `PAID`, `SETTLED`, `EXPIRED`, and `REFUNDED` notifications. |

### Health

`GET /health` checks the database connection.

## Payment flow

1. Checkout creates a `pending` order and reserves stock.
2. `POST /orders/:orderId/payments` creates a Xendit invoice and stores its ID and URL. The client sends the user to `invoiceUrl`.
3. The webhook marks the payment and order `paid` on `PAID` or `SETTLED`. It requires `paid_amount` to match the payment amount.
4. `EXPIRED` marks the order failed and restores stock.
5. `REFUNDED` marks a paid order refunded and restores stock. Only full refunds are supported.
6. Cancelling a pending order expires its invoice and restores stock. If Xendit invoice expiry fails, the order stays pending.

The webhook is idempotent. Duplicate or late notifications return `processed: false` after the first transition.

## Tests

```sh
bun test
```

The tests use `DATABASE_URL` and `XENDIT_CALLBACK_TOKEN` from `.env`. They create a unique user and product, exercise checkout, cancellation, successful payment, duplicate notifications, refunds, invoice expiry, and webhook validation, then remove their rows.

## Layout

```
src/
  config/     environment validation
  db/         Drizzle schema and client
  jobs/       pending order cleanup
  lib/        business logic
  routes/     Hono route handlers
  index.ts    app setup
tests/        API tests
drizzle/      migrations
```
