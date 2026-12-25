const SIGNATURE_REFUSED = "invalid_signature";

export function hasOAuthRequest(search: string): boolean {
  const parameters = new URLSearchParams(search);
  return parameters.has("sig") && parameters.has("client_id");
}

// WHY: the auth client is already opening the next address of the flow, so a form must not navigate as well.
export function continuesOAuthFlow(data: object | null): boolean {
  return data !== null && "redirect" in data && data.redirect === true;
}

export function isSignatureRefused(error: object): boolean {
  return "error" in error && error.error === SIGNATURE_REFUSED;
}
