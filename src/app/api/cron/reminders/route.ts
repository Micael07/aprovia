import { NextResponse } from "next/server";
import { originOf } from "@/server/http";
import { runAutoReminders } from "@/server/service";

// Agende uma chamada diária (ex.: Vercel Cron / cron-job.org) com: Authorization: Bearer $CRON_SECRET
export async function GET(req: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || req.headers.get("authorization") !== `Bearer ${secret}`) return NextResponse.json({ error: "Não autorizado" }, { status: 401 });
  return NextResponse.json(await runAutoReminders(originOf(req)));
}
