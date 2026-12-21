import { describe, expect, it } from "vitest";
import type { UserDomainEvent } from "@/shared/lib/events/define-events";
import { jobOrigin } from "../origin";

describe("jobOrigin of a user event", () => {
  it("gives a system origin: no organization, the actor and no service mode", () => {
    const event: UserDomainEvent = {
      name: "account.profile-updated",
      scope: "user",
      organizationId: null,
      actorUserId: "u-1",
      serviceMode: false,
      impersonatedBy: "a-1",
      payload: { userId: "u-9", fields: ["name"] },
    };

    expect(jobOrigin(event)).toStrictEqual({
      organizationId: null,
      actorUserId: "u-1",
      serviceMode: false,
    });
  });
});
