import { mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { vi } from "vitest";
import { keepUntilTestEnds } from "@/test/keep-until-test-ends";

export const NOW = "2026-12-25T12:00:00.000Z";
export const KEY = "orgs/org1/exports/a.csv";
export const APP_SECRET = "a".repeat(48);
export const CSV = { contentType: "text/csv", maxBytes: 5 };

export async function openLinksWorld() {
  const root = await mkdtemp(path.join(tmpdir(), "storage-links-"));
  vi.stubEnv("STORAGE_PROVIDER", "local");
  vi.stubEnv("STORAGE_LOCAL_PATH", root);
  vi.stubEnv("NODE_ENV", "test");
  vi.stubEnv("APP_URL", "https://app.example.test");
  vi.stubEnv("BETTER_AUTH_SECRET", APP_SECRET);
  vi.useFakeTimers({ toFake: ["Date"], now: new Date(NOW) });

  async function load() {
    vi.resetModules();
    const api = await import("../api");
    const route = await import("@/app/api/storage/links/[token]/route");
    return {
      api,
      route,
      org1: api.organizationScope({ organizationId: "org1" }),
    };
  }

  async function files(): Promise<string[]> {
    const entries = await readdir(root, {
      recursive: true,
      withFileTypes: true,
    });
    return entries
      .filter((entry) => !entry.isDirectory())
      .map((entry) =>
        path.relative(root, path.join(entry.parentPath, entry.name)),
      )
      .sort();
  }

  async function close(): Promise<void> {
    vi.useRealTimers();
    vi.unstubAllEnvs();
    await rm(root, { recursive: true, force: true });
  }

  return { root, load, files, close };
}

export function tokenOf(url: string): string {
  return new URL(url).pathname.split("/").at(-1)!;
}

export function paramsOf(token: string): {
  params: Promise<{ token: string }>;
} {
  return { params: Promise.resolve({ token }) };
}

export function getRequest(token: string): Request {
  return new Request(`https://app.example.test/api/storage/links/${token}`);
}

export function putRequest(
  token: string,
  body: ReadableStream<Uint8Array> | string,
  headers: Record<string, string>,
  signal?: AbortSignal,
): Request {
  return keepUntilTestEnds(
    new Request(`https://app.example.test/api/storage/links/${token}`, {
      method: "PUT",
      body,
      headers,
      signal,
      duplex: "half",
    } as RequestInit),
  );
}

export async function wholeAnswer(response: Response) {
  return {
    status: response.status,
    headers: [...response.headers],
    body: await response.text(),
  };
}
