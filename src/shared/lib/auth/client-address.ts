import { getIP } from "better-auth/api";
import { auth } from "@/shared/lib/auth";

export function clientAddress(request: Request | Headers): string | null {
  return getIP(request, auth.options);
}
