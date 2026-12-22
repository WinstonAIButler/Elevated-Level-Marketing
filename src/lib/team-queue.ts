// Team queue alerts: items a client approved that Elevated's team must finish by hand
// (NEEDS_TEAM), items that failed to publish (FAILED), and accounts linked by hand that
// still need access confirmed. A daily cron emails a digest so nothing sits unseen.
//
// Environment variables:
//   RESEND_API_KEY     turns the email on (https://resend.com). Without it the cron only reports counts.
//   TEAM_ALERT_EMAIL   who gets the digest (comma-separated); defaults to CONTACT_EMAIL
//   ALERT_FROM_EMAIL   sender, on a domain verified in Resend; default alerts@elevatedlevel.app
import { db } from "./db";
import { CONTACT_EMAIL, SITE_URL } from "./site";

/** Hours after which a queued item counts as overdue. */
export const OVERDUE_HOURS = 24;

export type QueueItem = { business: string; title: string; status: "NEEDS_TEAM" | "FAILED"; since: Date; error?: string | null };

export function hoursWaiting(since: Date, now = new Date()): number {
  return Math.max(0, Math.floor((now.getTime() - since.getTime()) / 3_600_000));
}

export function isOverdue(since: Date, now = new Date()): boolean {
  return hoursWaiting(since, now) >= OVERDUE_HOURS;
}

/** Plain-text digest. Returns null when there is nothing to report. */
export function digestText(items: QueueItem[], accessPending: number, now = new Date()): string | null {
  if (!items.length && !accessPending) return null;
  const overdue = items.filter((i) => isOverdue(i.since, now)).length;
  const lines = [
    `Team queue: ${items.length} item${items.length === 1 ? "" : "s"}${overdue ? ` (${overdue} waiting over ${OVERDUE_HOURS}h)` : ""}, ${accessPending} account${accessPending === 1 ? "" : "s"} waiting on access.`,
    "",
    ...items.map(
      (i) =>
        `- [${i.status === "FAILED" ? "FAILED" : "Needs team"}] ${i.business}: ${i.title} (${hoursWaiting(i.since, now)}h)${i.error ? `\n    ${i.error}` : ""}`,
    ),
    "",
    `Open the Owners Hub: ${SITE_URL}/hub#queue`,
  ];
  return lines.join("\n");
}

export function alertsEnabled(): boolean {
  return Boolean(process.env.RESEND_API_KEY);
}

export async function loadQueue() {
  const [rows, manual] = await Promise.all([
    db.publishItem.findMany({
      where: { status: { in: ["NEEDS_TEAM", "FAILED"] } },
      include: { business: { select: { name: true } } },
      orderBy: { createdAt: "asc" },
      take: 100,
    }),
    db.channelConnection.findMany({ where: { method: "manual", status: "linked" }, select: { extra: true } }),
  ]);
  const items: QueueItem[] = rows.map((r) => ({
    business: r.business.name,
    title: r.title,
    status: r.status as QueueItem["status"],
    since: r.decidedAt ?? r.createdAt,
    error: r.error,
  }));
  const accessPending = manual.filter((c) => {
    const x = c.extra as Record<string, unknown> | null;
    return !x?.accessGranted || !x?.accessConfirmedAt;
  }).length;
  return { items, accessPending };
}

/** Builds the digest and emails it when Resend is configured. */
export async function sendTeamDigest() {
  const { items, accessPending } = await loadQueue();
  const text = digestText(items, accessPending);
  const summary = { items: items.length, overdue: items.filter((i) => isOverdue(i.since)).length, accessPending };
  if (!text) return { ...summary, sent: false, reason: "nothing waiting" };
  if (!alertsEnabled()) return { ...summary, sent: false, reason: "email off (add RESEND_API_KEY)" };

  const to = (process.env.TEAM_ALERT_EMAIL || CONTACT_EMAIL).split(",").map((s) => s.trim()).filter(Boolean);
  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      from: process.env.ALERT_FROM_EMAIL || "Elevated Level Marketing <alerts@elevatedlevel.app>",
      to,
      subject: `Team queue: ${summary.items} waiting${summary.overdue ? `, ${summary.overdue} overdue` : ""}`,
      text,
    }),
  });
  if (!res.ok) return { ...summary, sent: false, reason: `email failed (${res.status})` };
  return { ...summary, sent: true };
}
