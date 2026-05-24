import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

async function main() {
  // Clear existing data
  await prisma.reservation.deleteMany();
  await prisma.idempotencyRecord.deleteMany();
  await prisma.stock.deleteMany();
  await prisma.product.deleteMany();
  await prisma.warehouse.deleteMany();

  // Warehouses
  const [wh1, wh2, wh3] = await Promise.all([
    prisma.warehouse.create({ data: { name: "Mumbai Central", location: "Mumbai, MH" } }),
    prisma.warehouse.create({ data: { name: "Delhi North", location: "Delhi, DL" } }),
    prisma.warehouse.create({ data: { name: "Bengaluru South", location: "Bengaluru, KA" } }),
  ]);

  // Products
  const [p1, p2, p3, p4] = await Promise.all([
    prisma.product.create({
      data: {
        name: "Arc Flash Mechanical Keyboard",
        description: "Tactile 65% layout, POM plate, lubed Gateron yellows",
        imageUrl: "https://images.unsplash.com/photo-1587829741301-dc798b83add3?w=600",
        price: 8499,
      },
    }),
    prisma.product.create({
      data: {
        name: "Studio Monitor Headphones",
        description: "40mm dynamic drivers, 250Ω impedance, open-back design",
        imageUrl: "https://images.unsplash.com/photo-1505740420928-5e560c06d30e?w=600",
        price: 12999,
      },
    }),
    prisma.product.create({
      data: {
        name: "Compact Mirrorless Camera",
        description: "26MP APS-C sensor, 4K30, dual UHS-II SD slots",
        imageUrl: "https://images.unsplash.com/photo-1516035069371-29a1b244cc32?w=600",
        price: 74999,
      },
    }),
    prisma.product.create({
      data: {
        name: "Ergonomic Mesh Chair",
        description: "Lumbar support, adjustable armrests, breathable 4D mesh",
        imageUrl: "https://images.unsplash.com/photo-1589884629108-3558a966ba54?w=600",
        price: 24999,
      },
    }),
  ]);

  // Stock — deliberately low on some to make the concurrency interesting
  const stockData = [
    { productId: p1.id, warehouseId: wh1.id, total: 5 },
    { productId: p1.id, warehouseId: wh2.id, total: 2 },
    { productId: p1.id, warehouseId: wh3.id, total: 8 },
    { productId: p2.id, warehouseId: wh1.id, total: 1 },  // tight stock
    { productId: p2.id, warehouseId: wh2.id, total: 3 },
    { productId: p3.id, warehouseId: wh1.id, total: 1 },  // tight stock
    { productId: p3.id, warehouseId: wh3.id, total: 2 },
    { productId: p4.id, warehouseId: wh2.id, total: 10 },
    { productId: p4.id, warehouseId: wh3.id, total: 4 },
  ];

  await prisma.stock.createMany({ data: stockData });

  console.log("✅ Seed complete");
  console.log(`   ${3} warehouses, ${4} products, ${stockData.length} stock entries`);
}

main()
  .catch((e) => { console.error(e); process.exit(1); })
  .finally(() => prisma.$disconnect());
