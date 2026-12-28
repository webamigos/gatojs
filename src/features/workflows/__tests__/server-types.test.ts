import { describe, expectTypeOf, it } from "vitest";
import type { Invitation } from "@/generated/prisma/client";
import type { OrgContext } from "@/shared/lib/auth/org-context";
import type { OrganizationJobContext } from "@/shared/lib/jobs";
import type {
  StatusHistoryRow,
  StatusView,
  TransitionView,
} from "../contracts/status-view.types";
import type { WorkflowBadge } from "../define-workflow";
import type {
  approvalProgress,
  Approvals,
  availableTransitions,
  getStatusHistoryQuery,
  getStatusViews,
  loadApprovals,
  statusView,
} from "../server";
import type { requestWorkflow } from "./request-workflow-fixture";

type Request = typeof requestWorkflow;

function typesOnly(_check: () => unknown): void {
  expectTypeOf(_check).toBeFunction();
}

type Views = Awaited<ReturnType<typeof getStatusViews>>;

declare const views: Views;
declare const show: typeof statusView;
declare const list: typeof availableTransitions;
declare const load: typeof loadApprovals;
declare const progress: typeof approvalProgress;
declare const approvals: Approvals;
declare const workflow: Request;
declare const person: OrgContext;
declare const job: OrganizationJobContext;
declare const record: Invitation;
declare const partialRecord: Pick<
  Invitation,
  "id" | "organizationId" | "status"
>;

describe("the read API at compile time", () => {
  it("describes a transition and a status as plain data", () => {
    expectTypeOf<TransitionView>().toEqualTypeOf<{
      name: string;
      to: string;
      label: string;
      reason: "required" | "optional" | null;
      destructive: boolean;
      approval?: { given: number; needed: number; round: string };
      fields?: readonly {
        name: string;
        label: string;
        kind: "text" | "multiline" | "number" | "date" | "choice" | "checkbox";
        required: boolean;
        minLength?: number;
        maxLength?: number;
        min?: number;
        max?: number;
        options?: readonly { value: string; label: string }[];
      }[];
      customForm?: true;
    }>();
    expectTypeOf<StatusView>().toEqualTypeOf<{
      label: string;
      badge: WorkflowBadge;
    }>();
  });

  it("lists transitions for a person and a whole record", () => {
    typesOnly(() => list(workflow, person, record));
    // @ts-expect-error a job has no session, so there is nothing to show
    typesOnly(() => list(workflow, job, record));
    // @ts-expect-error refuse would read a field that the page did not load
    typesOnly(() => list(workflow, person, partialRecord));
    expectTypeOf<ReturnType<typeof availableTransitions>>().toEqualTypeOf<
      Promise<TransitionView[]>
    >();
  });

  it("loads the approvals of a list once and takes them for each record", () => {
    typesOnly(() => load(workflow, person, [record]));
    typesOnly(() => list(workflow, person, record, approvals));
    typesOnly(() => progress(workflow, person, record));
    typesOnly(() => progress(workflow, person, record, approvals));
    // @ts-expect-error a job has no session, so there is nothing to show
    typesOnly(() => load(workflow, job, [record]));
    // @ts-expect-error a job has no session, so there is nothing to show
    typesOnly(() => progress(workflow, job, record));
    // @ts-expect-error the round needs every field that an approval covers
    typesOnly(() => load(workflow, person, [partialRecord]));
    // @ts-expect-error the round needs every field that an approval covers
    typesOnly(() => progress(workflow, person, partialRecord));
    expectTypeOf<ReturnType<typeof loadApprovals>>().toEqualTypeOf<
      Promise<Approvals>
    >();
    expectTypeOf<ReturnType<typeof approvalProgress>>().toEqualTypeOf<
      Promise<{ given: number; needed: number; label: string } | null>
    >();
  });

  it("gives the views of the statuses of any workflow", () => {
    expectTypeOf<Request>().toExtend<Parameters<typeof getStatusViews>[0]>();
    expectTypeOf<ReturnType<typeof getStatusViews>>().toEqualTypeOf<
      Promise<Partial<Record<string, StatusView>>>
    >();
    expectTypeOf<Views>().toExtend<Parameters<typeof statusView>[0]>();
    expectTypeOf<Parameters<typeof statusView>[1]>().toEqualTypeOf<string>();
    expectTypeOf<ReturnType<typeof statusView>>().toEqualTypeOf<StatusView>();
  });

  it("does not let a page read the view of a status without a check", () => {
    // @ts-expect-error a status that was renamed in the definition has no view
    typesOnly(() => views[record.status].label);
    typesOnly(() => show(views, record.status).label);
  });

  it("gives rows of the history that keep the kinds of the actor apart", () => {
    type Actor = StatusHistoryRow["actor"];
    expectTypeOf<ReturnType<typeof getStatusHistoryQuery>>().toEqualTypeOf<
      Promise<{ rows: StatusHistoryRow[]; limited: boolean }>
    >();
    expectTypeOf<StatusHistoryRow["values"]>().toEqualTypeOf<
      readonly { label: string; text: string }[] | undefined
    >();
    expectTypeOf<{ kind: "user"; name: string }>().toExtend<Actor>();
    expectTypeOf<{ kind: "deleted" }>().toExtend<Actor>();
    expectTypeOf<{ kind: "system" }>().toExtend<Actor>();
  });
});
