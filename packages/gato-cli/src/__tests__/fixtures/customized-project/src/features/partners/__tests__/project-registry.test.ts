import { describe, expect, it } from "vitest";
import gatoConfig from "@/gato.config";
import { clientModules, signupFields } from "@/modules.client.generated";
import {
  moduleCommandHooks,
  moduleMessages,
  moduleSlots,
  moduleSubscribers,
  projectMessageOverrides,
  signupFieldDefinitions,
  signupHandlers,
} from "@/modules.generated";
import {
  auditSinks,
  logSinks,
  mailTransportDescriptors,
  moduleEnvSchemas,
} from "@/server-registry.generated";
import { moduleDevtoolsTabs } from "@/devtools.generated";
import { legalConfig } from "@/features/legal/legal.config";
import { homePath } from "@/shared/lib/app/home-path";
import { auditSink } from "../audit-sink";
import { envSchema } from "../env";

const keysOf = (entries: readonly { module: string }[]) =>
  entries.map(({ module }) => module);

describe("a test of the project sees the project", () => {
  it("its config, its home page and its organization role", () => {
    expect(homePath()).toBe("/partners");
    expect(Object.keys(gatoConfig.organizationRoles ?? {})).toEqual([
      "partner-manager",
    ]);
  });

  it("its module with the API scope", () => {
    expect(clientModules.find(({ key }) => key === "partners")).toMatchObject({
      apiScopes: [{ key: "partners:read", labelKey: "scope-read" }],
    });
  });

  it("its sign-up field and handler, and the terms it asks for", () => {
    expect(legalConfig.signupTermsAcceptance).toBe(true);
    for (const entries of [signupFields, signupFieldDefinitions]) {
      expect(entries.flatMap(({ value }) => value.map(({ id }) => id))).toEqual(
        ["legal.terms", "partners.company"],
      );
    }
    expect(keysOf(signupHandlers)).toEqual(["legal", "partners"]);
  });

  it("its slots, its subscribers and its command hook", () => {
    expect(
      moduleSlots
        .filter(({ module }) => module === "partners")
        .map(({ slot }) => slot)
        .sort(),
    ).toEqual(["app.user-menu", "auth.sign-up.header", "dashboard.sections"]);
    expect(keysOf(moduleSubscribers)).toContain("partners");
    expect(JSON.stringify([...moduleCommandHooks])).toContain(
      "partners.limit-open-invitations",
    );
  });

  it("its mail transport", () => {
    expect(mailTransportDescriptors).toContainEqual({
      id: "partners",
      module: "partners",
      enabled: true,
    });
  });

  it("its audit sink, its log sink and its environment variables", () => {
    expect(auditSinks).toContain(auditSink);
    expect(logSinks.map(({ name }) => name)).toContain("partners");
    expect(moduleEnvSchemas).toContain(envSchema);
  });

  it("its dev console tab", () => {
    expect(
      moduleDevtoolsTabs
        .filter(({ module }) => module === "partners")
        .flatMap(({ value }) => value.map(({ id }) => id)),
    ).toEqual(["partners.tab"]);
  });

  it("its messages in the languages of the project", async () => {
    const loader = moduleMessages.de.find(({ key }) => key === "partners");

    expect(await loader?.load()).toMatchObject({
      "scope-read": "Partner lesen",
    });
    expect((await projectMessageOverrides()).default).toMatchObject({
      de: { common: { save: "Sichern" } },
    });
  });
});
