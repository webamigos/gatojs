export function composeProjectName(
  slug: string,
  env: Record<string, string | undefined>,
): string {
  const configured = env.COMPOSE_PROJECT_NAME;
  return configured === undefined || configured === ""
    ? `${slug}-local`
    : configured;
}
