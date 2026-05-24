"use client";

import { useEffect, useState, useCallback } from "react";
import Image from "next/image";
import { useRouter } from "next/navigation";
import type { ProductWithStock } from "@/lib/schemas";
import { Button, Badge, Card } from "./components/ui";
import { formatPrice } from "@/lib/utils";

export default function HomePage() {
  const router = useRouter();
  const [products, setProducts] = useState<ProductWithStock[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // reservation state: { productId-warehouseId: 'loading' | 'done' | error msg }
  const [reserving, setReserving] = useState<Record<string, string>>({});

  const fetchProducts = useCallback(async () => {
    try {
      const res = await fetch("/api/products");
      if (!res.ok) throw new Error("Failed to load products");
      setProducts(await res.json());
    } catch (e) {
      setError(e instanceof Error ? e.message : "Unknown error");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { fetchProducts(); }, [fetchProducts]);

  async function handleReserve(productId: string, warehouseId: string) {
    const key = `${productId}-${warehouseId}`;
    setReserving((s) => ({ ...s, [key]: "loading" }));

    try {
      const res = await fetch("/api/reservations", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ productId, warehouseId, quantity: 1 }),
      });

      const data = await res.json();

      if (!res.ok) {
        const msg = data?.error ?? `Error ${res.status}`;
        setReserving((s) => ({ ...s, [key]: msg }));
        return;
      }

      setReserving((s) => ({ ...s, [key]: "done" }));
      router.push(`/checkout/${data.reservation.id}`);
    } catch {
      setReserving((s) => ({ ...s, [key]: "Network error" }));
    }
  }

  if (loading) {
    return (
      <div className="flex items-center justify-center py-24">
        <div className="flex flex-col items-center gap-3">
          <div className="w-8 h-8 border-2 border-primary border-t-transparent rounded-full animate-spin" />
          <span className="text-sm text-muted-foreground">Loading inventory…</span>
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="rounded-xl border border-red-200 bg-red-50 p-6 text-center">
        <p className="text-red-700 font-medium">{error}</p>
        <Button variant="outline" size="sm" className="mt-4" onClick={fetchProducts}>
          Retry
        </Button>
      </div>
    );
  }

  return (
    <div>
      <div className="mb-10">
        <h1 className="text-3xl font-bold tracking-tight">Products</h1>
        <p className="text-muted-foreground mt-1 text-sm">
          Live stock across all warehouses. Reservations hold for 10 minutes.
        </p>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-5">
        {products.map((product) => (
          <Card key={product.id} className="flex flex-col overflow-hidden group">
            {/* Product image */}
            <div className="relative h-44 bg-muted overflow-hidden">
              {product.imageUrl ? (
                <Image
                  src={product.imageUrl}
                  alt={product.name}
                  fill
                  className="object-cover transition-transform duration-500 group-hover:scale-105"
                  sizes="(max-width: 768px) 100vw, 300px"
                />
              ) : (
                <div className="w-full h-full flex items-center justify-center text-muted-foreground text-3xl">📦</div>
              )}
            </div>

            <div className="flex flex-col flex-1 p-4 gap-3">
              <div>
                <h2 className="font-semibold text-sm leading-snug line-clamp-2" style={{ fontFamily: "Syne, sans-serif" }}>
                  {product.name}
                </h2>
                <p className="text-xs text-muted-foreground mt-0.5 line-clamp-2">{product.description}</p>
              </div>

              <p className="text-lg font-bold text-primary">{formatPrice(product.price)}</p>

              {/* Stock per warehouse */}
              <div className="flex flex-col gap-1.5 border-t border-border pt-3">
                {product.stock.length === 0 ? (
                  <p className="text-xs text-muted-foreground">No stock information</p>
                ) : (
                  product.stock.map((s) => {
                    const key = `${product.id}-${s.warehouseId}`;
                    const state = reserving[key];
                    const isLoading = state === "loading";
                    const isError = state && state !== "loading" && state !== "done";

                    return (
                      <div key={s.warehouseId} className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <span className="text-xs text-muted-foreground truncate">{s.warehouseName}</span>
                          <StockBadge available={s.available} />
                        </div>

                        {s.available > 0 ? (
                          <div className="flex flex-col items-end gap-0.5">
                            <Button
                              size="sm"
                              variant="primary"
                              loading={isLoading}
                              onClick={() => handleReserve(product.id, s.warehouseId)}
                              className="text-xs h-7 px-2.5 shrink-0"
                            >
                              Reserve
                            </Button>
                            {isError && (
                              <span className="text-xs text-red-600 text-right max-w-[120px] leading-tight">
                                {state}
                              </span>
                            )}
                          </div>
                        ) : (
                          <Badge variant="error">Out of stock</Badge>
                        )}
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          </Card>
        ))}
      </div>

      {products.length === 0 && (
        <div className="text-center py-20 text-muted-foreground">
          No products found. Run <code className="text-xs bg-muted px-1 rounded">prisma db seed</code> to add demo data.
        </div>
      )}
    </div>
  );
}

function StockBadge({ available }: { available: number }) {
  if (available === 0) return null;
  if (available <= 2) return <Badge variant="warning">{available} left</Badge>;
  return <Badge variant="success">{available} avail.</Badge>;
}
