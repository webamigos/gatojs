import ts from "typescript";
import { exportedNames, ROUTE_FILE } from "./module-entry-points";
import { unique } from "./repo-files";
import { DEFAULT_EXPORT, type ImportedValue } from "./source-imports";
import {
  importedBy,
  inlineActionName,
  isActionFile,
  isImported,
  isInlineAction,
  type SourceUnit,
  SourceWalk,
  type Target,
  targetOf,
  unitReader,
  type UnitOf,
  type Use,
} from "./source-walk";

interface Opener {
  name: string;
  feature: string;
  pages: RegExp;
  gives: string;
  owner: string;
}

// WHY: each of these checks the address of a visitor and runs the given function in the
// organization from that address. Nothing else may work for a visitor without an account.
const OPENERS: readonly Opener[] = [
  {
    name: "withShareLink",
    feature: "src/features/share-links/",
    pages: /^src\/app\/(?:\[locale\]\/\(shared\)|api\/shared)\//,
    gives: "a checked link",
    owner: "the link",
  },
  {
    name: "withInquiryForm",
    feature: "src/features/inquiries/",
    pages: /^src\/app\/\[locale\]\/\(forms\)\//,
    gives: "an open form",
    owner: "the form",
  },
];
const APP_DIRECTORY = "src/app/";
const DATABASE = "src/shared/lib/prisma";
const USE_SERVER = "use server";

interface PublicEntry {
  name: string;
  start: (walk: PublicWalk) => void;
}

function hasMarkup(node: ts.Node): boolean {
  return (
    ts.isJsxElement(node) ||
    ts.isJsxSelfClosingElement(node) ||
    ts.isJsxFragment(node) ||
    ts.forEachChild(node, hasMarkup) === true
  );
}

function givenFunction(unit: SourceUnit, argument: ts.Node): ts.Node {
  const target = ts.isIdentifier(argument)
    ? targetOf(unit, argument.parent, argument.text)
    : argument;
  return target && !isImported(target) ? target : argument;
}

function readerName(unit: SourceUnit, name: string): string {
  const declared =
    name === DEFAULT_EXPORT ? targetOf(unit, unit.sourceFile, name) : undefined;
  return declared &&
    !isImported(declared) &&
    ts.isFunctionDeclaration(declared) &&
    declared.name
    ? declared.name.text
    : name;
}

function openerOf({ modulePath, name }: ImportedValue): Opener | undefined {
  return OPENERS.find(
    (opener) => name === opener.name && modulePath.startsWith(opener.feature),
  );
}

function openerOfPage(path: string): Opener | undefined {
  return OPENERS.find(({ pages }) => pages.test(path));
}

class PublicWalk extends SourceWalk {
  readonly reads = new Set<string>();
  opener: Opener | undefined;
  hasMarkupInLink = false;
  private readonly trail: string[] = [];

  override visitExport(unit: SourceUnit, name: string, use: Use): void {
    this.trail.push(readerName(unit, name));
    super.visitExport(unit, name, use);
    this.trail.pop();
  }

  protected override visitReference(
    unit: SourceUnit,
    node: ts.Identifier,
    target: Target,
  ): void {
    if (!target || isImported(target)) {
      super.visitReference(unit, node, target);
      return;
    }
    // WHY: an inline action is an entry point of its own, so its work is reported under its name.
    if (!isInlineAction(target)) {
      this.trail.push(node.text);
      super.visitReference(unit, node, target);
      this.trail.pop();
    }
  }

  protected takesImport(imported: ImportedValue): boolean {
    const opener = openerOf(imported);
    if (opener !== undefined) {
      this.opener ??= opener;
      return true;
    }
    if (imported.modulePath !== DATABASE) {
      return false;
    }
    this.reads.add(this.trail.slice(1).at(-1) ?? "");
    return true;
  }

  // WHY: only the function given to an opener runs in the organization of a checked address.
  // The call is not a guard for anything before or after it.
  protected override isLeftOut(unit: SourceUnit, node: ts.Node): boolean {
    const call = node.parent;
    if (!ts.isCallExpression(call) || call.arguments[1] !== node) {
      return false;
    }
    const callee = importedBy(unit, call.expression);
    if (callee === undefined || openerOf(callee) === undefined) {
      return false;
    }
    this.hasMarkupInLink ||= hasMarkup(givenFunction(unit, node));
    return true;
  }
}

function entriesOf(unit: SourceUnit): PublicEntry[] {
  const { path, sourceFile } = unit;
  const entries: PublicEntry[] = [];
  const isRoute = path.startsWith(APP_DIRECTORY) && ROUTE_FILE.test(path);
  if (openerOfPage(path) !== undefined || isActionFile(unit) || isRoute) {
    const names = sourceFile.statements
      .flatMap((statement) => exportedNames(statement, new Map()))
      .map(({ name }) => name);
    for (const name of unique(names)) {
      entries.push({
        name,
        start: (walk) => walk.visitExport(unit, name, { called: true }),
      });
    }
  }
  const visit = (node: ts.Node) => {
    if (isInlineAction(node)) {
      entries.push({
        name: inlineActionName(node),
        start: (walk) => walk.visitFunction(unit, node),
      });
    }
    ts.forEachChild(node, visit);
  };
  visit(sourceFile);
  return entries;
}

function problemsIn(unit: SourceUnit, unitOf: UnitOf): string[] {
  return entriesOf(unit).flatMap(({ name, start }) => {
    const walk = new PublicWalk(unitOf);
    start(walk);
    const opener = openerOfPage(unit.path) ?? walk.opener;
    if (opener === undefined) {
      return [];
    }
    const entry = `${unit.path}#${name}`;
    const problems = [...walk.reads].map((reader) => {
      const through = reader === "" ? "" : ` through ${reader}`;
      return `${entry} uses the database${through} outside of the function given to ${opener.name}. Move this work into that function: nothing else runs in the organization of ${opener.gives}.`;
    });
    if (walk.hasMarkupInLink) {
      problems.push(
        `${entry} returns a part of the page from the function given to ${opener.name}. Return data and render it after the call: components run later, outside of the organization of ${opener.owner}.`,
      );
    }
    return problems;
  });
}

export function findUnprotectedPublicWork(
  files: ReadonlyMap<string, string>,
): string[] {
  const unitOf = unitReader(files);
  return [...files]
    .filter(
      ([path, source]) =>
        openerOfPage(path) !== undefined ||
        ROUTE_FILE.test(path) ||
        source.includes(USE_SERVER),
    )
    .flatMap(([path]) => {
      const unit = unitOf(path);
      return unit === undefined ? [] : problemsIn(unit, unitOf);
    });
}
