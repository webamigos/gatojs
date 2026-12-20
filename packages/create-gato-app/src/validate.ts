export const TITLE_MAX_LENGTH = 60;
export const EMAIL_MAX_LENGTH = 254;

const TITLE_FORBIDDEN_CHARACTERS = new Set(['"', "\\", "<", ">", "$", "`"]);
const FIRST_PRINTABLE = 0x20;
const DELETE = 0x7f;

function hasForbiddenCharacter(title: string): boolean {
  return Array.from(title).some((character) => {
    const code = character.charCodeAt(0);
    return (
      code < FIRST_PRINTABLE ||
      code === DELETE ||
      TITLE_FORBIDDEN_CHARACTERS.has(character)
    );
  });
}
const EMAIL_PATTERN =
  /^[A-Za-z0-9._%+-]+@[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?)+$/;
const ENV_VALUE_FORBIDDEN = /[\s"'\\#$`]/;

const TITLE_PROBLEM = `use 1-${TITLE_MAX_LENGTH} characters without quotes, backslashes, <, >, $, backticks or control characters`;
const ADMIN_EMAIL_PROBLEM = "expected an address like admin@example.com";

export function titleProblem(title: string): string | null {
  const trimmed = title.trim();
  if (
    trimmed.length === 0 ||
    trimmed.length > TITLE_MAX_LENGTH ||
    hasForbiddenCharacter(title)
  ) {
    return TITLE_PROBLEM;
  }
  return null;
}

export function titleError(title: string): string | null {
  const problem = titleProblem(title);
  return problem === null ? null : `Title: ${problem}`;
}

export function adminEmailProblem(email: string): string | null {
  if (email.length > EMAIL_MAX_LENGTH || !EMAIL_PATTERN.test(email)) {
    return ADMIN_EMAIL_PROBLEM;
  }
  return null;
}

export function adminEmailError(email: string): string | null {
  const problem = adminEmailProblem(email);
  return problem === null ? null : `Admin email: ${problem}`;
}

export function envValueError(label: string, value: string): string | null {
  if (value === "") {
    return `${label}: required`;
  }
  if (ENV_VALUE_FORBIDDEN.test(value)) {
    return `${label}: no spaces, quotes, backslashes, #, $ or backticks`;
  }
  return null;
}

export const PORT_ERROR = "expected a port 1-65535";
const MAX_PORT = 65535;
const DIGITS = /^\d+$/;

export function parsePort(value: string): number | null {
  if (!DIGITS.test(value)) {
    return null;
  }
  const port = Number(value);
  return port >= 1 && port <= MAX_PORT ? port : null;
}

const DATABASE_URL_PROBLEM =
  "expected a postgresql:// URL with a host and a database name";
const POSTGRES_PROTOCOLS = new Set(["postgres:", "postgresql:"]);
const DATABASE_URL_FORBIDDEN = /[\s"'\\#$`]/;
const DATABASE_URL_ENCODING_HINT =
  "percent-encode special characters in the URL (for example $ as %24, # as %23)";

export function databaseUrlError(value: string): string | null {
  if (DATABASE_URL_FORBIDDEN.test(value)) {
    return DATABASE_URL_ENCODING_HINT;
  }
  const url = URL.parse(value);
  if (
    url === null ||
    !POSTGRES_PROTOCOLS.has(url.protocol) ||
    url.hostname === "" ||
    url.pathname.length <= 1
  ) {
    return DATABASE_URL_PROBLEM;
  }
  return null;
}
