import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  apiKeys,
  leads,
  pipelineStages,
  workspaceMembers,
  workspaces,
} from "@/db/schema";

const WORKSPACE_A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const WORKSPACE_B = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const DEMO_WORKSPACE_A = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";
const USER_A = "11111111-1111-4111-8111-111111111111";
const USER_MEMBER_A = "22222222-2222-4222-8222-222222222222";
const LEAD_A = "33333333-3333-4333-8333-333333333333";
const STAGE_A = "44444444-4444-4444-8444-444444444444";
const STAGE_B = "55555555-5555-4555-8555-555555555555";
const KEY_B = "66666666-6666-4666-8666-666666666666";

const mockGetUser = vi.fn();
const mockCookiesGet = vi.fn();

interface State {
  currentUserId: string | null;
  demoCookie: string | undefined;
  membershipRoleByWsUser: Record<string, "owner" | "admin" | "member">;
}

const state: State = {
  currentUserId: USER_A,
  demoCookie: undefined,
  membershipRoleByWsUser: {
    [`${WORKSPACE_A}:${USER_A}`]: "owner",
    [`${WORKSPACE_A}:${USER_MEMBER_A}`]: "member",
  },
};

function createChainableQuery(rowsProvider: () => unknown[]) {
  const chain: Record<string, unknown> = {
    from: () => chain,
    innerJoin: () => chain,
    where: () => chain,
    orderBy: () => chain,
    groupBy: () => chain,
    limit: () => Promise.resolve(rowsProvider()),
    offset: () => Promise.resolve(rowsProvider()),
    then: (resolve: (val: unknown) => unknown) => Promise.resolve(rowsProvider()).then(resolve),
  };
  return chain;
}

const mockSelectQueue: Array<() => unknown[]> = [];
const mockUpdateQueue: Array<() => unknown[]> = [];

const mockDb = {
  select: vi.fn(() => {
    const next = mockSelectQueue.shift();
    if (next) {
      return createChainableQuery(next);
    }
    return createChainableQuery(() => []);
  }),
  insert: vi.fn(() => ({
    values: () => ({
      onConflictDoNothing: () => ({ returning: async () => [] }),
      onConflictDoUpdate: () => ({ returning: async () => [] }),
      returning: async () => [],
    }),
  })),
  update: vi.fn(() => ({
    set: () => ({
      where: () => ({
        returning: async () => {
          const next = mockUpdateQueue.shift();
          return next ? next() : [];
        },
      }),
    }),
  })),
  delete: vi.fn(() => ({
    where: async () => [],
  })),
  execute: vi.fn(async () => []),
};

vi.mock("@/db", async () => {
  const schema = await vi.importActual<typeof import("@/db/schema")>("@/db/schema");
  return {
    ...schema,
    getDb: () => mockDb,
  };
});

vi.mock("@/lib/supabase/server", () => ({
  createSupabaseServerClient: vi.fn(async () => ({
    auth: { getUser: mockGetUser },
  })),
}));

vi.mock("next/headers", () => ({
  cookies: vi.fn(async () => ({
    get: mockCookiesGet,
  })),
}));

vi.mock("@/lib/analytics/events", async () => {
  const actual = await vi.importActual<typeof import("@/lib/analytics/events")>(
    "@/lib/analytics/events",
  );
  return {
    ...actual,
    captureTypedServerEvent: vi.fn(async () => {}),
    captureServerEvent: vi.fn(async () => {}),
  };
});

vi.mock("@sentry/nextjs", () => ({
  captureException: vi.fn(),
}));

const WORKSPACES_FIXTURE: Record<
  string,
  {
    id: string;
    name: string;
    slug: string;
    plan: "free" | "pro";
    monthlyLeadLimit: number;
    isDemo: boolean;
  }
> = {
  [WORKSPACE_A]: {
    id: WORKSPACE_A,
    name: "Workspace A",
    slug: "workspace-a",
    plan: "free",
    monthlyLeadLimit: 200,
    isDemo: false,
  },
  [WORKSPACE_B]: {
    id: WORKSPACE_B,
    name: "Workspace B",
    slug: "workspace-b",
    plan: "pro",
    monthlyLeadLimit: 2000,
    isDemo: false,
  },
  [DEMO_WORKSPACE_A]: {
    id: DEMO_WORKSPACE_A,
    name: "Demo A",
    slug: "demo-a",
    plan: "pro",
    monthlyLeadLimit: 2000,
    isDemo: true,
  },
};

