const WEB_ADDRESS = /^https?:\/\//i;
const FORBIDDEN = /[\s\\]/;

// WHY: with "https://" in front, another scheme such as "mailto:" reads as a sign-in name or as a
// host without a dot, so one check of the parsed address refuses them all.
export function readWebsite(typed: string): string | null {
  const address = WEB_ADDRESS.test(typed) ? typed : `https://${typed}`;
  if (FORBIDDEN.test(typed) || !URL.canParse(address)) {
    return null;
  }
  const { hostname, username, password } = new URL(address);
  return hostname.includes(".") && username === "" && password === ""
    ? address
    : null;
}
