import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

const { sessionReads } = vi.hoisted(() => ({ sessionReads: [] as string[] }));

vi.mock(
  "next-intl/server",
  async () => (await import("./links-ui-fixture")).intlServer,
);
vi.mock("next/headers", () => ({
  headers: async () => {
    sessionReads.push("headers");
    return new Headers({ cookie: "better-auth.session_token=signed-in" });
  },
  cookies: async () => {
    sessionReads.push("cookies");
    return new Map([["better-auth.session_token", "signed-in"]]);
  },
}));
vi.mock("@/shared/lib/auth", () => ({
  auth: {
    options: {},
    api: {
      getSession: async () => {
        sessionReads.push("getSession");
        return {
          user: { id: "user-of-b", role: "user" },
          session: { activeOrganizationId: "organization-b" },
        };
      },
    },
  },
}));

import SharedLayout, {
  dynamic,
  metadata,
} from "@/app/[locale]/(shared)/layout";
import { shareLinkMetadata } from "../../share-link-metadata";

const FOR_NO_ROBOT = {
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

describe("the layout of public pages", () => {
  it("shows the page to a signed-in visitor without reading the session", async () => {
    render(
      await SharedLayout({
        children: <p>The quote</p>,
        params: Promise.resolve({ locale: "en" }),
      }),
    );

    expect(screen.getByRole("main")).toHaveTextContent(/^The quote$/);
    expect(screen.queryByRole("navigation")).not.toBeInTheDocument();
    expect(sessionReads).toEqual([]);
  });

  it("is made for each request, so that nothing stores the page", () => {
    expect(dynamic).toBe("force-dynamic");
  });

  it("keeps robots away and sends no address to other sites", () => {
    expect(metadata).toEqual(FOR_NO_ROBOT);
    expect(shareLinkMetadata).toEqual(FOR_NO_ROBOT);
  });
});
