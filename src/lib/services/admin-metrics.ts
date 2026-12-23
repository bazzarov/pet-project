import { sql } from "drizzle-orm";
import { getDb } from "@/db";
import { getOptionalPostHogConfig } from "@/lib/env";

export interface PlatformAdminMetrics {
  databaseConnected: boolean;
  dbLatencyMs: number | null;
  telemetry: {
    posthogConfigured: boolean;
    sentryConfigured: boolean;
    supabaseConfigured: boolean;
  };
  totals: {
    workspaces: number;
    demoWorkspaces: number;
    realWorkspaces: number;
    activeApiKeys: number;
    contacts: number;
    leads: number;
    openLeads: number;
    wonLeads: number;
    lostLeads: number;
    wonRevenueMinor: number;
    totalSpendMinor: number;
    touchpoints: number;
    importJobs: number;
  };
  touchpointsBySource: Array<{
    source_type: string;
    count: number;
  }>;
  topChannels: Array<{
    utm_source: string;
    touchpoints_count: number;
    leads_count: number;
  }>;
  monthlyLeads: Array<{
    month: string;
    leads_count: number;
    won_count: number;
  }>;
}

/**
 * Collects aggregated, strictly non-PII platform metrics for /admin/metrics.
 */
export async function getPlatformAdminMetrics(): Promise<PlatformAdminMetrics> {
  const telemetry = {
    posthogConfigured: Boolean(getOptionalPostHogConfig()),
    sentryConfigured: Boolean(process.env.NEXT_PUBLIC_SENTRY_DSN),
    supabaseConfigured: Boolean(
      process.env.NEXT_PUBLIC_SUPABASE_URL && process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
    ),
  };

  if (!process.env.DATABASE_URL || !process.env.SUPABASE_SERVICE_ROLE_KEY) {
    return {
      databaseConnected: false,
      dbLatencyMs: null,
      telemetry,
      totals: {
        workspaces: 0,
        demoWorkspaces: 0,
        realWorkspaces: 0,
        activeApiKeys: 0,
        contacts: 0,
        leads: 0,
        openLeads: 0,
        wonLeads: 0,
        lostLeads: 0,
        wonRevenueMinor: 0,
        totalSpendMinor: 0,
        touchpoints: 0,
        importJobs: 0,
      },
      touchpointsBySource: [],
      topChannels: [],
      monthlyLeads: [],
    };
  }

  try {
    const db = getDb();
    const start = performance.now();
    await db.execute(sql`SELECT 1`);
    const dbLatencyMs = Math.round(performance.now() - start);

    const [wsCounts] = await db.execute<{
      total: number;
      demo: number;
      real: number;
    }>(sql`
      SELECT
        COUNT(*)::int AS total,
        COUNT(*) FILTER (WHERE is_demo = true)::int AS demo,
        COUNT(*) FILTER (WHERE is_demo = false)::int AS real
      FROM public.workspaces
    `);

    const [keyCounts] = await db.execute<{ active_keys: number }>(sql`
      SELECT COUNT(*) FILTER (WHERE revoked_at IS NULL)::int AS active_keys
      FROM public.api_keys
    `);

    const [contactCounts] = await db.execute<{ total: number }>(sql`
      SELECT COUNT(*)::int AS total FROM public.contacts
    `);

    const [leadCounts] = await db.execute<{
      total: number;
      open_count: number;
      won_count: number;
      lost_count: number;
      won_revenue_minor: string | number;
    }>(sql`
      SELECT
        COUNT(l.id)::int AS total,
        COUNT(l.id) FILTER (WHERE ps.stage_type = 'open')::int AS open_count,
        COUNT(l.id) FILTER (WHERE ps.stage_type = 'won')::int AS won_count,
        COUNT(l.id) FILTER (WHERE ps.stage_type = 'lost')::int AS lost_count,
        COALESCE(SUM(l.amount_minor) FILTER (WHERE ps.stage_type = 'won'), 0)::bigint AS won_revenue_minor
      FROM public.leads l
      INNER JOIN public.pipeline_stages ps ON ps.id = l.stage_id
    `);

    const [spendCounts] = await db.execute<{ total_spend_minor: string | number }>(sql`
      SELECT COALESCE(SUM(spend_minor), 0)::bigint AS total_spend_minor
      FROM public.ad_spends
    `);

    const [tpCounts] = await db.execute<{ total: number }>(sql`
      SELECT COUNT(*)::int AS total FROM public.touchpoints
    `);

    const [importCounts] = await db.execute<{ total: number }>(sql`
      SELECT COUNT(*)::int AS total FROM public.import_jobs
    `);

    const tpBySource = await db.execute<{ source_type: string; count: number }>(sql`
      SELECT source_type::text AS source_type, COUNT(*)::int AS count
      FROM public.touchpoints
      GROUP BY source_type
      ORDER BY count DESC
    `);

    const topChannels = await db.execute<{
      utm_source: string;
      touchpoints_count: number;
      leads_count: number;
    }>(sql`
      SELECT
        COALESCE(NULLIF(utm_source, ''), 'direct') AS utm_source,
        COUNT(*)::int AS touchpoints_count,
        COUNT(DISTINCT lead_id)::int AS leads_count
      FROM public.touchpoints
      GROUP BY COALESCE(NULLIF(utm_source, ''), 'direct')
      ORDER BY touchpoints_count DESC
      LIMIT 8
    `);

    const monthlyLeads = await db.execute<{
      month: string;
      leads_count: number;
      won_count: number;
    }>(sql`
      SELECT
        TO_CHAR(DATE_TRUNC('month', l.created_at), 'YYYY-MM') AS month,
        COUNT(l.id)::int AS leads_count,
        COUNT(l.id) FILTER (WHERE ps.stage_type = 'won')::int AS won_count
      FROM public.leads l
      INNER JOIN public.pipeline_stages ps ON ps.id = l.stage_id
      GROUP BY DATE_TRUNC('month', l.created_at)
      ORDER BY month DESC
      LIMIT 6
    `);

    return {
      databaseConnected: true,
      dbLatencyMs,
      telemetry,
      totals: {
        workspaces: Number(wsCounts?.total ?? 0),
        demoWorkspaces: Number(wsCounts?.demo ?? 0),
        realWorkspaces: Number(wsCounts?.real ?? 0),
        activeApiKeys: Number(keyCounts?.active_keys ?? 0),
        contacts: Number(contactCounts?.total ?? 0),
        leads: Number(leadCounts?.total ?? 0),
        openLeads: Number(leadCounts?.open_count ?? 0),
        wonLeads: Number(leadCounts?.won_count ?? 0),
        lostLeads: Number(leadCounts?.lost_count ?? 0),
        wonRevenueMinor: Number(leadCounts?.won_revenue_minor ?? 0),
        totalSpendMinor: Number(spendCounts?.total_spend_minor ?? 0),
        touchpoints: Number(tpCounts?.total ?? 0),
        importJobs: Number(importCounts?.total ?? 0),
      },
      touchpointsBySource: tpBySource.map((r) => ({
        source_type: r.source_type,
        count: Number(r.count ?? 0),
      })),
      topChannels: topChannels.map((r) => ({
        utm_source: r.utm_source,
        touchpoints_count: Number(r.touchpoints_count ?? 0),
        leads_count: Number(r.leads_count ?? 0),
      })),
      monthlyLeads: monthlyLeads.map((r) => ({
        month: r.month,
        leads_count: Number(r.leads_count ?? 0),
        won_count: Number(r.won_count ?? 0),
      })),
    };
  } catch {
    return {
      databaseConnected: false,
      dbLatencyMs: null,
      telemetry,
      totals: {
        workspaces: 0,
        demoWorkspaces: 0,
        realWorkspaces: 0,
        activeApiKeys: 0,
        contacts: 0,
        leads: 0,
        openLeads: 0,
        wonLeads: 0,
        lostLeads: 0,
        wonRevenueMinor: 0,
        totalSpendMinor: 0,
        touchpoints: 0,
        importJobs: 0,
      },
      touchpointsBySource: [],
      topChannels: [],
      monthlyLeads: [],
    };
  }
}
