const INVISIBLE =
  /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}\p{Default_Ignorable_Code_Point}\u2800]/gu;

export function displayClientName(
  name: string | null | undefined,
): string | null {
  const visible = (name ?? "").replace(INVISIBLE, "").trim();
  return visible === "" ? null : visible;
}
