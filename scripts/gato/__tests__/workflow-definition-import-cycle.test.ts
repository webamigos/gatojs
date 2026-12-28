// @vitest-environment node
import { afterEach, describe, expect, it } from "vitest";
import { removeTempDirs } from "../../../packages/gato-cli/src/__tests__/helpers";
import {
  closeGeneratedProjects,
  generatedProject,
  INVOICES_REGISTRATION,
  invoiceDefinition,
} from "./workflow-registry-project";

const DEFINITION = "src/features/invoices/invoice-workflow.ts";
const REGISTRATION = "src/features/invoices/workflows.ts";

afterEach(async () => {
  await closeGeneratedProjects();
  await removeTempDirs();
});

describe("a workflow definition that is loaded before the registry", () => {
  it.each([
    [
      "@/shared/lib/audit",
      'import { trackAudit } from "@/shared/lib/audit";\nexport const used = trackAudit;\n',
    ],
    [
      "@/features/workflows/api",
      'import { startWorkflow } from "@/features/workflows/api";\nexport const used = startWorkflow;\n',
    ],
    [
      "@/shared/lib/events/emit-event",
      'import { emitEvent } from "@/shared/lib/events/emit-event";\nexport const used = emitEvent;\n',
    ],
    ["@/env", 'import { env } from "@/env";\nexport const used = () => env;\n'],
  ])("is registered when it imports %s", async (_specifier, imported) => {
    const project = await generatedProject({
      [DEFINITION]: invoiceDefinition(imported),
      [REGISTRATION]: INVOICES_REGISTRATION,
    });
    const { invoiceWorkflow, used } = await project.load(DEFINITION);

    expect(invoiceWorkflow).toMatchObject({ key: "invoices.invoice" });
    expect(used).toBeTypeOf("function");
    expect(await project.registeredKeys()).toEqual(["invoices.invoice"]);
  });
});

describe("a workflow definition that is loaded after the registry", () => {
  it("is registered when it imports @/shared/lib/audit", async () => {
    const project = await generatedProject({
      [DEFINITION]: invoiceDefinition(
        'import { trackAudit } from "@/shared/lib/audit";\nexport const used = trackAudit;\n',
      ),
      [REGISTRATION]: INVOICES_REGISTRATION,
    });

    expect(await project.registeredKeys()).toEqual(["invoices.invoice"]);
  });
});
