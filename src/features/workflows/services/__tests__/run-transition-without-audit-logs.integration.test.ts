import { afterAll, expect, it, vi } from "vitest";

vi.mock("@/gato.config", () => ({
  default: { security: { requestTenantGuard: "error" } },
}));
vi.mock("@/server-registry.generated", async () => {
  const { requestsRegistry } =
    await import("../../__tests__/requests-module-fixture");
  return { ...requestsRegistry(), auditSinks: [] };
});

import { prisma } from "@/shared/lib/prisma";
import { requestWorkflow } from "../../__tests__/request-workflow-fixture";
import {
  contextOf,
  createRequest,
  createWorld,
  inRequestOf,
  statusOf,
} from "../../__tests__/transition-world-fixture";
import { runTransition } from "../../api";

afterAll(async () => {
  await prisma.$disconnect();
});

it("changes the status in a project without the audit-logs module", async () => {
  const { anna, basia, orgA } = await createWorld();
  const draft = await createRequest(orgA, basia, "draft");
  const context = contextOf(anna, orgA);

  expect(
    await inRequestOf(context, () =>
      runTransition(
        requestWorkflow,
        context,
        { recordId: draft.id, transition: "submit", from: "draft" },
        async () => undefined,
      ),
    ),
  ).toMatchObject({ success: true, data: { to: "submitted" } });
  expect(await statusOf(draft)).toBe("submitted");
});
