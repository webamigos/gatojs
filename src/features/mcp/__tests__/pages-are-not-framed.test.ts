import { NextRequest } from "next/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("@/gato.config", () => ({ default: {} }));

import { securityHeaders } from "@/shared/lib/security-headers";
import proxy, { config } from "@/proxy";

const PAGES = [
  "/oauth/organization",
  "/oauth/consent",
  "/en/oauth/organization",
  "/pl/oauth/consent",
  "/oauth/error",
  "/pl/oauth/error",
];

describe("the pages where a person connects an app", () => {
  it.each(PAGES)("%s cannot be framed by a policy header", async (page) => {
    const [matcher = ""] = config.matcher;
    expect(page).toMatch(new RegExp(`^${matcher}$`));

    const response = await proxy(
      new NextRequest(`http://localhost:3000${page}?client_id=client-1`),
    );

    expect(response.headers.get("content-security-policy")).toContain(
      "frame-ancestors 'none'",
    );
  });

  it("send X-Frame-Options: DENY like every page", () => {
    expect(securityHeaders).toContainEqual({
      key: "X-Frame-Options",
      value: "DENY",
    });
  });
});
