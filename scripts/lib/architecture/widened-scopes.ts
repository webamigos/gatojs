import ts from "typescript";
import { type LocalValues, possibleValues } from "./local-values";
import { propertyName } from "./module-entry-points";

const ALTERNATIVES = "OR";

type ScopeNameOf = (node: ts.Node) => string | undefined;

function alternativesAt(node: ts.Node): ts.Expression | undefined {
  if (ts.isPropertyAssignment(node)) {
    return propertyName(node.name) === ALTERNATIVES
      ? node.initializer
      : undefined;
  }
  return ts.isShorthandPropertyAssignment(node) &&
    node.name.text === ALTERNATIVES
    ? node.name
    : undefined;
}

function isKeyOf(parent: ts.Node, node: ts.Node): boolean {
  return (
    (ts.isPropertyAssignment(parent) ||
      ts.isPropertyAccessExpression(parent)) &&
    parent.name === node
  );
}

function scopesInside(
  valueOf: LocalValues,
  scopeNameOf: ScopeNameOf,
  node: ts.Node,
  followed: ReadonlySet<ts.Node> = new Set(),
): string[] {
  const name = scopeNameOf(node);
  if (name !== undefined) {
    return [name];
  }
  if (ts.isIdentifier(node)) {
    const initializer = valueOf(node)?.initializer;
    return initializer === undefined || followed.has(initializer)
      ? []
      : scopesInside(
          valueOf,
          scopeNameOf,
          initializer,
          new Set([...followed, initializer]),
        );
  }
  const found: string[] = [];
  ts.forEachChild(node, (child) => {
    if (!isKeyOf(node, child)) {
      found.push(...scopesInside(valueOf, scopeNameOf, child, followed));
    }
  });
  return found;
}

export function scopesWidenedAt(
  valueOf: LocalValues,
  scopeNameOf: ScopeNameOf,
  node: ts.Node,
): string[] {
  if (ts.isSpreadAssignment(node)) {
    return possibleValues(valueOf, node.expression).flatMap(
      (value) => scopeNameOf(value) ?? [],
    );
  }
  const alternatives = alternativesAt(node);
  return alternatives === undefined
    ? []
    : scopesInside(valueOf, scopeNameOf, alternatives);
}
