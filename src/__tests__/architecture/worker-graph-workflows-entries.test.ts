// @vitest-environment node
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  WORKER_ROOT_FILES,
  findWorkerGraphViolations,
} from "../../../scripts/lib/architecture/worker-graph";

const WORKFLOWS = "src/features/invoices/workflows.ts";

describe("worker graph roots for workflows.ts", () => {
  let root: string;

  const write = (relative: string, content: string) => {
    const file = path.join(root, relative);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, content);
  };

  beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), "worker-graph-workflows-"));
  });

  afterEach(() => {
    fs.rmSync(root, { recursive: true, force: true });
  });

  it("names a workflows.ts that imports next/navigation", () => {
    write(
      WORKFLOWS,
      'import { redirect } from "next/navigation";\nexport const workflows = [redirect];\n',
    );

    expect(findWorkerGraphViolations(root)).toEqual([
      "src/features/invoices/workflows.ts reaches next/navigation via src/features/invoices/workflows.ts",
    ]);
  });

  it("names a workflows.ts that the server registry loads with a dynamic import", () => {
    write(
      "src/server-registry.generated.ts",
      'export const moduleWorkflows = [{ module: "invoices", value: { load: () => import("@/features/invoices/workflows") } }];\n',
    );
    write(
      WORKFLOWS,
      'import { redirect } from "next/navigation";\nexport const workflows = [redirect];\n',
    );

    expect(findWorkerGraphViolations(root).sort()).toEqual([
      "src/features/invoices/workflows.ts reaches next/navigation via src/features/invoices/workflows.ts",
      "src/server-registry.generated.ts reaches next/navigation via src/server-registry.generated.ts → src/features/invoices/workflows.ts",
    ]);
  });

  it("names a workflows.ts that reaches react through the definition it registers", () => {
    write(
      WORKFLOWS,
      'import { invoiceWorkflow } from "./invoice-workflow";\nexport const workflows = [invoiceWorkflow];\n',
    );
    write(
      "src/features/invoices/invoice-workflow.ts",
      'import { useState } from "react";\nexport const invoiceWorkflow = useState;\n',
    );

    expect(findWorkerGraphViolations(root)).toEqual([
      "src/features/invoices/workflows.ts reaches react via src/features/invoices/workflows.ts → src/features/invoices/invoice-workflow.ts",
    ]);
  });

  it.each([
    "src/features/invoices/workflow.ts",
    "src/features/invoices/invoice-workflows.ts",
    "src/features/invoices/lib/workflows.ts",
    "src/shared/lib/workflows.ts",
  ])("does not treat %s as a root", (file) => {
    expect(WORKER_ROOT_FILES.test(file)).toBe(false);
  });

  it("passes a workflows.ts that reaches only plain files", () => {
    write(
      WORKFLOWS,
      'import { invoiceWorkflow } from "./invoice-workflow";\nexport const workflows = [invoiceWorkflow];\n',
    );
    write(
      "src/features/invoices/invoice-workflow.ts",
      "export const invoiceWorkflow = {};\n",
    );

    expect(findWorkerGraphViolations(root)).toEqual([]);
  });
});
