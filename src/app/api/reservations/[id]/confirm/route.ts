import { NextRequest, NextResponse } from "next/server";
import { confirmReservation } from "@/lib/reservation-service";

export const dynamic = "force-dynamic";

export async function POST(
  _req: NextRequest,
  { params }: { params: { id: string } }
) {
  const result = await confirmReservation(params.id);

  if ("error" in result) {
    return NextResponse.json({ error: result.error }, { status: result.status });
  }

  return NextResponse.json(result);
}