function setupAccessMocks(workspaceId: string, userId: string | null) {
  const ws = WORKSPACES_FIXTURE[workspaceId];
  mockSelectQueue.push(() => (ws ? [ws] : []));
  if (ws && userId) {
    const role = state.membershipRoleByWsUser[`${workspaceId}:${userId}`];
    mockSelectQueue.push(() => (role ? [{ role }] : []));
  }
}

describe("IDOR, cross-tenant isolation, RBAC & input validation (black-box)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockSelectQueue.length = 0;
    mockUpdateQueue.length = 0;

    process.env.NEXT_PUBLIC_SUPABASE_URL = "https://example.supabase.co";
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "anon-key";

    state.currentUserId = USER_A;
    state.demoCookie = undefined;

    mockGetUser.mockImplementation(async () => ({
      data: { user: state.currentUserId ? { id: state.currentUserId } : null },
      error: null,
    }));

    mockCookiesGet.mockImplementation((name: string) => {
      if (name === "lp_demo_workspace_id" && state.demoCookie) {
        return { value: state.demoCookie };
      }
      return undefined;
    });
  });

  it("blocks cross-tenant IDOR across leads, api-keys, ad-spends, imports, analytics, and workspace delete", async () => {
    const leadsRoute = await import("@/app/api/workspaces/[workspaceId]/leads/route");
    const apiKeysRoute = await import("@/app/api/workspaces/[workspaceId]/api-keys/route");
    const adSpendsRoute = await import("@/app/api/workspaces/[workspaceId]/ad-spends/route");
    const importsRoute = await import("@/app/api/workspaces/[workspaceId]/imports/route");
    const analyticsRoute = await import("@/app/api/workspaces/[workspaceId]/analytics/route");
    const workspaceRoute = await import("@/app/api/workspaces/[workspaceId]/route");

    const calls = [
      () => {
        setupAccessMocks(WORKSPACE_B, USER_A);
        return leadsRoute.GET(
          new NextRequest(`http://localhost/api/workspaces/${WORKSPACE_B}/leads`),
          { params: Promise.resolve({ workspaceId: WORKSPACE_B }) },
        );
      },
      () => {
        setupAccessMocks(WORKSPACE_B, USER_A);
        return apiKeysRoute.GET(
          new NextRequest(`http://localhost/api/workspaces/${WORKSPACE_B}/api-keys`),
          { params: Promise.resolve({ workspaceId: WORKSPACE_B }) },
        );
      },
      () => {
        setupAccessMocks(WORKSPACE_B, USER_A);
        return adSpendsRoute.PUT(
          new NextRequest(`http://localhost/api/workspaces/${WORKSPACE_B}/ad-spends`, {
            method: "PUT",
            body: JSON.stringify({
              period_month: "2026-12-01",
              utm_source: "instagram",
              spend_minor: 1000,
            }),
          }),
          { params: Promise.resolve({ workspaceId: WORKSPACE_B }) },
        );
      },
      () => {
        setupAccessMocks(WORKSPACE_B, USER_A);
        return importsRoute.POST(
          new NextRequest(`http://localhost/api/workspaces/${WORKSPACE_B}/imports`, {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ csv_text: "phone\n+77015551122" }),
          }),
          { params: Promise.resolve({ workspaceId: WORKSPACE_B }) },
        );
      },
      () => {
        setupAccessMocks(WORKSPACE_B, USER_A);
        return analyticsRoute.GET(
          new NextRequest(`http://localhost/api/workspaces/${WORKSPACE_B}/analytics`),
          { params: Promise.resolve({ workspaceId: WORKSPACE_B }) },
        );
      },
      () => {
        setupAccessMocks(WORKSPACE_B, USER_A);
        return workspaceRoute.DELETE(
          new NextRequest(`http://localhost/api/workspaces/${WORKSPACE_B}`, { method: "DELETE" }),
          { params: Promise.resolve({ workspaceId: WORKSPACE_B }) },
        );
      },
    ];

    for (const invoke of calls) {
      const res = await invoke();
      expect(res.status).toBe(403);
      const json = (await res.json()) as { error: { code: string } };
      expect(json.error.code).toBe("FORBIDDEN");
    }
  });

  it("prevents demo cookie from accessing real tenant workspaces", async () => {
    state.currentUserId = null;
    state.demoCookie = WORKSPACE_B; // Attacker sets demo cookie to real Workspace B UUID

    setupAccessMocks(WORKSPACE_B, null);
    const { GET } = await import("@/app/api/workspaces/[workspaceId]/leads/route");

    const res = await GET(
      new NextRequest(`http://localhost/api/workspaces/${WORKSPACE_B}/leads`),
      { params: Promise.resolve({ workspaceId: WORKSPACE_B }) },
    );
    expect(res.status).toBe(401);
  });

  it("rejects cross-workspace stage_id tampering in PATCH lead (IDOR)", async () => {
    setupAccessMocks(WORKSPACE_A, USER_A);
    // 1. Existing lead found in Workspace A
    mockSelectQueue.push(() => [
      {
        id: LEAD_A,
        stageId: STAGE_A,
        amountMinor: 10000,
        closedAt: null,
        fromStageType: "open",
      },
    ]);
    // 2. Target stage from Workspace B is NOT found when scoped by workspaceId=A
    mockSelectQueue.push(() => []);

    const { PATCH } = await import("@/app/api/workspaces/[workspaceId]/leads/[leadId]/route");
    const res = await PATCH(
      new NextRequest(`http://localhost/api/workspaces/${WORKSPACE_A}/leads/${LEAD_A}`, {
        method: "PATCH",
        body: JSON.stringify({ stage_id: STAGE_B }),
      }),
      { params: Promise.resolve({ workspaceId: WORKSPACE_A, leadId: LEAD_A }) },
    );

    expect(res.status).toBe(400);
    const json = (await res.json()) as { error: { code: string } };
    expect(json.error.code).toBe("INVALID_STAGE");
  });

  it("returns 404 when trying to revoke an API key from another workspace", async () => {
    setupAccessMocks(WORKSPACE_A, USER_A);
    mockUpdateQueue.push(() => []);

    const { DELETE } = await import(
      "@/app/api/workspaces/[workspaceId]/api-keys/[keyId]/route"
    );
    const res = await DELETE(
      new NextRequest(`http://localhost/api/workspaces/${WORKSPACE_A}/api-keys/${KEY_B}`, {
        method: "DELETE",
      }),
      { params: Promise.resolve({ workspaceId: WORKSPACE_A, keyId: KEY_B }) },
    );

    expect(res.status).toBe(404);
    const json = (await res.json()) as { error: { code: string } };
    expect(json.error.code).toBe("API_KEY_NOT_FOUND");
  });

  it("enforces RBAC restrictions for member role (blocks CSV export, API keys, ad-spends, imports, workspace delete)", async () => {
    state.currentUserId = USER_MEMBER_A;

    const leadsRoute = await import("@/app/api/workspaces/[workspaceId]/leads/route");
    const apiKeysRoute = await import("@/app/api/workspaces/[workspaceId]/api-keys/route");
    const adSpendsRoute = await import("@/app/api/workspaces/[workspaceId]/ad-spends/route");
    const importsRoute = await import("@/app/api/workspaces/[workspaceId]/imports/route");
    const workspaceRoute = await import("@/app/api/workspaces/[workspaceId]/route");

    setupAccessMocks(WORKSPACE_A, USER_MEMBER_A);
    const csvExportRes = await leadsRoute.GET(
      new NextRequest(`http://localhost/api/workspaces/${WORKSPACE_A}/leads?format=csv`),
      { params: Promise.resolve({ workspaceId: WORKSPACE_A }) },
    );
    expect(csvExportRes.status).toBe(403);

    setupAccessMocks(WORKSPACE_A, USER_MEMBER_A);
    const listKeysRes = await apiKeysRoute.GET(
      new NextRequest(`http://localhost/api/workspaces/${WORKSPACE_A}/api-keys`),
      { params: Promise.resolve({ workspaceId: WORKSPACE_A }) },
    );
    expect(listKeysRes.status).toBe(403);

    setupAccessMocks(WORKSPACE_A, USER_MEMBER_A);
    const createKeyRes = await apiKeysRoute.POST(
      new NextRequest(`http://localhost/api/workspaces/${WORKSPACE_A}/api-keys`, {
        method: "POST",
        body: JSON.stringify({ name: "Sneaky Key" }),
      }),
      { params: Promise.resolve({ workspaceId: WORKSPACE_A }) },
    );
    expect(createKeyRes.status).toBe(403);

    setupAccessMocks(WORKSPACE_A, USER_MEMBER_A);
    const adSpendRes = await adSpendsRoute.PUT(
      new NextRequest(`http://localhost/api/workspaces/${WORKSPACE_A}/ad-spends`, {
        method: "PUT",
        body: JSON.stringify({
          period_month: "2026-12-01",
          utm_source: "instagram",
          spend_minor: 5000,
        }),
      }),
      { params: Promise.resolve({ workspaceId: WORKSPACE_A }) },
    );
    expect(adSpendRes.status).toBe(403);

    setupAccessMocks(WORKSPACE_A, USER_MEMBER_A);
    const importRes = await importsRoute.POST(
      new NextRequest(`http://localhost/api/workspaces/${WORKSPACE_A}/imports`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ csv_text: "phone\n+77015551122" }),
      }),
      { params: Promise.resolve({ workspaceId: WORKSPACE_A }) },
    );
    expect(importRes.status).toBe(403);

    setupAccessMocks(WORKSPACE_A, USER_MEMBER_A);
    const deleteWsRes = await workspaceRoute.DELETE(
      new NextRequest(`http://localhost/api/workspaces/${WORKSPACE_A}`, { method: "DELETE" }),
      { params: Promise.resolve({ workspaceId: WORKSPACE_A }) },
    );
    expect(deleteWsRes.status).toBe(403);
  });

  it("returns 400 (never 500) for malformed UUID route parameters and malformed JSON", async () => {
    const leadsRoute = await import("@/app/api/workspaces/[workspaceId]/leads/route");
    const leadPatchRoute = await import("@/app/api/workspaces/[workspaceId]/leads/[leadId]/route");
    const apiKeyDeleteRoute = await import(
      "@/app/api/workspaces/[workspaceId]/api-keys/[keyId]/route"
    );

    const badWsRes = await leadsRoute.GET(
      new NextRequest("http://localhost/api/workspaces/not-a-uuid/leads"),
      { params: Promise.resolve({ workspaceId: "not-a-uuid" }) },
    );
    expect(badWsRes.status).toBe(400);

    const badLeadIdRes = await leadPatchRoute.PATCH(
      new NextRequest(`http://localhost/api/workspaces/${WORKSPACE_A}/leads/not-a-uuid`, {
        method: "PATCH",
        body: JSON.stringify({ title: "x" }),
      }),
      { params: Promise.resolve({ workspaceId: WORKSPACE_A, leadId: "not-a-uuid" }) },
    );
    expect(badLeadIdRes.status).toBe(400);

    const badKeyIdRes = await apiKeyDeleteRoute.DELETE(
      new NextRequest(`http://localhost/api/workspaces/${WORKSPACE_A}/api-keys/not-a-uuid`, {
        method: "DELETE",
      }),
      { params: Promise.resolve({ workspaceId: WORKSPACE_A, keyId: "not-a-uuid" }) },
    );
    expect(badKeyIdRes.status).toBe(400);

    setupAccessMocks(WORKSPACE_A, USER_A);
    const badJsonRes = await leadsRoute.POST(
      new NextRequest(`http://localhost/api/workspaces/${WORKSPACE_A}/leads`, {
        method: "POST",
        body: "{invalid-json",
      }),
      { params: Promise.resolve({ workspaceId: WORKSPACE_A }) },
    );
    expect(badJsonRes.status).toBe(400);
  });
});

// Keep schema symbols referenced so Drizzle schema types remain verified
void workspaces;
void workspaceMembers;
void apiKeys;
void leads;
void pipelineStages;
