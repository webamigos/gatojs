export async function hasSecondaryStorage(): Promise<boolean> {
  const { auth } = await import("@/shared/lib/auth");
  const options: object = auth.options;
  return "secondaryStorage" in options && Boolean(options.secondaryStorage);
}
