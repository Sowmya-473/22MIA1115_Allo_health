/**
 * reservation-service.ts
 *
 * All write operations go through this module. The concurrency guarantee:
 *
 * 1. For every reserve operation we try to acquire a Redis distributed lock
 *    keyed on `stock:<stockId>`.  The lock has a 5-second TTL so it expires
 *    even if the process crashes mid-flight.
 *
 * 2. Inside the lock we use a Postgres transaction with
 *    `SELECT … FOR UPDATE` on the stock row.  This is the *real* safety net:
 *    if Redis is unavailable the DB-level row lock still prevents concurrent
 *    modifications, it just means two requests can queue at the DB rather
 *    than being rejected fast at Redis.
 *
 * 3. After acquiring the lock (or skipping if Redis is down) we re-read the
 *    available units inside the transaction, check sufficiency, and update
 *    atomically.  No TOCTOU window exists.
 *
 * Expiry strategy (see README): a Vercel Cron job hits
 * /api/cron/expire-reservations every minute.  As a belt-and-suspenders
 * measure, lazy cleanup also runs on every GET /api/products read.
 */

import { prisma } from "./prisma";
import { acquireLock } from "./redis";
import type { ReservationResponse } from "./schemas";
import { Prisma } from "@prisma/client";

const TTL_SECONDS = parseInt(process.env.RESERVATION_TTL_SECONDS ?? "600", 10);

function formatReservation(r: {
  id: string;
  status: string;
  quantity: number;
  expiresAt: Date;
  createdAt: Date;
  stock: {
    product: { id: string; name: string; price: number; imageUrl: string | null };
    warehouse: { id: string; name: string; location: string };
  };
}): ReservationResponse {
  return {
    id: r.id,
    status: r.status as ReservationResponse["status"],
    quantity: r.quantity,
    expiresAt: r.expiresAt.toISOString(),
    createdAt: r.createdAt.toISOString(),
    product: r.stock.product,
    warehouse: r.stock.warehouse,
  };
}

// ---------------------------------------------------------------------------
// Create reservation
// ---------------------------------------------------------------------------
export async function createReservation(
  productId: string,
  warehouseId: string,
  quantity: number,
  idempotencyKey?: string
): Promise<{ reservation: ReservationResponse } | { error: string; status: number }> {
  // Find the stock row first (needed for the lock key before the transaction)
  const stockRow = await prisma.stock.findUnique({
    where: { productId_warehouseId: { productId, warehouseId } },
  });
  if (!stockRow) {
    return { error: "No stock entry for this product/warehouse combination", status: 404 };
  }

  // Try Redis lock — fall back to DB-only if Redis is unavailable
  const unlock = await acquireLock(`stock:${stockRow.id}`, 5000);
  // Note: if unlock is null it means either Redis is down (we proceed with
  // DB-only locking) or another process holds the lock (we return 409).
  // We distinguish by checking whether Redis is configured at all.
  if (unlock === null && process.env.REDIS_URL) {
    // Redis IS configured but lock wasn't acquired — another request has it
    return { error: "Could not acquire reservation lock — please retry", status: 409 };
  }

  try {
    const reservation = await prisma.$transaction(async (tx) => {
      // Row-level lock inside the transaction
      const stock = await tx.$queryRaw<{ id: string; total: number; reserved: number }[]>`
        SELECT id, total, reserved
        FROM "Stock"
        WHERE id = ${stockRow.id}
        FOR UPDATE
      `;

      if (!stock.length) throw new Error("STOCK_NOT_FOUND");
      const s = stock[0];
      const available = s.total - s.reserved;

      if (available < quantity) {
        throw new Error("INSUFFICIENT_STOCK");
      }

      const expiresAt = new Date(Date.now() + TTL_SECONDS * 1000);

      // Increment reserved count
      await tx.stock.update({
        where: { id: s.id },
        data: { reserved: { increment: quantity } },
      });

      // Create reservation record
      const created = await tx.reservation.create({
        data: {
          stockId: s.id,
          quantity,
          expiresAt,
          status: "PENDING",
          ...(idempotencyKey ? { idempotencyKey } : {}),
        },
        include: {
          stock: {
            include: { product: true, warehouse: true },
          },
        },
      });

      return created;
    }, {
      isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted,
      timeout: 10000,
    });

    return { reservation: formatReservation(reservation) };
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    if (msg === "INSUFFICIENT_STOCK") {
      return { error: "Not enough stock available", status: 409 };
    }
    if (msg === "STOCK_NOT_FOUND") {
      return { error: "Stock row not found", status: 404 };
    }
    console.error("[createReservation] unexpected error:", err);
    return { error: "Internal server error", status: 500 };
  } finally {
    if (unlock) await unlock();
  }
}

