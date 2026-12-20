# ENZO ENGINE — Premium Gaming Marketplace

## Current backend foundation

This repository contains a Vercel serverless backend using Neon Postgres and YouCan Pay.

### Required Vercel environment variables

Set these in **Vercel → Project → Settings → Environment Variables**:

- `ENZO_ENGINE_DB_DATABASE_URL` — created by the Neon integration.
- `YOUCANPAY_PRIVATE_KEY` — YouCan Pay private API key (server only).
- `YOUCANPAY_PUBLIC_KEY` — YouCan Pay public key.
- `ENZO_ENGINE_ADMIN_KEY` — a long, random secret used to authorize server-side product administration. Generate a unique value and keep it only in Vercel environment variables; never commit it to GitHub or put it in the storefront.

Never place private keys in `index.html`, browser JavaScript, GitHub, or public messages.

### API routes

- `GET /api/health` — connects to Neon and creates the initial tables if needed.
- `GET /api/products` — lists active products that have a configured private file key.
- `POST /api/checkout` — creates a pending order and requests a YouCan Pay token.
- `POST /api/webhooks/youcanpay` — verifies signed YouCan Pay notifications and checks the transaction against the order amount.
- `GET/POST/PATCH/DELETE /api/admin/products` — authenticated database product management. Send `Authorization: Bearer <ENZO_ENGINE_ADMIN_KEY>`. New products are inactive until private file storage is configured.

### Database

The first request to an API route creates these tables if missing:

- `products`
- `orders`
- `order_items`

Product prices are stored as integer minor units in MAD. Checkout rejects products that do not have a private `file_key`, and it enforces the current YouCan Pay minimum order amount.

### Important launch status

The storefront now calls the YouCan Pay `yp.js` checkout flow and the backend tokenization route. The database product administration API has been added, but the existing browser-only admin screen is not yet connected to it. Secure product-file storage, expiring download links, product-admin UI integration, and end-to-end sandbox testing still need to be completed before accepting real customer payments. Do not accept live orders yet.

Register this webhook URL in the YouCan Pay dashboard after deployment:

`https://enzo-engine.vercel.app/api/webhooks/youcanpay`

Subscribe to `transaction.paid`. The webhook validates the HMAC signature and then fetches the transaction from YouCan Pay before marking an order paid.
