import { describe, expect, it, vi } from "vitest";
import type { GatoConfig } from "@/shared/lib/modules/gato-config";

const { projectConfig } = vi.hoisted(() => ({
  projectConfig: {
    modules: { webhooks: { permissions: { "webhooks.manage": ["owner"] } } },
  } as GatoConfig,
}));

vi.mock("@/gato.config", () => ({ default: projectConfig }));

import { getNavEntries } from "@/shared/lib/modules/nav";
import webhooksModule from "../module";

function visibleTo(orgRole: "owner" | "admin" | "member"): string[] {
  return getNavEntries({ userRole: "user", orgRole, multiOrg: false }, [
    webhooksModule,
  ]).map(({ href }) => href);
}

describe("webhooks navigation with webhooks.manage left to owners", () => {
  it("is visible to an owner", () => {
    expect(visibleTo("owner")).toEqual(["/webhooks"]);
  });

  it.each(["admin", "member"] as const)(
    "is hidden from the role %s",
    (role) => {
      expect(visibleTo(role)).toEqual([]);
    },
  );
});
