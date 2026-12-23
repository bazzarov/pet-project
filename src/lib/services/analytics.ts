import { and, gte, lte, sql } from "drizzle-orm";
import { adSpends, getDb } from "@/db";

export interface AnalyticsSummary {
  leads_count: number;
  won_count: number;
  conversion_rate: number;
  revenue_minor: number;
  spend_minor: number;
  cpl_minor: number | null;
  cac_minor: number | null;
  romi_percent: number | null;
}

export interface ChannelAnalyticsRow extends AnalyticsSummary {
  utm_source: string;
  utm_campaign: string;
}

export interface WorkspaceAnalyticsResponse {
  attribution_model: "first" | "last";
  summary: AnalyticsSummary;
  by_channel: ChannelAnalyticsRow[];
}

function computeDerivedMetrics(
  leadsCount: number,
  wonCount: number,
  revenueMinor: number,
  spendMinor: number,
): AnalyticsSummary {
  const conversionRate =
    leadsCount > 0 ? Number((wonCount / leadsCount).toFixed(4)) : 0;
  const cplMinor =
    leadsCount > 0 ? Math.round(spendMinor / leadsCount) : null;
  const cacMinor =
    wonCount > 0 ? Math.round(spendMinor / wonCount) : null;
  const romiPercent =
    spendMinor > 0
      ? Number((((revenueMinor - spendMinor) / spendMinor) * 100).toFixed(1))
      : null;

  return {
    leads_count: leadsCount,
    won_count: wonCount,
    conversion_rate: conversionRate,
    revenue_minor: revenueMinor,
    spend_minor: spendMinor,
    cpl_minor: cplMinor,
    cac_minor: cacMinor,
    romi_percent: romiPercent,
  };
}

/**
 * Computes First-Touch or Last-Touch attribution metrics in PostgreSQL SQL
 * across leads, touchpoints, pipeline_stages, and ad_spends.
 */
export async function getWorkspaceAnalytics(params: {
  workspaceId: string;
  attribution: "first" | "last";
  from?: string;
  to?: string;
}): Promise<WorkspaceAnalyticsResponse> {
  const db = getDb();
  const { workspaceId, attribution, from, to } = params;

  const fromDate = from ? new Date(`${from}T00:00:00.000Z`) : null;
  const toDate = to ? new Date(`${to}T23:59:59.999Z`) : null;

  const orderClause = attribution === "first" ? sql`t.occurred_at ASC` : sql`t.occurred_at DESC`;

  const dateFilters = [];
  if (fromDate) {
    dateFilters.push(sql`l.created_at >= ${fromDate}`);
  }
  if (toDate) {
    dateFilters.push(sql`l.created_at <= ${toDate}`);
  }
  const dateFilterSql =
    dateFilters.length > 0 ? sql`AND ${sql.join(dateFilters, sql` AND `)}` : sql``;

  const attributedRows = await db.execute<{
    utm_source: string;
    utm_campaign: string;
    leads_count: number;
    won_count: number;
    revenue_minor: string | number;
  }>(sql`
    WITH ranked_touchpoints AS (
      SELECT
        t.lead_id,
        COALESCE(NULLIF(t.utm_source, ''), 'direct') AS utm_source,
        COALESCE(t.utm_campaign, '') AS utm_campaign,
        ROW_NUMBER() OVER (PARTITION BY t.lead_id ORDER BY ${orderClause}) AS rn
      FROM public.touchpoints t
      WHERE t.workspace_id = ${workspaceId}
    )
    SELECT
      COALESCE(rt.utm_source, 'direct') AS utm_source,
      COALESCE(rt.utm_campaign, '') AS utm_campaign,
      COUNT(l.id)::int AS leads_count,
      COUNT(l.id) FILTER (WHERE ps.stage_type = 'won')::int AS won_count,
      COALESCE(SUM(l.amount_minor) FILTER (WHERE ps.stage_type = 'won'), 0)::bigint AS revenue_minor
    FROM public.leads l
    INNER JOIN public.pipeline_stages ps ON ps.id = l.stage_id
    LEFT JOIN ranked_touchpoints rt ON rt.lead_id = l.id AND rt.rn = 1
    WHERE l.workspace_id = ${workspaceId}
      ${dateFilterSql}
    GROUP BY COALESCE(rt.utm_source, 'direct'), COALESCE(rt.utm_campaign, '')
    ORDER BY revenue_minor DESC, leads_count DESC
  `);

  const spendConditions = [sql`${adSpends.workspaceId} = ${workspaceId}`];
  if (from) {
    spendConditions.push(gte(adSpends.periodMonth, `${from.slice(0, 7)}-01`));
  }
  if (to) {
    spendConditions.push(lte(adSpends.periodMonth, `${to.slice(0, 7)}-01`));
  }

  const spendRows = await db
    .select({
      utmSource: adSpends.utmSource,
      utmCampaign: adSpends.utmCampaign,
      spendMinor: sql<string>`COALESCE(SUM(${adSpends.spendMinor}), 0)`,
    })
    .from(adSpends)
    .where(and(...spendConditions))
    .groupBy(adSpends.utmSource, adSpends.utmCampaign);

  const channelMap = new Map<
    string,
    {
      utm_source: string;
      utm_campaign: string;
      leads_count: number;
      won_count: number;
      revenue_minor: number;
      spend_minor: number;
    }
  >();

  for (const row of attributedRows) {
    const key = `${row.utm_source}::${row.utm_campaign}`;
    channelMap.set(key, {
      utm_source: row.utm_source,
      utm_campaign: row.utm_campaign,
      leads_count: Number(row.leads_count ?? 0),
      won_count: Number(row.won_count ?? 0),
      revenue_minor: Number(row.revenue_minor ?? 0),
      spend_minor: 0,
    });
  }

  for (const spend of spendRows) {
    const key = `${spend.utmSource}::${spend.utmCampaign}`;
    const existing = channelMap.get(key);
    const spendMinor = Number(spend.spendMinor ?? 0);
    if (existing) {
      existing.spend_minor += spendMinor;
    } else {
      channelMap.set(key, {
        utm_source: spend.utmSource,
        utm_campaign: spend.utmCampaign,
        leads_count: 0,
        won_count: 0,
        revenue_minor: 0,
        spend_minor: spendMinor,
      });
    }
  }

  let totalLeads = 0;
  let totalWon = 0;
  let totalRevenue = 0;
  let totalSpend = 0;

  const byChannel: ChannelAnalyticsRow[] = [];

  for (const entry of channelMap.values()) {
    totalLeads += entry.leads_count;
    totalWon += entry.won_count;
    totalRevenue += entry.revenue_minor;
    totalSpend += entry.spend_minor;

    byChannel.push({
      utm_source: entry.utm_source,
      utm_campaign: entry.utm_campaign,
      ...computeDerivedMetrics(
        entry.leads_count,
        entry.won_count,
        entry.revenue_minor,
        entry.spend_minor,
      ),
    });
  }

  byChannel.sort((a, b) => b.revenue_minor - a.revenue_minor || b.leads_count - a.leads_count);

  return {
    attribution_model: attribution,
    summary: computeDerivedMetrics(totalLeads, totalWon, totalRevenue, totalSpend),
    by_channel: byChannel,
  };
}
