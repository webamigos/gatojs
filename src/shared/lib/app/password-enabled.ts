import gatoConfig from "@/gato.config";
import { resolveAuthSettings } from "@/shared/lib/modules/gato-config-auth";

export function passwordEnabled(): boolean {
  return resolveAuthSettings(gatoConfig).passwordEnabled;
}
