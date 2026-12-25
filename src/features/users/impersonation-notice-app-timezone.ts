// WHY: the server registry loads the users subscribers, so a static import is a cycle.
const loadedRegistry = () => import("@/server-registry.generated");
let pending: ReturnType<typeof loadedRegistry> | undefined;

export async function impersonationNoticeAppTimezone(): Promise<
  string | undefined
> {
  pending ??= loadedRegistry();
  const { gatoConfig } = await pending;
  return gatoConfig.timezone;
}
