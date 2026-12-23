import gatoConfig from "@/gato.config";
import {
  requestTenantGuardOf,
  type RequestTenantGuardMode,
} from "@/shared/lib/modules/gato-config-security";

export function requestGuardMode(): RequestTenantGuardMode {
  return requestTenantGuardOf(gatoConfig);
}
