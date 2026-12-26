import type { VariantProps } from "class-variance-authority";
import { describe, expect, expectTypeOf, it } from "vitest";
import { badgeVariants } from "@/components/ui/badge";
import { defineWorkflow, type WorkflowBadge } from "../define-workflow";

type BadgeVariant = NonNullable<VariantProps<typeof badgeVariants>["variant"]>;

describe("the badge of a status", () => {
  it("is a variant of the badge component at compile time", () => {
    expectTypeOf<WorkflowBadge>().toExtend<BadgeVariant>();
  });

  it.each([
    ["secondary", "bg-secondary"],
    ["info", "bg-info/15"],
    ["warning", "bg-warning/15"],
    ["success", "bg-success/15"],
    ["destructive", "bg-destructive/10"],
    ["outline", "border-border"],
    ["violet", "bg-[var(--violet)]/15"],
    ["cyan", "bg-[var(--cyan)]/15"],
  ] as const)("%s is kept and has its own colour", (badge, colour) => {
    const workflow = defineWorkflow({
      key: "requests.badges",
      model: "Invitation",
      field: "status",
      initial: "draft",
      statuses: { draft: { labelKey: "status-draft", badge } },
      transitions: {},
    });

    expect(workflow.statuses.draft.badge).toBe(badge);
    expect(badgeVariants({ variant: badge }).split(" ")).toContain(colour);
  });
});
