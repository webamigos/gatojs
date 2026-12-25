import { createHmac } from "node:crypto";

export function signedQuery(
  parameters: Record<string, string>,
  secret: string,
): string {
  const query = new URLSearchParams(parameters);
  query.sort();
  const signature = createHmac("sha256", secret)
    .update(query.toString())
    .digest("base64");
  query.set("sig", signature);
  return query.toString();
}
