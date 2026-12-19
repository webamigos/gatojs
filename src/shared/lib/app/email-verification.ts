import gatoConfig from "@/gato.config";
import { resolveAuthSettings } from "@/shared/lib/modules/gato-config-auth";

export const EMAIL_VERIFIED_CALLBACK_PATH = "/sign-in?verified=1";

export function emailVerificationRequired(): boolean {
  return resolveAuthSettings(gatoConfig).emailVerification === "required";
}
