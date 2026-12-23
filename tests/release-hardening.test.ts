import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const root = process.cwd();

function readRepoFile(relativePath: string): string {
  return fs.readFileSync(path.resolve(root, relativePath), "utf8");
}

describe("Phase 4 Release Hardening", () => {
  it("configures a multi-stage non-root Dockerfile with standalone output and healthcheck", () => {
    const dockerfile = readRepoFile("Dockerfile");

    expect(dockerfile).toMatch(/FROM\s+node:22-alpine\s+AS\s+deps/);
    expect(dockerfile).toMatch(/FROM\s+node:22-alpine\s+AS\s+builder/);
    expect(dockerfile).toMatch(/FROM\s+node:22-alpine\s+AS\s+runner/);
    expect(dockerfile).toContain("NEXT_OUTPUT_STANDALONE=1");
    expect(dockerfile).toMatch(/adduser\s+.*nextjs/);

    const userMatches = [...dockerfile.matchAll(/^\s*USER\s+([^\s]+)/gm)];
    expect(userMatches.length).toBeGreaterThan(0);
    const lastUser = userMatches[userMatches.length - 1]?.[1];
    expect(lastUser).toBe("nextjs");
    expect(lastUser).not.toBe("root");
    expect(lastUser).not.toBe("0");

    expect(dockerfile).toContain("HEALTHCHECK");
    expect(dockerfile).toContain("/api/health");
    expect(dockerfile).not.toMatch(/SUPABASE_SERVICE_ROLE_KEY|DATABASE_URL|SENTRY_AUTH_TOKEN/);
  });

  it("excludes secrets, dependencies, and backups in .dockerignore", () => {
    const dockerignore = readRepoFile(".dockerignore");

    expect(dockerignore).toContain(".env");
    expect(dockerignore).toContain(".env.*");
    expect(dockerignore).toContain("node_modules");
    expect(dockerignore).toContain(".next");
    expect(dockerignore).toContain("backups");
  });

  it("keeps PostgreSQL port closed externally in docker-compose.yml", () => {
    const compose = readRepoFile("docker-compose.yml");

    // Extract the `db:` service block up to the `app:` service block
    const dbMatch = compose.match(/^  db:\r?\n([\s\S]*?)^  app:/m);
    expect(dbMatch).not.toBeNull();
    const dbBlock = dbMatch?.[1] ?? "";

    expect(dbBlock).toContain("postgres:16-alpine");
    expect(dbBlock).not.toMatch(/^\s*ports\s*:/m);
    expect(dbBlock).not.toMatch(/5432:5432/);
    expect(dbBlock).toMatch(/expose\s*:/);
    expect(dbBlock).toMatch(/-\s*internal/);

    // Ensure `internal` network is marked internal: true
    expect(compose).toMatch(/internal:\s*\r?\n\s*driver:\s*bridge\s*\r?\n\s*internal:\s*true/);
    // Ensure app drops capabilities and sets no-new-privileges
    expect(compose).toContain("no-new-privileges:true");
    expect(compose).toContain("cap_drop:");
  });

  it("provides a safe LF-encoded PostgreSQL backup script with checksums and retention", () => {
    const script = readRepoFile("scripts/backup-db.sh");

    expect(script.startsWith("#!/usr/bin/env bash\n")).toBe(true);
    expect(script).not.toContain("\r\n");
    expect(script).toContain("set -euo pipefail");
    expect(script).toContain("pg_dump");
    expect(script).toContain("pg_restore --list");
    expect(script).toContain("sha256");
    expect(script).toContain("BACKUP_RETENTION_DAYS");

    const gitignore = readRepoFile(".gitignore");
    expect(gitignore).toContain("backups/");
  });

  it("documents release verification, rollback, pg_restore, and RLS checks in docs/runbooks/rollback.md", () => {
    const runbook = readRepoFile("docs/runbooks/rollback.md");

    expect(runbook).toContain("./scripts/backup-db.sh");
    expect(runbook).toContain("pg_restore");
    expect(runbook).toContain("sha256sum -c");
    expect(runbook).toContain("/api/health?deep=1");
    expect(runbook).toContain("rowsecurity");
    expect(runbook).toContain("git revert");
  });
});
