import { headers } from "next/headers";

export async function visitorAddress(): Promise<string | null> {
  // WHY: the auth configuration reads env when it loads, and `next build` loads this file
  // without env.
  const { clientAddress } = await import("@/shared/lib/auth/client-address");
  return clientAddress(await headers());
}
