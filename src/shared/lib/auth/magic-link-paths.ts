export const MAGIC_LINK_REQUEST_PATH = "/sign-in/magic-link";
export const MAGIC_LINK_VERIFY_PATH = "/magic-link/verify";

export const MAGIC_LINK_AUTH_PATHS: ReadonlySet<string> = new Set([
  MAGIC_LINK_REQUEST_PATH,
  MAGIC_LINK_VERIFY_PATH,
]);
