"use client";

import { useEffect, useState } from "react";
import { formatCountdown } from "@/lib/utils";

interface CountdownTimerProps {
  expiresAt: string; // ISO string
  onExpire?: () => void;
  totalSeconds?: number; // for the ring progress; default 600
}

export function CountdownTimer({ expiresAt, onExpire, totalSeconds = 600 }: CountdownTimerProps) {
  const [msLeft, setMsLeft] = useState(() => new Date(expiresAt).getTime() - Date.now());

  useEffect(() => {
    const interval = setInterval(() => {
      const remaining = new Date(expiresAt).getTime() - Date.now();
      setMsLeft(remaining);
      if (remaining <= 0) {
        clearInterval(interval);
        onExpire?.();
      }
    }, 500);
    return () => clearInterval(interval);
  }, [expiresAt, onExpire]);

  const clampedMs = Math.max(0, msLeft);
  const secondsLeft = clampedMs / 1000;
  const fraction = Math.max(0, Math.min(1, secondsLeft / totalSeconds));

  const size = 96;
  const strokeWidth = 6;
  const r = (size - strokeWidth) / 2;
  const circumference = 2 * Math.PI * r;
  const dashoffset = circumference * (1 - fraction);

  const isLow = secondsLeft < 60;
  const color = isLow ? "#ef4444" : "#f97316";

  return (
    <div className="flex flex-col items-center gap-1">
      <div className="relative" style={{ width: size, height: size }}>
        {/* Background ring */}
        <svg width={size} height={size} className="rotate-[-90deg]">
          <circle
            cx={size / 2}
            cy={size / 2}
            r={r}
            fill="none"
            stroke="#e5e7eb"
            strokeWidth={strokeWidth}
          />
          <circle
            className="countdown-ring"
            cx={size / 2}
            cy={size / 2}
            r={r}
            fill="none"
            stroke={color}
            strokeWidth={strokeWidth}
            strokeLinecap="round"
            strokeDasharray={circumference}
            strokeDashoffset={dashoffset}
          />
        </svg>
        {/* Center text */}
        <div className="absolute inset-0 flex flex-col items-center justify-center">
          <span
            className="text-xl font-bold tabular-nums"
            style={{ fontFamily: "DM Mono, monospace", color }}
          >
            {formatCountdown(clampedMs)}
          </span>
        </div>
      </div>
      <span className="text-xs text-muted-foreground">time remaining</span>
    </div>
  );
}
