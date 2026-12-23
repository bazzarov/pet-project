import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { chromium, defineConfig, devices } from "@playwright/test";

// Ensure local loopback requests bypass corporate/sandbox HTTP_PROXY during webServer health checks.
const existingNoProxy = process.env.NO_PROXY ?? "";
if (!existingNoProxy.includes("127.0.0.1")) {
  const merged = [existingNoProxy, "127.0.0.1", "localhost"].filter(Boolean).join(",");
  process.env.NO_PROXY = merged;
  process.env.no_proxy = merged;
}

function resolveChromiumExecutable(): string | undefined {
  const defaultPath = chromium.executablePath();
  if (defaultPath && fs.existsSync(defaultPath)) {
    return undefined;
  }

  const cacheRoot =
    process.platform === "win32"
      ? path.join(process.env.LOCALAPPDATA ?? path.join(os.homedir(), "AppData", "Local"), "ms-playwright")
      : path.join(os.homedir(), ".cache", "ms-playwright");

  if (!fs.existsSync(cacheRoot)) {
    return undefined;
  }

  const dirs = fs.readdirSync(cacheRoot).sort().reverse();
  for (const dir of dirs) {
    if (dir.startsWith("chromium_headless_shell-")) {
      const candidate = path.join(
        cacheRoot,
        dir,
        "chrome-headless-shell-win64",
        "chrome-headless-shell.exe",
      );
      if (fs.existsSync(candidate)) {
        return candidate;
      }
    }
  }
  for (const dir of dirs) {
    if (dir.startsWith("chromium-")) {
      const candidate = path.join(cacheRoot, dir, "chrome-win64", "chrome.exe");
      if (fs.existsSync(candidate)) {
        return candidate;
      }
    }
  }
  return undefined;
}

const executablePath = resolveChromiumExecutable();

export default defineConfig({
  testDir: "./tests/e2e",
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 1 : 0,
  workers: 1,
  reporter: "list",
  use: {
    baseURL: "http://127.0.0.1:43127",
    trace: "on-first-retry",
    ...(executablePath ? { launchOptions: { executablePath } } : {}),
  },
  projects: [
    {
      name: "chromium",
      use: { ...devices["Desktop Chrome"] },
    },
  ],
  webServer: {
    command: "node node_modules/next/dist/bin/next start -p 43127 -H 127.0.0.1",
    url: "http://127.0.0.1:43127/api/health",
    reuseExistingServer: true,
    timeout: 60_000,
    gracefulShutdown: { signal: "SIGTERM", timeout: 500 },
  },
});
