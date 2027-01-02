import { beforeEach, describe, expect, it, vi } from "vitest";

const { written } = vi.hoisted(() => ({ written: [] as unknown[] }));

vi.mock("@/server-registry.generated", () => ({
  gatoConfig: {},
  auditSinks: [
    async (event: unknown) => {
      written.push(event);
    },
  ],
}));

import { subscribers } from "../subscribers";
import { ORG_A } from "./inquiries-data";

interface Subscriber {
  id: string;
  run: (event: unknown) => Promise<void>;
}

const byEvent = subscribers as unknown as Record<
  string,
  Subscriber | Subscriber[]
>;

async function tell(
  name: string,
  payload: object,
  origin: object,
): Promise<void> {
  const [subscriber] = [byEvent[name] ?? []].flat();
  await subscriber?.run(
    Object.freeze({
      id: "0190a000-0000-7000-8000-0000000000e1",
      occurredAt: "2027-03-01T10:00:00.000Z",
      name,
      scope: "organization",
      organizationId: ORG_A,
      actorUserId: "user-olga",
      ...origin,
      payload: Object.freeze(payload),
    }),
  );
}

function tellOfChange(change: string, origin: object): Promise<void> {
  return tell("inquiries.form-changed", { formId: "form-1", change }, origin);
}

beforeEach(() => {
  written.length = 0;
});

describe("the audit log of forms", () => {
  it.each(["created", "updated", "address-changed", "closed", "opened"])(
    "has the form, the person and the change when a form was %s",
    async (change) => {
      await tellOfChange(change, {
        serviceMode: true,
        impersonatedBy: "user-boss",
      });

      expect(written).toEqual([
        {
          organizationId: ORG_A,
          actorUserId: "user-olga",
          serviceMode: true,
          impersonatedBy: "user-boss",
          action: "inquiries.form-changed",
          entityType: "inquiries.form",
          entityId: "form-1",
          newData: { change },
        },
      ]);
    },
  );

  it("says so when nobody was in service mode or impersonated", async () => {
    await tellOfChange("closed", { serviceMode: false, impersonatedBy: null });

    expect(written).toMatchObject([
      { serviceMode: false, impersonatedBy: null },
    ]);
  });
});

describe("the audit log of inquiries", () => {
  const origin = { serviceMode: true, impersonatedBy: "user-boss" };
  const entry = {
    organizationId: ORG_A,
    actorUserId: "user-olga",
    ...origin,
    entityType: "inquiries.inquiry",
    entityId: "inquiry-1",
  };

  it.each(["user-marek", null])(
    "has the person in charge: %s",
    async (ownerId) => {
      await tell(
        "inquiries.assigned",
        { inquiryId: "inquiry-1", ownerId },
        origin,
      );

      expect(written).toEqual([
        { ...entry, action: "inquiries.assigned", newData: { ownerId } },
      ]);
    },
  );

  it("says that a note was saved, without the note", async () => {
    await tell("inquiries.note-saved", { inquiryId: "inquiry-1" }, origin);

    expect(written).toEqual([{ ...entry, action: "inquiries.note-saved" }]);
  });

  it.each(["company-1", null])(
    "has the linked person and the company: %s",
    async (companyId) => {
      await tell(
        "inquiries.contact-linked",
        { inquiryId: "inquiry-1", personId: "person-1", companyId },
        origin,
      );

      expect(written).toEqual([
        {
          ...entry,
          action: "inquiries.contact-linked",
          newData: { personId: "person-1", companyId },
        },
      ]);
    },
  );

  it("has the new time of keeping, on the settings of the organization", async () => {
    await tell("inquiries.settings-changed", { keepMonths: 24 }, origin);

    expect(written).toEqual([
      {
        ...entry,
        action: "inquiries.settings-changed",
        entityType: "inquiries.settings",
        entityId: ORG_A,
        newData: { keepMonths: 24 },
      },
    ]);
  });
});

describe("the subscribers of inquiries", () => {
  it("have fixed ids, and a received inquiry has only mails", () => {
    const ids = Object.entries(byEvent).map(([event, entries]) => [
      event,
      [entries].flat().map(({ id }) => id),
    ]);

    expect(Object.fromEntries(ids)).toEqual({
      "inquiries.form-changed": ["inquiries.audit-form-changed"],
      "inquiries.assigned": ["inquiries.audit-assigned"],
      "inquiries.note-saved": ["inquiries.audit-note-saved"],
      "inquiries.contact-linked": ["inquiries.audit-contact-linked"],
      "inquiries.settings-changed": ["inquiries.audit-settings-changed"],
      "contacts.person-erased": ["inquiries.forget-person"],
      "inquiries.received": [
        "inquiries.mail-confirmation",
        "inquiries.mail-new-inquiry",
      ],
    });
  });
});
