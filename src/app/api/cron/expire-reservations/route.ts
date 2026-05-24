import { NextRequest, NextResponse } from "next/server";
import { expireStaleReservations } from "@/lib/reservation-service";

export const dynamic = "force-dynamic";

/**
 * Called by Vercel Cron (see vercel.json) every minute.
 * Protected by a shared secret to prevent public abuse.
 */
export async function GET(req: NextRequest) {
  const authHeader = req.headers.get("authorization");
  const expected = `Bearer ${process.env.CRON_SECRET}`;

  if (authHeader !== expected) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const count = await expireStaleReservations();
  return NextResponse.json({ expired: count, at: new Date().toISOString() });
}
