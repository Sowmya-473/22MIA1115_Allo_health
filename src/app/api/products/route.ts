import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { expireStaleReservations } from "@/lib/reservation-service";
import type { ProductWithStock } from "@/lib/schemas";

export const dynamic = "force-dynamic";

export async function GET() {
  // Lazy cleanup — cheap belt-and-suspenders alongside the cron
  await expireStaleReservations();

  const products = await prisma.product.findMany({
    include: {
      stock: {
        include: { warehouse: true },
      },
    },
    orderBy: { name: "asc" },
  });

  const result: ProductWithStock[] = products.map((p) => ({
    id: p.id,
    name: p.name,
    description: p.description,
    imageUrl: p.imageUrl,
    price: p.price,
    stock: p.stock.map((s) => ({
      warehouseId: s.warehouseId,
      warehouseName: s.warehouse.name,
      warehouseLocation: s.warehouse.location,
      total: s.total,
      reserved: s.reserved,
      available: Math.max(0, s.total - s.reserved),
    })),
  }));

  return NextResponse.json(result);
}
