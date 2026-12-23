import { sql } from "drizzle-orm";
import { NextRequest, NextResponse } from "next/server";
import { getDb } from "@/db";

export async function GET(request: NextRequest) {
  const deep = request.nextUrl.searchParams.get("deep") === "1";

  if (!deep) {
    return NextResponse.json({
      status: "ok",
      service: "leadpulse",
      timestamp: new Date().toISOString(),
    });
  }

  let database: "ok" | "unconfigured" | "error" = "unconfigured";
  let latencyMs: number | null = null;

  if (process.env.DATABASE_URL && process.env.SUPABASE_SERVICE_ROLE_KEY) {
    const start = performance.now();
    try {
      const db = getDb();
      await db.execute(sql`SELECT 1`);
      database = "ok";
      latencyMs = Math.round(performance.now() - start);
    } catch {
      database = "error";
    }
  }

  const statusCode = database === "error" ? 503 : 200;

  return NextResponse.json(
    {
      status: database === "error" ? "degraded" : "ok",
      service: "leadpulse",
      database,
      latency_ms: latencyMs,
      timestamp: new Date().toISOString(),
    },
    { status: statusCode },
  );
}
