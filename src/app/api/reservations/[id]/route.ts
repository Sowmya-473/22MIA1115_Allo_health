import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import type { ReservationResponse } from "@/lib/schemas";

export const dynamic = "force-dynamic";

export async function GET(
  _req: NextRequest,
  { params }: { params: { id: string } }
) {
  const r = await prisma.reservation.findUnique({
    where: { id: params.id },
    include: { stock: { include: { product: true, warehouse: true } } },
  });

  if (!r) {
    return NextResponse.json({ error: "Reservation not found" }, { status: 404 });
  }

  const reservation: ReservationResponse = {
    id: r.id,
    status: r.status as ReservationResponse["status"],
    quantity: r.quantity,
    expiresAt: r.expiresAt.toISOString(),
    createdAt: r.createdAt.toISOString(),
    product: r.stock.product,
    warehouse: r.stock.warehouse,
  };

  return NextResponse.json({ reservation });
}
