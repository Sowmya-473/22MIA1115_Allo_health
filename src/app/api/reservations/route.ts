import { NextRequest, NextResponse } from "next/server";
import { ReserveSchema } from "@/lib/schemas";
import { createReservation } from "@/lib/reservation-service";
import { getIdempotencyRecord, setIdempotencyRecord } from "@/lib/redis";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  const idempotencyKey = req.headers.get("Idempotency-Key") ?? undefined;

  // --- Idempotency check (Redis fast path) ---
  if (idempotencyKey) {
    const cached = await getIdempotencyRecord(idempotencyKey);
    if (cached) {
      return NextResponse.json(cached.body, { status: cached.statusCode });
    }

    // Fall back to DB check (covers Redis restarts)
    const dbRecord = await prisma.idempotencyRecord.findUnique({
      where: { key: idempotencyKey },
    });
    if (dbRecord) {
      return NextResponse.json(dbRecord.responseBody, { status: dbRecord.statusCode });
    }
  }

  // --- Parse + validate body ---
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const parsed = ReserveSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 });
  }

  const { productId, warehouseId, quantity } = parsed.data;

  // --- Business logic ---
  const result = await createReservation(productId, warehouseId, quantity, idempotencyKey);

  if ("error" in result) {
    const response = { error: result.error };
    if (idempotencyKey) {
      await persistIdempotency(idempotencyKey, result.status, response);
    }
    return NextResponse.json(response, { status: result.status });
  }

  if (idempotencyKey) {
    await persistIdempotency(idempotencyKey, 201, result);
  }

  return NextResponse.json(result, { status: 201 });
}

async function persistIdempotency(key: string, statusCode: number, body: unknown) {
  // Write to Redis (fast) and DB (durable) in parallel; ignore failures
  await Promise.allSettled([
    setIdempotencyRecord(key, statusCode, body),
    prisma.idempotencyRecord.upsert({
      where: { key },
      update: {},
      create: { key, responseBody: body as object, statusCode },
    }),
  ]);
}
