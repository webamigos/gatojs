import { generatedTool } from "@/shared/lib/mcp-tools/__tests__/generated-tool-fixture";
import type {
  FoundProducts,
  ReadPrice,
} from "../contracts/catalog-for-ai.schemas";

// WHY: the answer is not parsed here, so a field that the schema would cut off still fails a test.
async function answerOf(
  key: string,
  input: Record<string, unknown>,
): Promise<unknown> {
  const tool = generatedTool(key);
  return tool.run(tool.input.parse(input));
}

export async function searchProducts(
  input: Record<string, unknown> = {},
): Promise<FoundProducts> {
  return (await answerOf("catalog.search-products", input)) as FoundProducts;
}

export async function readPrice(
  input: Record<string, unknown>,
): Promise<ReadPrice> {
  return (await answerOf("catalog.get-price", input)) as ReadPrice;
}
