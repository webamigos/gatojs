import { locales } from "@/i18n/config";
import { safeNextPath } from "./safe-next-path";

const TWO_FACTOR_PATH = "/two-factor";
const NEXT_PARAM = "next";
const TYPED_VALUE_PARAMS: ReadonlySet<string> = new Set([
  "password",
  "currentPassword",
  "newPassword",
  "confirmPassword",
  "code",
  "backupCode",
  "email",
]);

function localePrefix(pathname: string): string {
  const firstSegment = pathname.split("/")[1];
  const locale = locales.find((candidate) => candidate === firstSegment);
  return locale === undefined ? "" : `/${locale}`;
}

function nameAndValueOf(parameter: string): [string, string] {
  const [entry] = new URLSearchParams(`?${parameter}`);
  return entry ?? ["", ""];
}

function queryForCodePage(search: string): string {
  const parameters = search
    .replace(/^\?/, "")
    .split("&")
    .filter(
      (parameter) => !TYPED_VALUE_PARAMS.has(nameAndValueOf(parameter)[0]),
    );
  const firstNext = parameters.findIndex(
    (parameter) => nameAndValueOf(parameter)[0] === NEXT_PARAM,
  );
  return parameters
    .flatMap((parameter, index) => {
      const [name, value] = nameAndValueOf(parameter);
      if (name !== NEXT_PARAM) {
        return [parameter];
      }
      const next = index === firstNext ? safeNextPath(value, "") : "";
      return next === ""
        ? []
        : [new URLSearchParams({ [NEXT_PARAM]: next }).toString()];
    })
    .join("&");
}

export function twoFactorPageHref(location: {
  pathname: string;
  search: string;
}): string {
  const path = `${localePrefix(location.pathname)}${TWO_FACTOR_PATH}`;
  const query = queryForCodePage(location.search);
  return query === "" ? path : `${path}?${query}`;
}
