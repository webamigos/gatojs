// @vitest-environment node
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { findOperatorPolicyViolations } from "../../../scripts/lib/architecture/operator-policy-imports";

const PRODUCTION = "src/features/reports/services/x.ts";

describe("findOperatorPolicyViolations", () => {
  let root: string;

  const write = (relative: string, content: string) => {
    const file = path.join(root, relative);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, content);
  };

  beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), "operator-policy-"));
  });

  afterEach(() => {
    fs.rmSync(root, { recursive: true, force: true });
  });

  it.each([
    [
      "an alias import",
      'import { operatorAddressPolicy } from "@/shared/lib/outbound/operator-policy";\nexport const x = operatorAddressPolicy;\n',
    ],
    [
      "a relative import",
      'import { operatorAddressPolicy } from "../../../shared/lib/outbound/operator-policy";\nexport const x = operatorAddressPolicy;\n',
    ],
    [
      "a named re-export",
      'export { operatorAddressPolicy } from "@/shared/lib/outbound/operator-policy";\n',
    ],
    [
      "a star re-export",
      'export * from "../../../shared/lib/outbound/operator-policy";\n',
    ],
    [
      "a dynamic import",
      'export const load = () => import("@/shared/lib/outbound/operator-policy");\n',
    ],
    [
      "a relative dynamic import",
      'export const load = () => import("../../../shared/lib/outbound/operator-policy");\n',
    ],
    [
      "an alias import with a .js extension",
      'import { operatorAddressPolicy } from "@/shared/lib/outbound/operator-policy.js";\nexport const x = operatorAddressPolicy;\n',
    ],
    [
      "a relative import with a .js extension",
      'import { operatorAddressPolicy } from "../../../shared/lib/outbound/operator-policy.js";\nexport const x = operatorAddressPolicy;\n',
    ],
    [
      "an import with a .ts extension",
      'import { operatorAddressPolicy } from "@/shared/lib/outbound/operator-policy.ts";\nexport const x = operatorAddressPolicy;\n',
    ],
    [
      "an alias import through another directory",
      'import { operatorAddressPolicy } from "@/shared/lib/mail/../outbound/operator-policy";\nexport const x = operatorAddressPolicy;\n',
    ],
    [
      "a template-literal dynamic import",
      "export const load = () => import(`@/shared/lib/outbound/operator-policy`);\n",
    ],
  ])("flags %s of the operator policy", (_form, source) => {
    write(PRODUCTION, source);

    expect(findOperatorPolicyViolations(root)).toEqual([
      "src/features/reports/services/x.ts imports the operator network policy; only src/shared/lib/external-services may use it",
    ]);
  });

  it.each([
    [
      "an alias import",
      'import { sendOutbound } from "@/shared/lib/outbound/transport";\nexport const x = sendOutbound;\n',
    ],
    [
      "a relative import",
      'import { sendOutbound } from "../../../shared/lib/outbound/transport";\nexport const x = sendOutbound;\n',
    ],
    [
      "a re-export",
      'export { sendOutbound } from "@/shared/lib/outbound/transport";\n',
    ],
    [
      "a dynamic import",
      'export const load = () => import("@/shared/lib/outbound/transport");\n',
    ],
    [
      "an alias import with a .js extension",
      'import { sendOutbound } from "@/shared/lib/outbound/transport.js";\nexport const x = sendOutbound;\n',
    ],
    [
      "a relative import with a .js extension",
      'import { sendOutbound } from "../../../shared/lib/outbound/transport.js";\nexport const x = sendOutbound;\n',
    ],
    [
      "an import with a .ts extension",
      'import { sendOutbound } from "@/shared/lib/outbound/transport.ts";\nexport const x = sendOutbound;\n',
    ],
    [
      "an alias import through another directory",
      'import { sendOutbound } from "@/shared/lib/mail/../outbound/transport";\nexport const x = sendOutbound;\n',
    ],
    [
      "a template-literal dynamic import",
      "export const load = () => import(`@/shared/lib/outbound/transport`);\n",
    ],
  ])("flags %s of the transport", (_form, source) => {
    write(PRODUCTION, source);

    expect(findOperatorPolicyViolations(root)).toEqual([
      "src/features/reports/services/x.ts imports the outbound transport; only src/shared/lib/external-services may use it",
    ]);
  });

  it("flags a .tsx file", () => {
    write(
      "src/features/reports/components/panel.tsx",
      'import { operatorAddressPolicy } from "@/shared/lib/outbound/operator-policy";\nexport const Panel = () => <p>{String(operatorAddressPolicy)}</p>;\n',
    );

    expect(findOperatorPolicyViolations(root)).toEqual([
      "src/features/reports/components/panel.tsx imports the operator network policy; only src/shared/lib/external-services may use it",
    ]);
  });

  it("flags the outbound index when it re-exports the operator policy", () => {
    write(
      "src/shared/lib/outbound/index.ts",
      'export { operatorAddressPolicy } from "./operator-policy";\n',
    );

    expect(findOperatorPolicyViolations(root)).toEqual([
      "src/shared/lib/outbound/index.ts imports the operator network policy; only src/shared/lib/external-services may use it",
    ]);
  });

  it("allows both files in src/shared/lib/external-services", () => {
    write(
      "src/shared/lib/external-services/client.ts",
      'import { operatorAddressPolicy } from "@/shared/lib/outbound/operator-policy";\nimport { sendOutbound } from "../outbound/transport";\nexport const x = [operatorAddressPolicy, sendOutbound];\n',
    );
    write(
      "src/shared/lib/external-services/nested/load.ts",
      'export const load = () => import("@/shared/lib/outbound/operator-policy");\n',
    );

    expect(findOperatorPolicyViolations(root)).toEqual([]);
  });

  it("flags a directory whose name only starts with external-services", () => {
    write(
      "src/shared/lib/external-services-extra/x.ts",
      'import { operatorAddressPolicy } from "../outbound/operator-policy";\nexport const x = operatorAddressPolicy;\n',
    );

    expect(findOperatorPolicyViolations(root)).toEqual([
      "src/shared/lib/external-services-extra/x.ts imports the operator network policy; only src/shared/lib/external-services may use it",
    ]);
  });

  it("allows the transport inside src/shared/lib/outbound", () => {
    write(
      "src/shared/lib/outbound/safe-fetch.ts",
      'import { sendOutbound } from "./transport";\nexport const x = sendOutbound;\n',
    );

    expect(findOperatorPolicyViolations(root)).toEqual([]);
  });

  it("flags the transport in a directory whose name only starts with outbound", () => {
    write(
      "src/shared/lib/outbound-extra/x.ts",
      'import { sendOutbound } from "../outbound/transport";\nexport const x = sendOutbound;\n',
    );

    expect(findOperatorPolicyViolations(root)).toHaveLength(1);
  });

  it("does not check tests", () => {
    write(
      "src/features/reports/services/__tests__/x.test.ts",
      'import { operatorAddressPolicy } from "@/shared/lib/outbound/operator-policy";\nimport { sendOutbound } from "@/shared/lib/outbound/transport";\nexport const x = [operatorAddressPolicy, sendOutbound];\n',
    );

    expect(findOperatorPolicyViolations(root)).toEqual([]);
  });

  it("passes the public index and files with a longer name", () => {
    write(
      PRODUCTION,
      'import { safeFetch } from "@/shared/lib/outbound";\nimport { a } from "@/shared/lib/outbound/transport-extra";\nimport { b } from "@/shared/lib/outbound/operator-policy-extra";\nimport { c } from "./operator-policy";\nimport { d } from "./transport";\nexport const x = [safeFetch, a, b, c, d];\n',
    );

    expect(findOperatorPolicyViolations(root)).toEqual([]);
  });

  it("flags every offending file", () => {
    write(
      PRODUCTION,
      'import "@/shared/lib/outbound/operator-policy";\nexport {};\n',
    );
    write(
      "src/features/billing/services/y.ts",
      'import "@/shared/lib/outbound/operator-policy";\nexport {};\n',
    );

    expect(findOperatorPolicyViolations(root).sort()).toEqual([
      "src/features/billing/services/y.ts imports the operator network policy; only src/shared/lib/external-services may use it",
      "src/features/reports/services/x.ts imports the operator network policy; only src/shared/lib/external-services may use it",
    ]);
  });
});

describe("the repository", () => {
  it("uses the operator policy and the transport only where they belong", () => {
    const repoRoot = path.resolve(import.meta.dirname, "../../..");

    expect(findOperatorPolicyViolations(repoRoot)).toEqual([]);
  });
});
