// WHY: the headers of some responses, such as Response.redirect(), are read-only.
export function withHeaders(
  response: Response,
  added: Record<string, string>,
): Response {
  const headers = new Headers(response.headers);
  Object.entries(added).forEach(([name, value]) => headers.set(name, value));
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}
