import { describe, expectTypeOf, it } from "vitest";
import type { OrgContext } from "@/shared/lib/auth/org-context";
import type { EmitResult } from "@/shared/lib/events/event-bus";
import type { OrganizationJobContext } from "@/shared/lib/jobs";
import type { OperationResult } from "@/shared/types/common";
import type {
  ExternalActor,
  applyTransition,
  auditTransition,
  deleteStatusHistory,
  externalActor,
  restartWaiting,
  runSystemTransition,
  runTransition,
  startWorkflow,
} from "../api";
import type { StatusTransition } from "../contracts/transition.schemas";
import type { WorkflowTransaction } from "../define-workflow";

type Announced<T> = (
  tx: WorkflowTransaction,
  change: StatusTransition,
) => Promise<T>;

type AnyActor = OrgContext | OrganizationJobContext;

describe("the server API at compile time", () => {
  it("runs a transition for a person and not for a job", () => {
    type Context = Parameters<typeof runTransition>[1];
    expectTypeOf<OrgContext>().toExtend<Context>();
    expectTypeOf<OrganizationJobContext>().not.toExtend<Context>();
    expectTypeOf<ReturnType<typeof runTransition>>().toEqualTypeOf<
      Promise<OperationResult<StatusTransition>>
    >();
  });

  it("runs a system transition for a job and not for a person", () => {
    type Context = Parameters<typeof runSystemTransition>[1];
    expectTypeOf<OrganizationJobContext>().toExtend<Context>();
    expectTypeOf<OrgContext>().not.toExtend<Context>();
    expectTypeOf<ReturnType<typeof runSystemTransition>>().toEqualTypeOf<
      Promise<StatusTransition>
    >();
  });

  it("announces a transition with emit of a command and with emitEvent", () => {
    type Announce = Parameters<typeof runTransition>[3];
    expectTypeOf<Announced<void>>().toExtend<Announce>();
    expectTypeOf<Announced<EmitResult>>().toExtend<Announce>();
  });

  it("announces a system transition only with the result of emitEvent", () => {
    type Announce = Parameters<typeof runSystemTransition>[3];
    expectTypeOf<Announced<EmitResult>>().toExtend<Announce>();
    expectTypeOf<Announced<void>>().not.toExtend<Announce>();
  });

  it("audits a change of a person or a job", () => {
    expectTypeOf<AnyActor>().toExtend<Parameters<typeof auditTransition>[1]>();
    expectTypeOf<
      Parameters<typeof auditTransition>[2]
    >().toEqualTypeOf<StatusTransition>();
    expectTypeOf<ReturnType<typeof auditTransition>>().toEqualTypeOf<
      Promise<void>
    >();
  });

  it("takes a person or a job inside a transaction of the project", () => {
    expectTypeOf<AnyActor>().toExtend<Parameters<typeof applyTransition>[2]>();
    expectTypeOf<AnyActor>().toExtend<Parameters<typeof startWorkflow>[2]>();
    expectTypeOf<AnyActor>().toExtend<
      Parameters<typeof deleteStatusHistory>[2]
    >();
    expectTypeOf<ReturnType<typeof applyTransition>>().toEqualTypeOf<
      Promise<StatusTransition>
    >();
  });

  it("takes a person from outside only for a transition and its audit", () => {
    expectTypeOf<
      ReturnType<typeof externalActor>
    >().toEqualTypeOf<ExternalActor>();
    expectTypeOf<Parameters<typeof externalActor>>().toEqualTypeOf<
      [{ organizationId: string }]
    >();
    expectTypeOf<ExternalActor>().toExtend<
      Parameters<typeof applyTransition>[2]
    >();
    expectTypeOf<ExternalActor>().toExtend<
      Parameters<typeof auditTransition>[1]
    >();
    expectTypeOf<ExternalActor>().not.toExtend<
      Parameters<typeof startWorkflow>[2]
    >();
    expectTypeOf<ExternalActor>().not.toExtend<
      Parameters<typeof restartWaiting>[2]
    >();
    expectTypeOf<ExternalActor>().not.toExtend<
      Parameters<typeof deleteStatusHistory>[2]
    >();
    expectTypeOf<ExternalActor>().not.toExtend<
      Parameters<typeof runTransition>[1]
    >();
    expectTypeOf<ExternalActor>().not.toExtend<
      Parameters<typeof runSystemTransition>[1]
    >();
  });

  it("does not take an object made by hand for a person from outside", () => {
    type ByHand = {
      organizationId: string;
      serviceMode: false;
      external: true;
    };
    expectTypeOf<ByHand>().not.toExtend<
      Parameters<typeof applyTransition>[2]
    >();
    expectTypeOf<ByHand>().not.toExtend<
      Parameters<typeof auditTransition>[1]
    >();
  });
});
