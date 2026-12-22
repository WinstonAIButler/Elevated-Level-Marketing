import { sendTeamDigest } from "@/lib/team-queue";

export const maxDuration = 60;

// Daily: email Elevated's team what is waiting in the Owners Hub queue.
export async function GET(req: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || req.headers.get("authorization") !== `Bearer ${secret}`) return new Response("Unauthorized", { status: 401 });
  return Response.json(await sendTeamDigest());
}
