export function variantLabel(
  productName: string,
  variantName: string | null,
): string {
  return variantName === null ? productName : `${productName}, ${variantName}`;
}
