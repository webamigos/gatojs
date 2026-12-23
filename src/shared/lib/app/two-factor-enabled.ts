import gatoConfig from "@/gato.config";
import { resolveAuthSettings } from "@/shared/lib/modules/gato-config-auth";

export function twoFactorEnabled(): boolean {
  return resolveAuthSettings(gatoConfig).twoFactorEnabled;
}
