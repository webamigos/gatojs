import { createTranslator } from "next-intl";
import coreMessages from "@/app/messages/en.json";
import type { ModuleDef } from "@/shared/lib/modules/define-module";
import shareLinksMessages from "../i18n/en.json";
import { targetsOf } from "./share-links-fixture";

const messages = { ...coreMessages, "share-links": shareLinksMessages };

const testModule: ModuleDef = {
  key: "test",
  nav: [],
  routePrefixes: [],
  permissions: {
    "test.share": { defaultRoles: ["owner", "admin"], labelKey: "share" },
    "test.forms": { defaultRoles: ["member"], labelKey: "forms" },
  },
};

const allModules: ModuleDef[] = [];
const enabledModules: ModuleDef[] = [];

export const request = { headers: new Headers() };

export const nextHeaders = { headers: async () => request.headers };

export const guardThatRefuses = {
  default: { security: { requestTenantGuard: "error" } },
};

export const englishIntl = {
  getLocale: async () => "en",
  getTranslations: async (namespace: string) =>
    createTranslator({
      locale: "en",
      messages,
      namespace: namespace as never,
    }),
};

export const routingThatRedirects = {
  redirect: ({ href }: { href: string }) => {
    throw Object.assign(new Error("NEXT_REDIRECT"), {
      digest: `NEXT_REDIRECT;replace;${href};307;`,
    });
  },
};

export function turnEverythingOn(): void {
  enabledModules.splice(0, enabledModules.length, ...allModules);
}

export function turnOff(key: string): void {
  enabledModules.splice(
    0,
    enabledModules.length,
    ...allModules.filter((known) => known.key !== key),
  );
}

export function withTestModule(original: { modules: readonly ModuleDef[] }) {
  allModules.splice(0, allModules.length, ...original.modules, testModule);
  turnEverythingOn();
  return { modules: enabledModules };
}

export function withTestTargets<T extends { env: object }>(original: T) {
  return {
    ...original,
    moduleShareTargets: [
      targetsOf(
        "test",
        {
          key: "test.record",
          label: { en: "Record", pl: "Rekord" },
          permission: "test.share",
          path: (token) => `/shared/test/${token}`,
        },
        {
          key: "test.form",
          label: { en: "Form", pl: "Formularz" },
          permission: "test.forms",
          path: (token) => `/shared/form/${token}`,
        },
      ),
    ],
  };
}
