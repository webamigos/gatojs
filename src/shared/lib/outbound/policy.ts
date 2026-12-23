import type { TargetEnv } from "@gatojs/env";
import type { GatoConfig } from "@/shared/lib/modules/gato-config";
import type { GatoOutbound } from "@/shared/lib/modules/gato-config-security";

export interface OutboundPolicy extends GatoOutbound {
  allowHttp?: boolean;
}

const TARGET_ENVS_ALLOWING_HTTP: readonly TargetEnv[] = ["local", "test"];

export function outboundPolicy(
  config: GatoConfig,
  targetEnv: TargetEnv,
): OutboundPolicy {
  const { allowedHosts, allowPrivateNetworks } =
    config.security?.outbound ?? {};
  return {
    allowedHosts,
    allowPrivateNetworks,
    allowHttp: TARGET_ENVS_ALLOWING_HTTP.includes(targetEnv),
  };
}

export function outboundStartupWarning(policy: OutboundPolicy): string | null {
  return policy.allowPrivateNetworks
    ? "security.outbound.allowPrivateNetworks is on: outbound requests can reach private network addresses"
    : null;
}
