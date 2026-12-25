import { DESKTOP_CALLBACKS, desktopAppAt } from "./desktop-apps";
import { LOOPBACK_HOSTS } from "./mcp-origin";

const MAX_REDIRECT_URIS = 5;
const MAX_REDIRECT_URI_LENGTH = 2048;
const MAX_CLIENT_NAME_LENGTH = 100;
const MAX_REGISTRATION_BYTES = 16_384;

const REFUSED_FIELDS = [
  "skip_consent",
  "backchannel_logout_uri",
  "jwks_uri",
  "sector_identifier_uri",
  "request_uris",
] as const;

const DISPLAY_ADDRESS_FIELDS = [
  "client_uri",
  "logo_uri",
  "tos_uri",
  "policy_uri",
] as const;

const DESKTOP_ADDRESSES = DESKTOP_CALLBACKS.map(({ address }) => address).join(
  " or ",
);

const PRINTABLE_ASCII = /^[!-~]+$/;
const WEB_ADDRESS = /^https?:\/\/([^/?]+)/i;
const PORT = /:\d+$/;

export interface RegistrationRefusal {
  error: "invalid_redirect_uri" | "invalid_client_metadata";
  error_description: string;
}

function webAddress(uri: unknown): URL | null {
  if (
    typeof uri !== "string" ||
    !PRINTABLE_ASCII.test(uri) ||
    uri.includes("\\") ||
    !URL.canParse(uri)
  ) {
    return null;
  }
  // WHY: new URL() repairs an address (127.1, an empty user name, https:host), but the client's
  // text is stored, so the host as written must be the host a browser would open.
  const writtenHost = WEB_ADDRESS.exec(uri)?.[1]?.replace(PORT, "");
  const address = new URL(uri);
  return writtenHost?.toLowerCase() === address.hostname ? address : null;
}

function isAllowedWebRedirect(uri: unknown): boolean {
  const address = webAddress(uri);
  return (
    address !== null &&
    String(uri).length <= MAX_REDIRECT_URI_LENGTH &&
    !String(uri).includes("#") &&
    (address.protocol === "https:" || LOOPBACK_HOSTS.includes(address.hostname))
  );
}

function isAllowedRedirectUri(uri: unknown): boolean {
  return desktopAppAt(uri) !== null || isAllowedWebRedirect(uri);
}

function isAllowedDisplayAddress(uri: unknown): boolean {
  return uri === undefined || webAddress(uri)?.protocol === "https:";
}

function areAllowedRedirectUris(uris: unknown): boolean {
  return (
    Array.isArray(uris) &&
    uris.length > 0 &&
    uris.length <= MAX_REDIRECT_URIS &&
    uris.every(isAllowedRedirectUri)
  );
}

function isAllowedClientName(name: unknown): boolean {
  return (
    name === undefined ||
    (typeof name === "string" && name.length <= MAX_CLIENT_NAME_LENGTH)
  );
}

function invalidMetadata(description: string): RegistrationRefusal {
  return { error: "invalid_client_metadata", error_description: description };
}

export function validateRegistration(
  body: unknown,
): RegistrationRefusal | null {
  if (typeof body !== "object" || body === null || Array.isArray(body)) {
    return invalidMetadata("The registration must be a JSON object");
  }
  if (Buffer.byteLength(JSON.stringify(body)) > MAX_REGISTRATION_BYTES) {
    return invalidMetadata(
      `The registration must be at most ${MAX_REGISTRATION_BYTES} bytes`,
    );
  }
  const registration = body as Record<string, unknown>;
  const refusedField = REFUSED_FIELDS.find(
    (field) => registration[field] !== undefined,
  );
  if (refusedField !== undefined) {
    return invalidMetadata(`${refusedField} is not accepted`);
  }
  const refusedAddress = DISPLAY_ADDRESS_FIELDS.find(
    (field) => !isAllowedDisplayAddress(registration[field]),
  );
  if (refusedAddress !== undefined) {
    return invalidMetadata(`${refusedAddress} must be an https address`);
  }
  if (!isAllowedClientName(registration.client_name)) {
    return invalidMetadata(
      `client_name must be a text of at most ${MAX_CLIENT_NAME_LENGTH} characters`,
    );
  }
  if (!areAllowedRedirectUris(registration.redirect_uris)) {
    return {
      error: "invalid_redirect_uri",
      error_description: `redirect_uris must list 1 to ${MAX_REDIRECT_URIS} addresses, each https, or http on localhost, 127.0.0.1 or [::1], without a user name or a fragment, or exactly ${DESKTOP_ADDRESSES}`,
    };
  }
  return null;
}
