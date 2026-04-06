import { type ClassValue, clsx } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export function timeAgo(iso: string): string {
  const seconds = Math.floor((Date.now() - new Date(iso).getTime()) / 1000);
  if (seconds < 60) return `${seconds}s ago`;
  if (seconds < 3600) return `${Math.floor(seconds / 60)}m ago`;
  if (seconds < 86400) return `${Math.floor(seconds / 3600)}h ago`;
  return `${Math.floor(seconds / 86400)}d ago`;
}

export function trustColor(score: number): string {
  if (score >= 0.7) return "text-verified";
  if (score >= 0.4) return "text-contested";
  return "text-destructive";
}

export function statusColor(status: string): string {
  const map: Record<string, string> = {
    verified: "bg-verified/20 text-verified",
    proposed: "bg-proposed/20 text-proposed",
    under_review: "bg-primary/20 text-primary",
    contested: "bg-contested/20 text-contested",
    refuted: "bg-destructive/20 text-destructive",
  };
  return map[status] ?? "bg-muted text-muted-foreground";
}
