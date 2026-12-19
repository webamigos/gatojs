// @vitest-environment node
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  WORKER_ROOT_FILES,
  findWorkerGraphViolations,
} from "../../../scripts/lib/architecture/worker-graph";

const SIGNUP_SERVER = "src/features/crm/signup.server.ts";
const SIGNUP = "src/features/crm/signup.ts";

describe("worker graph roots for sign-up files", () => {
  let root: string;

  const write = (relative: string, content: string) => {
    const file = path.join(root, relative);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, content);
  };

  beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), "worker-graph-signup-"));
  });

  afterEach(() => {
    fs.rmSync(root, { recursive: true, force: true });
  });

  it("treats signup.ts and signup.server.ts of a feature as roots", () => {
    expect(WORKER_ROOT_FILES.test(SIGNUP)).toBe(true);
    expect(WORKER_ROOT_FILES.test(SIGNUP_SERVER)).toBe(true);
  });

  it("does not treat look-alike names as roots", () => {
    expect(WORKER_ROOT_FILES.test("src/features/crm/signups.ts")).toBe(false);
    expect(WORKER_ROOT_FILES.test("src/features/crm/signup-server.ts")).toBe(
      false,
    );
    expect(WORKER_ROOT_FILES.test("src/features/crm/lib/signup.ts")).toBe(
      false,
    );
  });

  it("flags a signup.server.ts importing next/headers with one line naming the file", () => {
    write(
      SIGNUP_SERVER,
      'import { headers } from "next/headers";\nexport const signupHandler = headers;\n',
    );

    const violations = findWorkerGraphViolations(root);

    expect(violations).toHaveLength(1);
    expect(violations[0]?.startsWith(`${SIGNUP_SERVER} reaches `)).toBe(true);
    expect(violations[0]).toContain("next/headers");
  });

  it("flags a signup.server.ts reaching react through a helper", () => {
    write(
      SIGNUP_SERVER,
      'import { store } from "./lib/store";\nexport const signupHandler = store;\n',
    );
    write(
      "src/features/crm/lib/store.ts",
      'import { useState } from "react";\nexport const store = useState;\n',
    );

    const violations = findWorkerGraphViolations(root);

    expect(violations).toHaveLength(1);
    expect(
      violations[0]?.startsWith(`${SIGNUP_SERVER} reaches react via `),
    ).toBe(true);
  });

  it("flags a signup.ts importing react", () => {
    write(
      SIGNUP,
      'import { createElement } from "react";\nexport const signupFields = createElement;\n',
    );

    const violations = findWorkerGraphViolations(root);

    expect(violations).toHaveLength(1);
    expect(violations[0]?.startsWith(`${SIGNUP} reaches `)).toBe(true);
  });

  it("passes a signup.server.ts that reaches only plain server files", () => {
    write(
      SIGNUP_SERVER,
      'import { prisma } from "@/shared/lib/prisma";\nexport const signupHandler = prisma;\n',
    );
    write("src/shared/lib/prisma.ts", "export const prisma = {};\n");

    expect(findWorkerGraphViolations(root)).toEqual([]);
  });
});
