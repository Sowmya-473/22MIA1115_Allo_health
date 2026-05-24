import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Allo — Inventory & Reservations",
  description: "Multi-warehouse inventory with race-condition-free reservations",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body className="min-h-screen bg-background antialiased">
        <header className="border-b border-border bg-white/80 backdrop-blur-sm sticky top-0 z-50">
          <div className="max-w-6xl mx-auto px-6 h-14 flex items-center justify-between">
            <a href="/" className="flex items-center gap-2 group">
              <div className="w-7 h-7 bg-primary rounded-sm flex items-center justify-center">
                <span className="text-white font-bold text-xs" style={{ fontFamily: "Syne, sans-serif" }}>A</span>
              </div>
              <span className="font-semibold text-sm tracking-wide" style={{ fontFamily: "Syne, sans-serif" }}>
                allo
              </span>
            </a>
            <span className="text-xs text-muted-foreground">inventory platform</span>
          </div>
        </header>
        <main className="max-w-6xl mx-auto px-6 py-10">{children}</main>
      </body>
    </html>
  );
}
