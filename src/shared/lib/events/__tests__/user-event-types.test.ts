import { describe, expect, expectTypeOf, it } from "vitest";
import type { OrgContext } from "@/shared/lib/auth/org-context";
import type { EventEntryData } from "@/shared/lib/devtools/kinds";
import {
  defineSubscribers,
  emitEvent,
  eventOrigin,
  userEventOrigin,
  type AnyDomainEvent,
  type DomainEvent,
  type EventOf,
  type EventOrigin,
  type EventScope,
  type OrganizationEventOrigin,
  type UserDomainEvent,
  type UserEventOrigin,
} from "@/shared/lib/events";
import type { OriginOf } from "../define-events";

function mismatchedEmits(context: OrgContext) {
  return [
    () =>
      emitEvent(
        // @ts-expect-error a user event needs userEventOrigin
        eventOrigin(context),
        "account.profile-updated",
        { userId: "u-1", fields: ["name"] },
      ),
    () =>
      emitEvent(
        // @ts-expect-error an organization event needs an organization origin
        userEventOrigin(context),
        "organizations.created",
        { name: "Acme", slug: "acme", ownerUserId: "u-1" },
      ),
  ];
}

function matchingEmits(context: OrgContext) {
  return [
    () =>
      emitEvent(userEventOrigin(context), "account.profile-updated", {
        userId: "u-1",
        fields: ["name"],
      }),
    () =>
      emitEvent(eventOrigin(context), "organizations.created", {
        name: "Acme",
        slug: "acme",
        ownerUserId: "u-1",
      }),
  ];
}

describe("types of user events", () => {
  it("the origin of emitEvent follows the scope of the event", () => {
    expect(mismatchedEmits).toBeTypeOf("function");
    expect(matchingEmits).toBeTypeOf("function");
    expectTypeOf<
      OriginOf<"account.profile-updated">
    >().toEqualTypeOf<UserEventOrigin>();
    expectTypeOf<
      OriginOf<"organizations.created">
    >().toEqualTypeOf<OrganizationEventOrigin>();
    expectTypeOf<EventOrigin>().toEqualTypeOf<
      OrganizationEventOrigin | UserEventOrigin
    >();
    expectTypeOf<EventScope>().toEqualTypeOf<"organization" | "user">();
  });

  it("a subscriber of a user event sees a null organization, one of an organization event a string", () => {
    const subscribers = defineSubscribers({
      "account.profile-updated": {
        id: "probe.profile",
        run(event) {
          expectTypeOf(event.organizationId).toEqualTypeOf<null>();
          expectTypeOf(event.scope).toEqualTypeOf<"user">();
          expectTypeOf(event.serviceMode).toEqualTypeOf<false>();
          expectTypeOf(event.payload.fields).toEqualTypeOf<string[]>();
        },
      },
      "organizations.created": {
        id: "probe.created",
        run(event) {
          expectTypeOf(event.organizationId).toEqualTypeOf<string>();
          expectTypeOf(event.scope).toEqualTypeOf<"organization">();
        },
      },
    });

    expect(Object.keys(subscribers)).toEqual([
      "account.profile-updated",
      "organizations.created",
    ]);
  });

  it("EventOf resolves to the envelope of the event's scope", () => {
    expectTypeOf<EventOf<"users.role-changed">>().toExtend<UserDomainEvent>();
    expectTypeOf<EventOf<"users.banned">>().toExtend<UserDomainEvent>();
    expectTypeOf<EventOf<"users.unbanned">>().toExtend<UserDomainEvent>();
    expectTypeOf<EventOf<"users.removed">>().toExtend<UserDomainEvent>();
    expectTypeOf<
      EventOf<"users.sessions-revoked">
    >().toExtend<UserDomainEvent>();
    expectTypeOf<
      EventOf<"users.password-reset-sent">
    >().toExtend<UserDomainEvent>();
    expectTypeOf<EventOf<"organizations.created">>().toExtend<DomainEvent>();
    expectTypeOf<AnyDomainEvent>().toEqualTypeOf<
      DomainEvent | UserDomainEvent
    >();
  });

  it("the dev console knows the scope-mismatch rejection", () => {
    expectTypeOf<"scope-mismatch">().toExtend<EventEntryData["rejected"]>();
  });

  it("every envelope has a readonly string id and occurredAt", () => {
    expectTypeOf<Pick<DomainEvent, "id" | "occurredAt">>().toEqualTypeOf<{
      readonly id: string;
      readonly occurredAt: string;
    }>();
    expectTypeOf<Pick<UserDomainEvent, "id" | "occurredAt">>().toEqualTypeOf<{
      readonly id: string;
      readonly occurredAt: string;
    }>();
  });

  it("the dev console entry has a string id or null for a rejected emit", () => {
    expectTypeOf<EventEntryData["id"]>().toEqualTypeOf<string | null>();
  });
});
