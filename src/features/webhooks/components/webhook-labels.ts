export const NO_VALUE = "–";

const DELIVERY_ERRORS = [
  "http-status",
  "redirect",
  "timeout",
  "connect",
  "tls",
  "response-too-large",
  "unreachable-address",
  "secret-unreadable",
  "payload-too-large",
] as const;

const DELIVERY_STATUSES = {
  pending: { labelKey: "delivery-pending", variant: "secondary" },
  succeeded: { labelKey: "delivery-succeeded", variant: "success" },
  failed: { labelKey: "delivery-failed", variant: "destructive" },
  canceled: { labelKey: "delivery-canceled", variant: "outline" },
} as const;

type DeliveryStatus = keyof typeof DELIVERY_STATUSES;

function isDeliveryStatus(status: string): status is DeliveryStatus {
  return Object.hasOwn(DELIVERY_STATUSES, status);
}

export function deliveryStatusLabel(status: string) {
  return DELIVERY_STATUSES[isDeliveryStatus(status) ? status : "pending"];
}

export function deliveryErrorKey(code: string) {
  const known = DELIVERY_ERRORS.find((candidate) => candidate === code);
  return `delivery-error.${known ?? "unknown"}` as const;
}

export function endpointStatusLabel({
  enabled,
  disabledReason,
}: {
  enabled: boolean;
  disabledReason: string | null;
}) {
  if (enabled) {
    return { labelKey: "status-enabled", variant: "success" } as const;
  }
  if (disabledReason === "failures") {
    return {
      labelKey: "status-disabled-failures",
      variant: "destructive",
    } as const;
  }
  if (disabledReason === "gone") {
    return {
      labelKey: "status-disabled-gone",
      variant: "destructive",
    } as const;
  }
  return { labelKey: "status-disabled", variant: "secondary" } as const;
}
