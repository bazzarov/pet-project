import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mockGetUser = vi.fn();
const mockGetPlatformAdminMetrics = vi.fn();

vi.mock("@/lib/supabase/server", () => ({
  createSupabaseServerClient: vi.fn(async () => ({
    auth: {
      getUser: mockGetUser,
    },
  })),
}));

vi.mock("@/lib/services/admin-metrics", () => ({
  getPlatformAdminMetrics: mockGetPlatformAdminMetrics,
}));

describe("/admin/* & /api/admin/metrics access control", () => {
  const originalEnv = { ...process.env };

  beforeEach(() => {
    vi.clearAllMocks();
    process.env = {
      ...originalEnv,
      NEXT_PUBLIC_SUPABASE_URL: "https://example.supabase.co",
      NEXT_PUBLIC_SUPABASE_ANON_KEY: "anon-test-key",
    };
    delete process.env.FOUNDER_USER_IDS;

    mockGetPlatformAdminMetrics.mockResolvedValue({
      databaseConnected: true,
      dbLatencyMs: 5,
      telemetry: {
        posthogConfigured: false,
        sentryConfigured: false,
        supabaseConfigured: true,
      },
      totals: {
        workspaces: 3,
        demoWorkspaces: 1,
        realWorkspaces: 2,
        activeApiKeys: 4,
        contacts: 12,
        leads: 15,
        openLeads: 7,
        wonLeads: 5,
        lostLeads: 3,
        wonRevenueMinor: 125000000,
        totalSpendMinor: 35000000,
        touchpoints: 20,
        importJobs: 2,
      },
      touchpointsBySource: [],
      topChannels: [],
      monthlyLeads: [],
    });
  });

  afterEach(() => {
    process.env = originalEnv;
  });

  it("denies access (fail-closed) when FOUNDER_USER_IDS is unset and user is anonymous", async () => {
    mockGetUser.mockResolvedValue({ data: { user: null }, error: null });

    const { isFounderAuthorized } = await import("@/lib/api/auth");
    const { GET } = await import("@/app/api/admin/metrics/route");

    expect(await isFounderAuthorized()).toBe(false);

    const response = await GET();
    expect([401, 403]).toContain(response.status);
    expect(mockGetPlatformAdminMetrics).not.toHaveBeenCalled();
  });

  it("denies access (fail-closed) when FOUNDER_USER_IDS is empty even for an authenticated user", async () => {
    process.env.FOUNDER_USER_IDS = "   ";
    mockGetUser.mockResolvedValue({
      data: { user: { id: "11111111-1111-4111-8111-111111111111" } },
      error: null,
    });

    const { isFounderAuthorized } = await import("@/lib/api/auth");
    const { GET } = await import("@/app/api/admin/metrics/route");

    expect(await isFounderAuthorized()).toBe(false);

    const response = await GET();
    expect(response.status).toBe(403);
    expect(mockGetPlatformAdminMetrics).not.toHaveBeenCalled();
  });

  it("rejects anonymous requests with 401 when FOUNDER_USER_IDS is configured", async () => {
    process.env.FOUNDER_USER_IDS = "11111111-1111-4111-8111-111111111111";
    mockGetUser.mockResolvedValue({ data: { user: null }, error: null });

    const { isFounderAuthorized } = await import("@/lib/api/auth");
    const { GET } = await import("@/app/api/admin/metrics/route");

    expect(await isFounderAuthorized()).toBe(false);

    const response = await GET();
    expect(response.status).toBe(401);
    expect(mockGetPlatformAdminMetrics).not.toHaveBeenCalled();
  });

  it("rejects authenticated non-founder users with 403", async () => {
    process.env.FOUNDER_USER_IDS = "11111111-1111-4111-8111-111111111111";
    mockGetUser.mockResolvedValue({
      data: { user: { id: "22222222-2222-4222-8222-222222222222" } },
      error: null,
    });

    const { isFounderAuthorized } = await import("@/lib/api/auth");
    const { GET } = await import("@/app/api/admin/metrics/route");

    expect(await isFounderAuthorized()).toBe(false);

    const response = await GET();
    expect(response.status).toBe(403);
    expect(mockGetPlatformAdminMetrics).not.toHaveBeenCalled();
  });

  it("allows authenticated founder user listed in FOUNDER_USER_IDS", async () => {
    process.env.FOUNDER_USER_IDS =
      "11111111-1111-4111-8111-111111111111, 33333333-3333-4333-8333-333333333333";
    mockGetUser.mockResolvedValue({
      data: { user: { id: "33333333-3333-4333-8333-333333333333" } },
      error: null,
    });

    const { isFounderAuthorized } = await import("@/lib/api/auth");
    const { GET } = await import("@/app/api/admin/metrics/route");

    expect(await isFounderAuthorized()).toBe(true);

    const response = await GET();
    expect(response.status).toBe(200);
    const body = (await response.json()) as { totals: { workspaces: number } };
    expect(body.totals.workspaces).toBe(3);
    expect(mockGetPlatformAdminMetrics).toHaveBeenCalledTimes(1);
  });

  it("does not leak internal metrics or env var names on /admin/metrics page when unauthorized", async () => {
    process.env.FOUNDER_USER_IDS = "11111111-1111-4111-8111-111111111111";
    mockGetUser.mockResolvedValue({ data: { user: null }, error: null });

    vi.doMock("@/lib/i18n/server", () => ({
      getServerI18n: async () => ({
        locale: "en",
        t: {
          common: { backToHome: "Back", healthLink: "Health", workspaces: "Workspaces" },
          adminMetrics: { title: "Metrics", subtitle: "", jsonApiBtn: "JSON" },
        },
      }),
    }));

    const { renderToStaticMarkup } = await import("react-dom/server");
    const { default: AdminMetricsPage } = await import("@/app/admin/metrics/page");
    const tree = await AdminMetricsPage();
    const html = renderToStaticMarkup(tree);

    expect(mockGetPlatformAdminMetrics).not.toHaveBeenCalled();
    expect(html).toMatch(/Founder Access Required|Доступ только для фаундера/i);
    expect(html).not.toContain("FOUNDER_USER_IDS");
    expect(html).not.toContain("125000000");
  });
});