// ---------------------------------------------------------------------------
// Confirm reservation
// ---------------------------------------------------------------------------
export async function confirmReservation(
  id: string
): Promise<{ reservation: ReservationResponse } | { error: string; status: number }> {
  try {
    const reservation = await prisma.$transaction(async (tx) => {
      const existing = await tx.reservation.findUnique({
        where: { id },
        include: { stock: { include: { product: true, warehouse: true } } },
      });

      if (!existing) throw new Error("NOT_FOUND");
      if (existing.status === "CONFIRMED") return existing; // idempotent
      if (existing.status === "RELEASED") throw new Error("ALREADY_RELEASED");
      if (existing.expiresAt < new Date()) throw new Error("EXPIRED");

      // Decrement reserved, leave total unchanged (unit is now sold)
      await tx.stock.update({
        where: { id: existing.stockId },
        data: {
          reserved: { decrement: existing.quantity },
          total: { decrement: existing.quantity },
        },
      });

      return tx.reservation.update({
        where: { id },
        data: { status: "CONFIRMED" },
        include: { stock: { include: { product: true, warehouse: true } } },
      });
    });

    return { reservation: formatReservation(reservation) };
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    if (msg === "NOT_FOUND") return { error: "Reservation not found", status: 404 };
    if (msg === "EXPIRED") return { error: "Reservation has expired", status: 410 };
    if (msg === "ALREADY_RELEASED") return { error: "Reservation was already released", status: 410 };
    console.error("[confirmReservation]", err);
    return { error: "Internal server error", status: 500 };
  }
}

// ---------------------------------------------------------------------------
// Release reservation
// ---------------------------------------------------------------------------
export async function releaseReservation(
  id: string
): Promise<{ reservation: ReservationResponse } | { error: string; status: number }> {
  try {
    const reservation = await prisma.$transaction(async (tx) => {
      const existing = await tx.reservation.findUnique({
        where: { id },
        include: { stock: { include: { product: true, warehouse: true } } },
      });

      if (!existing) throw new Error("NOT_FOUND");
      if (existing.status === "RELEASED") return existing; // idempotent
      if (existing.status === "CONFIRMED") throw new Error("ALREADY_CONFIRMED");

      await tx.stock.update({
        where: { id: existing.stockId },
        data: { reserved: { decrement: existing.quantity } },
      });

      return tx.reservation.update({
        where: { id },
        data: { status: "RELEASED" },
        include: { stock: { include: { product: true, warehouse: true } } },
      });
    });

    return { reservation: formatReservation(reservation) };
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    if (msg === "NOT_FOUND") return { error: "Reservation not found", status: 404 };
    if (msg === "ALREADY_CONFIRMED") return { error: "Cannot release a confirmed reservation", status: 409 };
    console.error("[releaseReservation]", err);
    return { error: "Internal server error", status: 500 };
  }
}

// ---------------------------------------------------------------------------
// Expire stale reservations (called by cron + lazy cleanup)
// ---------------------------------------------------------------------------
export async function expireStaleReservations(): Promise<number> {
  const stale = await prisma.reservation.findMany({
    where: {
      status: "PENDING",
      expiresAt: { lt: new Date() },
    },
  });

  if (!stale.length) return 0;

  let count = 0;
  for (const r of stale) {
    try {
      await prisma.$transaction(async (tx) => {
        const current = await tx.reservation.findUnique({ where: { id: r.id } });
        if (!current || current.status !== "PENDING") return;

        await tx.stock.update({
          where: { id: current.stockId },
          data: { reserved: { decrement: current.quantity } },
        });
        await tx.reservation.update({
          where: { id: current.id },
          data: { status: "RELEASED" },
        });
      });
      count++;
    } catch (err) {
      console.error("[expireStaleReservations] failed for", r.id, err);
    }
  }

  return count;
}
