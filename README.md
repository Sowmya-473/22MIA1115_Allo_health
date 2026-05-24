# Allo — Inventory & Reservation Platform

A Next.js implementation of a race-condition-free inventory reservation system for multi-warehouse retail.

---

## Running locally

### 1. Clone & install

```bash
git clone https://github.com/YOUR_USERNAME/allo-inventory
cd allo-inventory
npm install
```

### 2. Set up environment variables

```bash
cp .env.example .env.local
```

Fill in:

| Variable | Description |
|---|---|
| `DATABASE_URL` | PostgreSQL connection string (Supabase / Neon / Railway — **must be hosted**) |
| `REDIS_URL` | Redis URL (Upstash recommended). Set to empty string to use DB-only locking |
| `RESERVATION_TTL_SECONDS` | How long reservations are held (default: `600` = 10 min) |
| `CRON_SECRET` | Arbitrary secret for the cron endpoint |

### 3. Push schema & seed

```bash
npx prisma db push          # creates tables without a migration history (fast for new DBs)
# or: npx prisma migrate dev --name init
npm run db:seed             # seeds 3 warehouses, 4 products, 9 stock entries
```

### 4. Start dev server

```bash
npm run dev
# → http://localhost:3000
```

---

## How the concurrency guarantee works

This is the core of the exercise. The problem: two requests arrive simultaneously for the last unit of a SKU. Exactly one must succeed.

### Layer 1 — Redis distributed lock (fast rejection)

When a `POST /api/reservations` request arrives, the server attempts to acquire a Redis lock keyed on `lock:stock:<stockId>` using a `SET … NX PX 5000` command (atomic, expires in 5 s). 

- If the lock is acquired, the request proceeds.
- If it is **not** acquired and Redis is reachable, we return `409` immediately — no DB round-trip.
- This keeps throughput high under contention.

### Layer 2 — Postgres row-level lock (`SELECT … FOR UPDATE`)

Inside a Postgres transaction, we issue:

```sql
SELECT id, total, reserved FROM "Stock" WHERE id = $1 FOR UPDATE
```

This locks the stock row at the DB level. Even if Redis is unavailable and two requests reach this point simultaneously, exactly one will hold the lock; the other will wait and then re-read the (now-decremented) value, fail the availability check, and return `409`.

No TOCTOU window exists: the check (`available >= quantity`) and the update (`reserved += quantity`) are inside the same transaction.

### Why both layers?

- Redis alone: Redis can fail; you'd have no safety net.
- Postgres alone: every concurrent request queues at the DB; Redis lets us reject fast at the edge.
- Together: fast rejection in the common case, correct behaviour even when Redis is down.

---

## Reservation expiry

Reservations have an `expiresAt` timestamp. Stale reservations must be released so the units return to available stock. Two mechanisms run in parallel:

### 1. Vercel Cron (primary — production)

`vercel.json` schedules `GET /api/cron/expire-reservations` to run every minute. The endpoint:

1. Finds all `PENDING` reservations where `expiresAt < now`.
2. For each one, opens a transaction: decrement `reserved` on the stock row and set `status = RELEASED`.

The endpoint is protected by a `Bearer <CRON_SECRET>` header. Vercel injects this automatically when calling cron routes.

### 2. Lazy cleanup on read (belt-and-suspenders)

Every `GET /api/products` call also runs `expireStaleReservations()`. This means even if the cron job is delayed or misconfigured, the UI will never show stale reserved counts to shoppers browsing the catalogue.

### Trade-off

A background worker (e.g. a long-lived process with `setInterval`) would give sub-second expiry, but Vercel's serverless model doesn't support long-lived processes. The 1-minute cron + lazy cleanup on reads is the right trade-off for this platform. With a dedicated worker host (e.g. Railway) you could drop the granularity to seconds.

---

## Idempotency (bonus)

`POST /api/reservations` supports an optional `Idempotency-Key` header.

### Implementation

1. **Redis (fast path)**: On every request with an `Idempotency-Key`, we look up `idem:<key>` in Redis. If found, we return the cached `{statusCode, body}` immediately without touching Postgres.

2. **Postgres (durable fallback)**: We also write to the `IdempotencyRecord` table. On Redis restart or eviction, the DB serves as the source of truth.

3. **Write timing**: We write the idempotency record *after* the reservation is created (or fails). This means a request that crashes mid-flight is not idempotent — the client would retry and get a fresh attempt. This is the correct behaviour: we only cache completed outcomes.

4. **TTL**: Redis records expire after 24 h. The Postgres records are permanent (you'd add a cleanup job in production).

---

## Trade-offs & things I'd do differently with more time

### What I'd add

- **`GET /api/reservations/:id` polling on the checkout page** — instead of a page refresh the client could long-poll or use Server-Sent Events to detect expiry without the countdown race on slow networks.
- **Quantity > 1 in the UI** — the API supports arbitrary quantities but the UI hard-codes `quantity: 1`.
- **Authentication** — reservations currently aren't tied to a user session. In production you'd link them to a user ID and prevent one user from holding all stock.
- **Optimistic UI on the product listing** — after reserving, decrement the counter client-side immediately rather than waiting for a re-fetch.
- **Idempotency key rotation advice** — document that clients should generate a UUID per checkout attempt, not per session.
- **Dead-letter handling** — if `expireStaleReservations` fails for a specific row, it silently skips; a real system would alert.

### Deliberate simplifications

- **SQLite not used** — the spec required a hosted Postgres; I used Neon/Supabase.
- **No auth middleware** — out of scope for this exercise.
- **`prisma db push` for local dev** — in a real codebase I'd use `migrate dev` with a proper migration history.
- **Single unit per reservation** — the schema and service support N units; the frontend always sends 1.
