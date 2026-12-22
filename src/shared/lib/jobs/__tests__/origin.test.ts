import { fc, test } from "@fast-check/vitest";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { OrgContext } from "@/shared/lib/auth/org-context";
import type { DomainEvent } from "@/shared/lib/events/define-events";
import { jobOrigin, systemOrigin } from "../origin";

afterEach(() => {
  vi.doUnmock("next/headers");
  vi.doUnmock("@/shared/lib/auth/org-context");
  vi.resetModules();
});

describe("jobOrigin z kontekstu organizacji", () => {
  it("kopiuje organizację, userId jako actorUserId i tryb serwisowy, bez ról", () => {
    const context: OrgContext = {
      userId: "u1",
      organizationId: "org-a",
      orgRole: "owner",
      memberRole: "owner",
      userRole: "user",
      serviceMode: false,
      timezone: "UTC",
      impersonatedBy: null,
    };

    expect(jobOrigin(context)).toStrictEqual({
      organizationId: "org-a",
      actorUserId: "u1",
      serviceMode: false,
    });
  });

  it("kontekst w trybie serwisowym daje serviceMode true", () => {
    const context: OrgContext = {
      userId: "sa-1",
      organizationId: "org-b",
      orgRole: "owner",
      memberRole: "owner",
      userRole: "superadmin",
      serviceMode: true,
      timezone: "UTC",
      impersonatedBy: null,
    };

    expect(jobOrigin(context)).toStrictEqual({
      organizationId: "org-b",
      actorUserId: "sa-1",
      serviceMode: true,
    });
  });

  test.prop([
    fc.record({
      userId: fc.string({ minLength: 1 }),
      organizationId: fc.string({ minLength: 1 }),
      orgRole: fc.constantFrom(
        "owner" as const,
        "admin" as const,
        "member" as const,
      ),
      memberRole: fc.string(),
      userRole: fc.constantFrom(
        "user" as const,
        "admin" as const,
        "superadmin" as const,
      ),
      serviceMode: fc.boolean(),
      timezone: fc.constant("UTC"),
      impersonatedBy: fc.constant(null),
    }),
  ])("dowolny kontekst daje dokładnie trzy klucze pochodzenia", (context) => {
    expect(jobOrigin(context)).toStrictEqual({
      organizationId: context.organizationId,
      actorUserId: context.userId,
      serviceMode: context.serviceMode,
    });
  });
});

describe("jobOrigin ze zdarzenia domenowego", () => {
  it("zdarzenie z impersonatedBy daje nadal tylko trzy klucze pochodzenia", () => {
    const event: DomainEvent = {
      id: "0190a000-0000-7000-8000-000000000001",
      occurredAt: "2026-12-19T10:00:00.000Z",
      name: "uploads.deleted",
      scope: "organization",
      organizationId: "org-a",
      actorUserId: "u-target",
      serviceMode: false,
      impersonatedBy: "u-admin",
      payload: {},
    };

    expect(jobOrigin(event)).toStrictEqual({
      organizationId: "org-a",
      actorUserId: "u-target",
      serviceMode: false,
    });
  });

  it("kopiuje organizację, aktora i tryb serwisowy, bez nazwy i payloadu", () => {
    const event: DomainEvent = {
      id: "0190a000-0000-7000-8000-000000000001",
      occurredAt: "2026-12-19T10:00:00.000Z",
      name: "uploads.deleted",
      scope: "organization",
      organizationId: "org-a",
      actorUserId: "u2",
      serviceMode: true,
      impersonatedBy: null,
      payload: {},
    };

    expect(jobOrigin(event)).toStrictEqual({
      organizationId: "org-a",
      actorUserId: "u2",
      serviceMode: true,
    });
  });

  it("zdarzenie bez aktora daje actorUserId null", () => {
    const event: DomainEvent = {
      id: "0190a000-0000-7000-8000-000000000001",
      occurredAt: "2026-12-19T10:00:00.000Z",
      name: "organizations.deleted",
      scope: "organization",
      organizationId: "org-c",
      actorUserId: null,
      serviceMode: false,
      impersonatedBy: null,
      payload: { organizationId: "org-x", userId: "u9" },
    };

    expect(jobOrigin(event)).toStrictEqual({
      organizationId: "org-c",
      actorUserId: null,
      serviceMode: false,
    });
  });
});

describe("systemOrigin", () => {
  it("systemOrigin(nightly) nie ma organizacji ani aktora i zapisuje powód", () => {
    expect(systemOrigin("nightly")).toStrictEqual({
      organizationId: null,
      actorUserId: null,
      serviceMode: false,
      reason: "nightly",
    });
  });

  it("systemOrigin z aktorem zapisuje actorUserId", () => {
    expect(systemOrigin("x", "admin-1")).toStrictEqual({
      organizationId: null,
      actorUserId: "admin-1",
      serviceMode: false,
      reason: "x",
    });
  });
});

describe("origin.ts w czasie działania", () => {
  it("nie ładuje next/headers ani org-context przy imporcie", async () => {
    vi.resetModules();
    vi.doMock("next/headers", () => {
      throw new Error("next/headers loaded at run time");
    });
    vi.doMock("@/shared/lib/auth/org-context", () => {
      throw new Error("org-context loaded at run time");
    });

    const copy = await import("../origin");

    expect(copy.systemOrigin("nightly")).toStrictEqual({
      organizationId: null,
      actorUserId: null,
      serviceMode: false,
      reason: "nightly",
    });
  });
});
