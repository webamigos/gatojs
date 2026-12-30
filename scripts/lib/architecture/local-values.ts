import ts from "typescript";
import { boundNames, propertyName } from "./module-entry-points";
import { memberName } from "./user-writes";

export interface LocalValue {
  initializer?: ts.Expression;
  takenMember?: string;
}

interface Binding extends LocalValue {
  scope: ts.Node;
}

export type LocalValues = (name: ts.Identifier) => LocalValue | undefined;

export function unwrapped(node: ts.Expression): ts.Expression {
  return ts.isParenthesizedExpression(node) ||
    ts.isAsExpression(node) ||
    ts.isSatisfiesExpression(node) ||
    ts.isNonNullExpression(node) ||
    ts.isTypeAssertionExpression(node)
    ? unwrapped(node.expression)
    : node;
}

function scopeOf(node: ts.Node): ts.Node {
  return ts.isBlock(node) ||
    ts.isSourceFile(node) ||
    ts.isModuleBlock(node) ||
    ts.isCaseBlock(node) ||
    ts.isFunctionLike(node)
    ? node
    : scopeOf(node.parent);
}

function takenElements({
  name,
}: ts.VariableDeclaration): [string, LocalValue][] {
  return ts.isObjectBindingPattern(name)
    ? name.elements.flatMap((element): [string, LocalValue][] =>
        ts.isIdentifier(element.name)
          ? [
              [
                element.name.text,
                {
                  takenMember: propertyName(
                    element.propertyName ?? element.name,
                  ),
                },
              ],
            ]
          : [],
      )
    : [];
}

function bindingsAt(node: ts.Node): [string, LocalValue][] {
  if (ts.isParameter(node)) {
    return boundNames(node.name).map((name) => [name, {}]);
  }
  if (!ts.isVariableDeclaration(node)) {
    return [];
  }
  const { initializer, name } = node;
  if (!ts.isIdentifier(name)) {
    return takenElements(node);
  }
  const takenMember = initializer && memberName(unwrapped(initializer));
  return [[name.text, { initializer, takenMember }]];
}

export function readLocalValues(sourceFile: ts.SourceFile): LocalValues {
  const bindings = new Map<string, Binding[]>();
  const visit = (node: ts.Node) => {
    for (const [name, value] of bindingsAt(node)) {
      bindings.set(name, [
        ...(bindings.get(name) ?? []),
        { ...value, scope: scopeOf(node) },
      ]);
    }
    ts.forEachChild(node, visit);
  };
  visit(sourceFile);

  return (name) => {
    const visible = (bindings.get(name.text) ?? []).filter(
      ({ scope }) => scope.pos <= name.pos && name.end <= scope.end,
    );
    return visible.reduce<Binding | undefined>(
      (inner, binding) =>
        inner === undefined || binding.scope.pos >= inner.scope.pos
          ? binding
          : inner,
      undefined,
    );
  };
}

export function possibleValues(
  valueOf: LocalValues,
  expression: ts.Expression,
  followed: ReadonlySet<ts.Expression> = new Set(),
): ts.Expression[] {
  const node = unwrapped(expression);
  const inEach = (parts: readonly ts.Expression[]) =>
    parts.flatMap((part) => possibleValues(valueOf, part, followed));
  if (ts.isConditionalExpression(node)) {
    return inEach([node.whenTrue, node.whenFalse]);
  }
  if (ts.isBinaryExpression(node)) {
    return inEach([node.left, node.right]);
  }
  const initializer = ts.isIdentifier(node)
    ? valueOf(node)?.initializer
    : undefined;
  if (initializer === undefined) {
    return [node];
  }
  return followed.has(initializer)
    ? []
    : possibleValues(valueOf, initializer, new Set([...followed, initializer]));
}
