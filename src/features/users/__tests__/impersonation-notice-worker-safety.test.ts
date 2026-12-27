// @vitest-environment node
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { findWorkerGraphViolations } from "../../../../scripts/lib/architecture/worker-graph";

const root = join(__dirname, "..", "..", "..", "..");
const read = (relative: string) => readFileSync(join(root, relative), "utf8");

describe("the impersonation notice stays on the worker graph", () => {
  it("the subscriber and the template exist in the users module", () => {
    expect(existsSync(join(root, "src/features/users/subscribers.ts"))).toBe(
      true,
    );
    expect(
      existsSync(
        join(root, "src/features/users/emails/impersonation-notice.tsx"),
      ),
    ).toBe(true);
  });

  it("the subscriber imports the mail API statically and nothing from Next or React", () => {
    const source = read("src/features/users/subscribers.ts");
    expect(source).toMatch(/from "@\/shared\/lib\/mail"/);
    expect(source).not.toMatch(/\bimport\s*\(/);
    expect(source).not.toMatch(/from "next(\/|")/);
    expect(source).not.toMatch(/from "next-intl/);
    expect(source).not.toMatch(/from "react"/);
    expect(source).not.toMatch(/["']use client["']/);
    expect(source).not.toMatch(/mailer/);
  });

  it("the subscriber does not use the removed mailer or src/app/emails", () => {
    const source = read("src/features/users/subscribers.ts");
    expect(source).not.toContain("@/app/emails");
    expect(source).not.toContain("sendImpersonationNoticeEmail");
  });

  it("the generated server registry wires the users subscribers", () => {
    expect(read("src/server-registry.generated.ts")).toContain(
      "@/features/users/subscribers",
    );
  });

  it("the real tree has no worker graph violation", () => {
    expect(findWorkerGraphViolations(root)).toEqual([]);
  });
});
