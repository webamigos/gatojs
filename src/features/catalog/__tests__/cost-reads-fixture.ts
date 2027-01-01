import ts from "typescript";

const TABLE_NAMES =
  /(?<![A-Za-z_])(variantCost|productMargin|catalogVariantCosts|catalogProductMargins|catalog_variant_costs|catalog_product_margins)(?![A-Za-z_])/;
const QUERY_PARTS = ["select", "include", "omit", "where", "orderBy"];
const RELATIONS: Record<string, RegExp> = {
  cost: /^(variants?|productVariant|catalogProductVariants)$/,
  margin: /^(products?|catalogProducts)$/,
};

function parse(source: string): ts.SourceFile {
  return ts.createSourceFile(
    "sample.tsx",
    source,
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TSX,
  );
}

function allNodes(node: ts.Node): ts.Node[] {
  return [node, ...node.getChildren().flatMap(allNodes)];
}

function nameOf(node: ts.Node): string | undefined {
  return ts.isPropertyAssignment(node) &&
    (ts.isIdentifier(node.name) || ts.isStringLiteralLike(node.name))
    ? node.name.text
    : undefined;
}

function ancestorsOf(node: ts.Node): ts.Node[] {
  return node.parent === undefined
    ? []
    : [node.parent, ...ancestorsOf(node.parent)];
}

function ownerNames(ancestors: ts.Node[]): string[] {
  return ancestors.flatMap((ancestor) => {
    if (
      ts.isCallExpression(ancestor) &&
      ts.isPropertyAccessExpression(ancestor.expression) &&
      ts.isPropertyAccessExpression(ancestor.expression.expression)
    ) {
      return [ancestor.expression.expression.name.text];
    }
    return nameOf(ancestor) ?? [];
  });
}

// WHY: a select kept in a constant has no owner in the text, so the module itself may not have
// one at all, and another file only when the variant or the product is next to it.
function isRelationRead(node: ts.Node, isOwnModule: boolean): boolean {
  const owner = RELATIONS[nameOf(node) ?? ""];
  if (owner === undefined) {
    return false;
  }
  const names = ownerNames(ancestorsOf(node));
  return (
    names.some((name) => QUERY_PARTS.includes(name)) &&
    (isOwnModule || names.some((name) => owner.test(name)))
  );
}

function hasText(node: ts.Node): node is ts.Identifier | ts.LiteralLikeNode {
  return (
    ts.isIdentifier(node) ||
    ts.isStringLiteralLike(node) ||
    ts.isTemplateHead(node) ||
    ts.isTemplateMiddleOrTemplateTail(node)
  );
}

export function readsCosts(source: string, isOwnModule: boolean): boolean {
  return allNodes(parse(source)).some(
    (node) =>
      (hasText(node) && TABLE_NAMES.test(node.text)) ||
      isRelationRead(node, isOwnModule),
  );
}

export function names(source: string, word: string): boolean {
  return allNodes(parse(source)).some(
    (node) => hasText(node) && node.text === word,
  );
}
