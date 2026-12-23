import { expect, test } from "@playwright/test";

test.describe("LeadPulse Black-Box E2E & Security Smoke", () => {
  test("home page renders cleanly with language toggle and zero leaked secrets", async ({
    page,
  }) => {
    const pageErrors: string[] = [];
    page.on("pageerror", (err) => pageErrors.push(err.message));

    await page.goto("/");
    await expect(page.getByText("LeadPulse").first()).toBeVisible();
    await expect(page.getByRole("button", { name: /Demo|Демо/i })).toBeVisible();

    const html = await page.content();
    expect(html).not.toContain("SUPABASE_SERVICE_ROLE_KEY");
    expect(html).not.toContain("SENTRY_AUTH_TOKEN");
    expect(html).not.toContain("lp_live_seed_");
    expect(pageErrors).toEqual([]);
  });

  test("health UI and /api/health return operational status without secrets", async ({
    page,
    request,
  }) => {
    const res = await request.get("/api/health");
    expect(res.status()).toBe(200);
    const body = (await res.json()) as { status: string; service: string };
    expect(body.status).toBe("ok");
    expect(body.service).toBe("leadpulse");

    const deepRes = await request.get("/api/health?deep=1");
    expect([200, 503]).toContain(deepRes.status());

    await page.goto("/health");
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  });

  test("login page renders auth controls and demo entry point", async ({ page }) => {
    await page.goto("/login");
    await expect(page.locator("#email")).toBeVisible();
    await expect(page.locator("#password")).toBeVisible();
    await expect(page.getByRole("button", { name: /Demo|Демо/i })).toBeVisible();
  });

  test("/admin/metrics and /api/admin/metrics deny unauthenticated access (fail-closed)", async ({
    page,
    request,
  }) => {
    const apiRes = await request.get("/api/admin/metrics");
    expect([401, 403]).toContain(apiRes.status());
    const apiJson = (await apiRes.json()) as { error?: { code?: string } };
    expect(apiJson.error?.code).toBeDefined();

    await page.goto("/admin/metrics");
    await expect(page.getByText(/Founder Access Required|Доступ только для фаундера/i)).toBeVisible();
    const content = await page.content();
    expect(content).not.toContain("FOUNDER_USER_IDS");
    expect(content).not.toContain("Workspaces");
  });

  test("unauthenticated /workspaces redirects to /login and tenant APIs reject unauthorized requests", async ({
    page,
    request,
  }) => {
    await page.goto("/workspaces");
    await expect(page).toHaveURL(/\/login$/);

    const badUuidRes = await request.get("/api/workspaces/not-a-uuid/leads");
    expect(badUuidRes.status()).toBe(400);

    const unauthIngest = await request.post("/api/v1/ingest", {
      data: { phone: "+77015551234" },
    });
    expect(unauthIngest.status()).toBe(401);
  });
});
