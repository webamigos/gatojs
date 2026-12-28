import { describe, expectTypeOf, it } from "vitest";
import { z } from "zod";
import type { coreEvents } from "@/shared/lib/events/core-events";
import type {
  KnownEvents,
  UserEventSchema,
} from "@/shared/lib/events/define-events";
import { statusTransitionEvent } from "../contracts/transition.schemas";
import { defineWorkflow } from "../define-workflow";
import {
  defineWorkflows,
  registered,
  type RegisteredWorkflow,
  type TransitionEventName,
  type TransitionEventOf,
} from "../register";
import type { registeredWorkflows } from "../services/registry";
import { invoiceWorkflow } from "./invoice-workflow-fixture";

const _missingTo = statusTransitionEvent.omit({ to: true });
const _numberAsTo = statusTransitionEvent.extend({ to: z.number() });
const _requiredAmount = statusTransitionEvent.extend({ amount: z.number() });

interface ProjectEvents {
  "invoices.invoice-transitioned": typeof statusTransitionEvent;
  "requests.request-transitioned": typeof statusTransitionEvent;
  "invoices.without-to": typeof _missingTo;
  "invoices.number-as-to": typeof _numberAsTo;
  "invoices.with-amount": typeof _requiredAmount;
  "organizations.created": (typeof coreEvents)["organizations.created"];
}

const accepted = {
  workflow: invoiceWorkflow,
  labelKey: "invoice",
  event: "invoices.invoice-transitioned" as never,
};

const describeInvoice = ({ id, email }: { id: string; email: string }) => ({
  label: email,
  href: `/invoices/${id}`,
});

describe("the events of a registration at compile time", () => {
  it("are the events that carry a status transition", () => {
    expectTypeOf<TransitionEventOf<ProjectEvents>>().toEqualTypeOf<
      "invoices.invoice-transitioned" | "requests.request-transitioned"
    >();
  });

  it("leave out an event about a user, because a transition belongs to an organization", () => {
    expectTypeOf<
      TransitionEventOf<{
        "invoices.invoice-transitioned": typeof statusTransitionEvent;
        "account.status-transitioned": UserEventSchema<
          typeof statusTransitionEvent
        >;
      }>
    >().toEqualTypeOf<"invoices.invoice-transitioned">();
  });

  it("come from the events that the modules declare", () => {
    expectTypeOf<TransitionEventName>().toEqualTypeOf<
      TransitionEventOf<KnownEvents>
    >();
  });

  it("keep their names in the list of registered workflows", () => {
    expectTypeOf<
      RegisteredWorkflow["event"]
    >().toEqualTypeOf<TransitionEventName>();
  });

  it("refuse an event with another payload", () => {
    expectTypeOf(() =>
      registered({
        workflow: invoiceWorkflow,
        labelKey: "invoice",
        describe: describeInvoice,
        // @ts-expect-error the payload of organizations.created is no transition
        event: "organizations.created",
      }),
    ).toBeFunction();
  });

  it("refuse an event that no module declares", () => {
    expectTypeOf(() =>
      registered({
        workflow: invoiceWorkflow,
        labelKey: "invoice",
        describe: describeInvoice,
        // @ts-expect-error no module declares invoices.nope
        event: "invoices.nope",
      }),
    ).toBeFunction();
  });
});

describe("what registered accepts at compile time", () => {
  it("accepts the fields of the model in describe and in where", () => {
    expectTypeOf(() =>
      registered({
        ...accepted,
        describe: ({ id, email }) => ({
          label: email,
          href: `/invoices/${id}`,
        }),
        where: ({ userId }) => ({ inviterId: userId ?? undefined }),
      }),
    ).returns.toEqualTypeOf<RegisteredWorkflow>();
  });

  it("gives where a person or nobody", () => {
    expectTypeOf(() =>
      registered({
        ...accepted,
        describe: describeInvoice,
        where: (actor) => {
          expectTypeOf(actor).toEqualTypeOf<{ userId: string | null }>();
          return {};
        },
      }),
    ).toBeFunction();
  });

  it("refuses an unknown field in describe", () => {
    expectTypeOf(() =>
      registered({
        ...accepted,
        // @ts-expect-error the model has no field nope
        describe: ({ nope }) => ({ label: String(nope), href: "/invoices" }),
      }),
    ).toBeFunction();
  });

  it("refuses a description without a link", () => {
    expectTypeOf(() =>
      registered({
        ...accepted,
        // @ts-expect-error the list needs href
        describe: ({ email }) => ({ label: email }),
      }),
    ).toBeFunction();
  });

  it("refuses an unknown field in where", () => {
    expectTypeOf(() =>
      registered({
        ...accepted,
        describe: describeInvoice,
        // @ts-expect-error the model has no field amonut
        where: () => ({ amonut: 1 }),
      }),
    ).toBeFunction();
  });

  it("refuses an unknown field in where next to a known one", () => {
    expectTypeOf(() =>
      registered({
        ...accepted,
        describe: describeInvoice,
        // @ts-expect-error the model has no field amonut
        where: () => ({ email: "a", amonut: 1 }),
      }),
    ).toBeFunction();
  });

  it("accepts nested, combined and conditional filters in where", () => {
    expectTypeOf(() => [
      registered({
        ...accepted,
        describe: describeInvoice,
        where: ({ userId }) => ({
          status: { in: ["submitted", "approved"] },
          OR: [{ email: { contains: "acme" } }, { role: "member" }],
          NOT: { inviterId: userId ?? "nobody" },
          organization: { name: "ACME" },
        }),
      }),
      registered({
        ...accepted,
        describe: describeInvoice,
        where: ({ userId }) =>
          userId === null ? {} : { inviterId: { not: userId } },
      }),
      registered({
        ...accepted,
        describe: describeInvoice,
        where: ({ userId }) => {
          if (userId === null) {
            return { status: "submitted" };
          }
          return { inviterId: userId, email: "a" };
        },
      }),
    ]).returns.toEqualTypeOf<RegisteredWorkflow[]>();
  });

  it("refuses a value of another type in where", () => {
    expectTypeOf(() =>
      registered({
        ...accepted,
        describe: describeInvoice,
        // @ts-expect-error email is a text
        where: () => ({ email: 1 }),
      }),
    ).toBeFunction();
  });

  it("collects workflows of different models in one list", () => {
    const list = () =>
      defineWorkflows([
        registered({ ...accepted, describe: describeInvoice }),
        registered({
          workflow: defineWorkflow({
            key: "calls.call",
            model: "ApiCallLog",
            field: "outcome",
            initial: "open",
            statuses: { open: { labelKey: "status-open", badge: "info" } },
            transitions: {},
          }),
          labelKey: "call",
          event: "calls.call-transitioned" as never,
          describe: ({ id }) => ({ label: id, href: `/calls/${id}` }),
        }),
      ]);
    expectTypeOf(list).returns.toEqualTypeOf<readonly RegisteredWorkflow[]>();
    expectTypeOf<ReturnType<typeof registeredWorkflows>>().toEqualTypeOf<
      Promise<readonly RegisteredWorkflow[]>
    >();
  });
});
