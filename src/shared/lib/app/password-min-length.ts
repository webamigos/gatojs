import gatoConfig from "@/gato.config";
import { resolveAuthSettings } from "@/shared/lib/modules/gato-config-auth";

export function passwordMinLength(): number {
  return resolveAuthSettings(gatoConfig).passwordMinLength;
}
