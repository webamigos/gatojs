import type { ModuleDef } from "@/shared/lib/modules/define-module";
import type { ShareTarget } from "../define-share-target";

export const ORG_A = "0190a000-0000-7000-8000-00000000000a";
export const ORG_B = "0190a000-0000-7000-8000-00000000000b";
export const ORG_A_IN_TOKEN = "AZCgAAAAcACAAAAAAAAACg";
export const ORG_B_IN_TOKEN = "AZCgAAAAcACAAAAAAAAACw";

export const SECRET = "k7Rz-Qw_AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA";
export const SECRET_HASH =
  "a455885e639968791ce9918a330fb9bc6a5510846938de7019fa661f7075f45e";
export const OTHER_SECRET = "k7Rz-Qw_AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAB";
export const OTHER_SECRET_HASH =
  "64135d9267625edf275430149e8fcfd43b52400788fa6e5ba8ce237e06b52c3a";

export const TOKEN = `${ORG_A_IN_TOKEN}${SECRET}`;
export const WRONG_TOKEN = `${ORG_A_IN_TOKEN}${OTHER_SECRET}`;

export const MALFORMED_TOKENS: [string, string][] = [
  ["an empty text", ""],
  ["64 characters", TOKEN.slice(0, 64)],
  ["66 characters", `${TOKEN}A`],
  ["a space at the end", `${TOKEN} `],
  ["a space in place of a character", `${TOKEN.slice(0, 64)} `],
  ["a line break at the end", `${TOKEN}\n`],
  ["a line break in place of a character", `${TOKEN.slice(0, 64)}\n`],
  ["a plus", `${TOKEN.slice(0, 64)}+`],
  ["a slash", `${TOKEN.slice(0, 64)}/`],
  ["an equals sign", `${TOKEN.slice(0, 64)}=`],
  ["a letter outside ASCII", `${TOKEN.slice(0, 64)}ą`],
  ["a percent sign", `${TOKEN.slice(0, 62)}%41`],
  ["a plus in the organization", `+${TOKEN.slice(1)}`],
  ["a letter outside ASCII in the organization", `ż${TOKEN.slice(1)}`],
  [
    "another spelling of the same organization",
    `${ORG_A_IN_TOKEN.slice(0, 21)}h${SECRET}`,
  ],
];

export const quoteTarget: ShareTarget = {
  key: "quotes.version",
  label: { en: "Quote", pl: "Oferta" },
  permission: "quotes.send",
  path: (token) => `/shared/quotes/${token}`,
};

export const formTarget: ShareTarget = {
  key: "quotes.form",
  label: { en: "Form", pl: "Formularz" },
  permission: "quotes.send",
  path: (token) => `/shared/forms/${token}`,
};

export function targetsOf(module: string, ...shareTargets: ShareTarget[]) {
  return { module, value: { load: async () => ({ shareTargets }) } };
}

export function moduleNamed(key: string): ModuleDef {
  return { key, nav: [], routePrefixes: [] };
}
