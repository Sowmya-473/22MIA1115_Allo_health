"use client";

import { useEffect, useState, useCallback } from "react";
import { useRouter } from "next/navigation";
import Image from "next/image";
import type { ReservationResponse } from "@/lib/schemas";
import { CountdownTimer } from "@/app/components/CountdownTimer";
import { Button, Badge, Card } from "@/app/components/ui";
import { formatPrice } from "@/lib/utils";

type State =
  | { phase: "loading" }
  | { phase: "error"; message: string }
  | { phase: "active"; reservation: ReservationResponse }
  | { phase: "confirmed"; reservation: ReservationResponse }
  | { phase: "released"; reservation: ReservationResponse }
  | { phase: "expired" };

export default function CheckoutPage({ params }: { params: { id: string } }) {
  const router = useRouter();
  const [state, setState] = useState<State>({ phase: "loading" });
  const [actionLoading, setActionLoading] = useState<"confirm" | "cancel" | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const load = useCallback(async () => {
    // We don't have a GET /reservations/:id endpoint — derive state from the
    // reservation object we already have (stored via router state isn't
    // reliable across refreshes) so we re-fetch from the POST response that
    // created us or expose a minimal read endpoint.
    // 
    // For simplicity, we add a lightweight GET endpoint here.
    try {
      const res = await fetch(`/api/reservations/${params.id}`);
      if (!res.ok) {
        const d = await res.json().catch(() => ({}));
        setState({ phase: "error", message: d.error ?? `HTTP ${res.status}` });
        return;
      }
      const data = await res.json();
      const r: ReservationResponse = data.reservation;

      if (r.status === "CONFIRMED") { setState({ phase: "confirmed", reservation: r }); return; }
      if (r.status === "RELEASED") { setState({ phase: "released", reservation: r }); return; }

      // Check if already expired client-side
      if (new Date(r.expiresAt) < new Date()) {
        setState({ phase: "expired" });
        return;
      }

      setState({ phase: "active", reservation: r });
    } catch (e) {
      setState({ phase: "error", message: e instanceof Error ? e.message : "Failed to load" });
    }
  }, [params.id]);

  useEffect(() => { load(); }, [load]);

  async function handleConfirm() {
    setActionError(null);
    setActionLoading("confirm");
    try {
      const res = await fetch(`/api/reservations/${params.id}/confirm`, { method: "POST" });
      const data = await res.json();
      if (!res.ok) {
        if (res.status === 410) { setState({ phase: "expired" }); return; }
        setActionError(data.error ?? `Error ${res.status}`);
        return;
      }
      setState({ phase: "confirmed", reservation: data.reservation });
    } catch {
      setActionError("Network error. Please try again.");
    } finally {
      setActionLoading(null);
    }
  }

  async function handleCancel() {
    setActionError(null);
    setActionLoading("cancel");
    try {
      const res = await fetch(`/api/reservations/${params.id}/release`, { method: "POST" });
      const data = await res.json();
      if (!res.ok) {
        setActionError(data.error ?? `Error ${res.status}`);
        return;
      }
      setState({ phase: "released", reservation: data.reservation });
    } catch {
      setActionError("Network error. Please try again.");
    } finally {
      setActionLoading(null);
    }
  }

  // ------------------------------------------------------------------ render
  if (state.phase === "loading") {
    return (
      <div className="flex justify-center py-24">
        <div className="w-8 h-8 border-2 border-primary border-t-transparent rounded-full animate-spin" />
      </div>
    );
  }

  if (state.phase === "error") {
    return (
      <Card className="max-w-md mx-auto p-8 text-center">
        <p className="text-red-600 font-medium">{state.message}</p>
        <Button variant="outline" size="sm" className="mt-4" onClick={() => router.push("/")}>
          Back to products
        </Button>
      </Card>
    );
  }

  if (state.phase === "expired") {
    return <TerminalState icon="⏱" title="Reservation Expired" body="This reservation timed out before payment was completed. The stock has been released." router={router} />;
  }

  if (state.phase === "released") {
    return <TerminalState icon="✗" title="Reservation Cancelled" body="Your reservation has been released and the stock is back in the pool." router={router} />;
  }

  if (state.phase === "confirmed") {
    return (
      <TerminalState icon="✓" title="Order Confirmed!" body={`Payment successful. Your order for ${state.reservation.product.name} from ${state.reservation.warehouse.name} is on its way.`} router={router} success />
    );
  }

  // Active reservation
  const { reservation } = state;

  return (
    <div className="max-w-xl mx-auto">
      <div className="mb-8">
        <h1 className="text-2xl font-bold tracking-tight">Complete your order</h1>
        <p className="text-muted-foreground text-sm mt-1">
          Your item is held. Complete payment before the timer runs out.
        </p>
      </div>

      <Card className="p-6 flex flex-col gap-6">
        {/* Product summary */}
        <div className="flex gap-4 items-start">
          <div className="relative w-20 h-20 rounded-lg overflow-hidden bg-muted shrink-0">
            {reservation.product.imageUrl ? (
              <Image src={reservation.product.imageUrl} alt={reservation.product.name} fill className="object-cover" sizes="80px" />
            ) : (
              <div className="w-full h-full flex items-center justify-center text-2xl">📦</div>
            )}
          </div>
          <div className="flex-1 min-w-0">
            <h2 className="font-semibold text-sm leading-snug" style={{ fontFamily: "Syne, sans-serif" }}>
              {reservation.product.name}
            </h2>
            <p className="text-xs text-muted-foreground mt-0.5">{reservation.warehouse.name} · {reservation.warehouse.location}</p>
            <p className="text-primary font-bold mt-1">{formatPrice(reservation.product.price)}</p>
          </div>
        </div>

        {/* Reservation meta */}
        <div className="border-t border-border pt-4 grid grid-cols-2 gap-3 text-xs">
          <div>
            <span className="text-muted-foreground block mb-0.5">Reservation ID</span>
            <code className="text-foreground break-all">{reservation.id}</code>
          </div>
          <div>
            <span className="text-muted-foreground block mb-0.5">Quantity</span>
            <span className="font-medium">{reservation.quantity}</span>
          </div>
          <div>
            <span className="text-muted-foreground block mb-0.5">Status</span>
            <Badge variant="warning">PENDING</Badge>
          </div>
        </div>

        {/* Countdown */}
        <div className="flex justify-center border-t border-border pt-4">
          <CountdownTimer
            expiresAt={reservation.expiresAt}
            totalSeconds={600}
            onExpire={() => setState({ phase: "expired" })}
          />
        </div>

        {/* Error message */}
        {actionError && (
          <div className="rounded-lg bg-red-50 border border-red-200 px-4 py-3 text-sm text-red-700">
            {actionError}
          </div>
        )}

        {/* Actions */}
        <div className="flex gap-3 border-t border-border pt-4">
          <Button
            variant="primary"
            size="lg"
            className="flex-1"
            loading={actionLoading === "confirm"}
            disabled={!!actionLoading}
            onClick={handleConfirm}
          >
            Confirm Purchase
          </Button>
          <Button
            variant="outline"
            size="lg"
            loading={actionLoading === "cancel"}
            disabled={!!actionLoading}
            onClick={handleCancel}
          >
            Cancel
          </Button>
        </div>
      </Card>
    </div>
  );
}

function TerminalState({
  icon, title, body, router, success = false
}: {
  icon: string; title: string; body: string; router: ReturnType<typeof useRouter>; success?: boolean;
}) {
  return (
    <Card className="max-w-md mx-auto p-10 text-center flex flex-col items-center gap-4">
      <div className={`w-16 h-16 rounded-full flex items-center justify-center text-2xl ${success ? "bg-green-100" : "bg-muted"}`}>
        {icon}
      </div>
      <div>
        <h2 className="text-xl font-bold" style={{ fontFamily: "Syne, sans-serif" }}>{title}</h2>
        <p className="text-sm text-muted-foreground mt-2 leading-relaxed">{body}</p>
      </div>
      <Button variant="outline" onClick={() => router.push("/")}>
        Back to products
      </Button>
    </Card>
  );
}
