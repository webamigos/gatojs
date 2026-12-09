export function credentialUrl(
  scheme: string,
  user: string,
  secret: string,
  host: string,
): string {
  return [scheme, "://", user, ":", secret, "@", host].join("");
}
