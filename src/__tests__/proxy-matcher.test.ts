import { unstable_doesMiddlewareMatch } from "next/experimental/testing/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("next-intl/middleware", () => ({ default: () => () => undefined }));
vi.mock("@/i18n/routing", () => ({ routing: {} }));

import { config } from "@/proxy";

const matches = (url: string) => unstable_doesMiddlewareMatch({ config, url });

describe("matcher proxy.ts", () => {
  it.each([
    "/api-keys",
    "/apikeys",
    "/api-docs",
    "/dashboard",
    "/",
    "/en/api-keys",
    "/audit-log",
  ])("uruchamia middleware i18n dla %s", (url) => {
    expect(matches(url)).toBe(true);
  });

  it.each([
    "/api",
    "/api/uploads",
    "/api/v1/organization",
    "/api/auth/sign-in/email",
    "/api/gato/devtools/stream",
    "/api/gato/devtools/session",
    "/_next/static/chunk.js",
    "/_vercel/insights",
  ])("pomija middleware i18n dla %s", (url) => {
    expect(matches(url)).toBe(false);
  });
});

describe("proxy.ts matcher: every page route reaches the proxy", () => {
  it.each([
    "/api",
    "/api/uploads",
    "/_next/static/x.js",
    "/_next/image",
    "/_next/webpack-hmr",
    "/_vercel/insights",
    "/favicon.ico",
    "/robots.txt",
    "/sitemap.xml",
    "/sitemap-0.xml",
    "/manifest.webmanifest",
    "/manifest.json",
    "/icon.png",
    "/icon1.png",
    "/apple-icon.png",
    "/opengraph-image.png",
    "/twitter-image.jpg",
  ])("skips %s", (url) => {
    expect(matches(url)).toBe(false);
  });

  it.each([
    "/dashboard",
    "/en/dashboard/v1.2",
    "/logo.svg",
    "/en/robots.txt",
    "/icons",
    "/icons-page",
    "/iconography",
    "/.well-known/security.txt",
    "/.well-known/apple-app-site-association",
    "/apidocs.json",
  ])("runs for %s, where the public-file check decides", (url) => {
    expect(matches(url)).toBe(true);
  });
});

describe("proxy.ts matcher: OAuth discovery", () => {
  it.each([
    "/.well-known/oauth-protected-resource",
    "/.well-known/oauth-protected-resource/api/mcp",
    "/.well-known/oauth-authorization-server",
    "/.well-known/oauth-authorization-server/api/auth",
  ])("skips %s, so its route handler answers", (url) => {
    expect(matches(url)).toBe(false);
  });

  it.each([
    "/.well-known/security.txt",
    "/.well-known/apple-app-site-association",
    "/.well-known/openid-configuration",
    "/.well-known/oauth-protected-resource-x",
    "/.well-known/oauth-protected-resource.json",
    "/.well-known/oauth-authorization-server-x",
    "/.well-known/oauth-authorization-server.json",
    "/.well-known/oauth-client",
    "/.well-known/other/oauth-protected-resource",
    "/en/.well-known/oauth-protected-resource",
    "/en/.well-known/oauth-authorization-server/api/auth",
    "/xwell-known/oauth-protected-resource",
    "/oauth-protected-resource",
  ])("runs for %s", (url) => {
    expect(matches(url)).toBe(true);
  });
});
