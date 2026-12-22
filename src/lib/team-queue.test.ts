import { describe, expect, it } from "vitest";
import { digestText, hoursWaiting, isOverdue } from "./team-queue";

const now = new Date("2026-12-22T12:00:00Z");
const hoursAgo = (h: number) => new Date(now.getTime() - h * 3_600_000);

describe("team queue digest", () => {
  it("returns null when nothing is waiting", () => {
    expect(digestText([], 0, now)).toBeNull();
  });

  it("counts overdue items and lists each one", () => {
    const text = digestText(
      [
        { business: "Emmy's Coffee", title: "TikTok ad", status: "NEEDS_TEAM", since: hoursAgo(30) },
        { business: "Jax", title: "LinkedIn post", status: "FAILED", since: hoursAgo(2), error: "token expired" },
      ],
      1,
      now,
    )!;
    expect(text).toContain("2 items (1 waiting over 24h), 1 account waiting on access");
    expect(text).toContain("[Needs team] Emmy's Coffee: TikTok ad (30h)");
    expect(text).toContain("[FAILED] Jax: LinkedIn post (2h)");
    expect(text).toContain("token expired");
  });

  it("measures waiting time in whole hours", () => {
    expect(hoursWaiting(hoursAgo(23.9), now)).toBe(23);
    expect(isOverdue(hoursAgo(23.9), now)).toBe(false);
    expect(isOverdue(hoursAgo(24), now)).toBe(true);
  });
});
