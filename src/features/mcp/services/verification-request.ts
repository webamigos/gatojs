const VERIFIED_HEADERS = ["authorization", "dpop"];

// WHY: behind a proxy the server sees an internal address, while a DPoP proof names the public
// one. The check needs only these two headers, so a cookie never reaches the auth library.
export function verificationRequest(
  { method, headers }: Request,
  resource: string,
): Request {
  const verified = new Headers();
  for (const name of VERIFIED_HEADERS) {
    const value = headers.get(name);
    if (value !== null) {
      verified.set(name, value);
    }
  }
  return new Request(resource, { method, headers: verified });
}
