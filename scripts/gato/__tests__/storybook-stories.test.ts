// @vitest-environment node
import { fc, test } from "@fast-check/vitest";
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  componentStoryGaps,
  exportedComponents,
  storyImportProblems,
} from "../storybook-stories";

const repoRoot = path.resolve(import.meta.dirname, "../../..");
const STORIES_DIRECTORY = "apps/storybook/stories";
const COMPONENT_DIRECTORIES = [
  "src/components/ui",
  "src/shared/components/fields",
];
const COMPONENTS_WITHOUT_STORY = {
  "src/components/ui/column-visibility-provider.tsx":
    "A context with the saved columns: it draws nothing of its own.",
};

const BADGE = {
  file: "src/components/ui/badge.tsx",
  source: "export function Badge() { return <span />; }",
};
const BADGE_STORY = {
  file: "apps/storybook/stories/badge.stories.tsx",
  source: 'import { Badge } from "@/components/ui/badge";',
};

function story(source: string) {
  return { file: "apps/storybook/stories/x.stories.tsx", source };
}

describe("exportedComponents", () => {
  it.each([
    ["export function Badge() { return <span />; }", ["Badge"]],
    ["export function Table<T>(p: { rows: T[] }) { return null; }", ["Table"]],
    ["export const Badge = () => <span />;", ["Badge"]],
    ["export const Badge = forwardRef(BadgeBase);", ["Badge"]],
    ["export default function Badge() { return <span />; }", ["Badge"]],
    ["function Badge() { return <span />; }\nexport default Badge;", ["Badge"]],
    [
      "function A() { return null; }\nfunction B() { return null; }\nexport { A, B };",
      ["A", "B"],
    ],
    ["function Base() { return null; }\nexport { Base as Badge };", ["Badge"]],
    ['export { Badge } from "./badge-base";', ["Badge"]],
    [
      'const badgeVariants = cva("a");\nfunction Badge() { return null; }\nexport { Badge, badgeVariants };',
      ["Badge"],
    ],
  ])("finds the components of %s", (source, expected) => {
    expect(exportedComponents(source)).toEqual(expected);
  });

  it.each([
    "function Badge() { return <span />; }",
    "export interface BadgeProps { title: string }",
    "export type BadgeProps = { title: string };",
    'export type { Badge } from "./badge-base";',
    'export { type Badge } from "./badge-base";',
    "export function useBadge() { return null; }",
    'export const badgeVariants = cva("a");',
    "export const MAX_BADGES = 3;",
    "// export function Badge() {}",
    'const text = "export function Badge() {}";',
    "",
  ])("finds no component in %s", (source) => {
    expect(exportedComponents(source)).toEqual([]);
  });
});

describe("componentStoryGaps", () => {
  it("accepts a component whose file a story imports", () => {
    expect(
      componentStoryGaps({
        components: [BADGE],
        stories: [BADGE_STORY],
        exceptions: {},
      }),
    ).toEqual([]);
  });

  it("names a new component without a story", () => {
    expect(
      componentStoryGaps({
        components: [
          BADGE,
          {
            file: "src/shared/components/fields/color-field.tsx",
            source: "export const ColorField = () => <input />;",
          },
        ],
        stories: [BADGE_STORY],
        exceptions: {},
      }),
    ).toEqual(["src/shared/components/fields/color-field.tsx: no story"]);
  });

  it("asks for no story of a file without a component", () => {
    expect(
      componentStoryGaps({
        components: [
          {
            file: "src/components/ui/use-badge.tsx",
            source: "export function useBadge() { return null; }",
          },
        ],
        stories: [],
        exceptions: {},
      }),
    ).toEqual([]);
  });

  it.each([
    'import type { BadgeProps } from "@/components/ui/badge";',
    'import { type BadgeProps } from "@/components/ui/badge";',
    'import { BadgeGroup } from "@/components/ui/badge-group";',
    'import { badge } from "@/components/ui";',
    'import { Badge } from "@/shared/components/fields/badge";',
    '// import { Badge } from "@/components/ui/badge";',
    "const code = 'import { Badge } from \"@/components/ui/badge\";';",
  ])("does not count %s as a story of the badge", (source) => {
    expect(
      componentStoryGaps({
        components: [BADGE],
        stories: [story(source)],
        exceptions: {},
      }),
    ).toEqual(["src/components/ui/badge.tsx: no story"]);
  });

  it("counts a component imported next to a type", () => {
    expect(
      componentStoryGaps({
        components: [BADGE],
        stories: [
          story(
            'import { Badge, type BadgeProps } from "@/components/ui/badge";',
          ),
        ],
        exceptions: {},
      }),
    ).toEqual([]);
  });

  it("accepts a component with a reason", () => {
    expect(
      componentStoryGaps({
        components: [BADGE],
        stories: [],
        exceptions: { "src/components/ui/badge.tsx": "It draws nothing." },
      }),
    ).toEqual([]);
  });

  it.each(["", "   "])("refuses the empty reason '%s'", (reason) => {
    expect(
      componentStoryGaps({
        components: [BADGE],
        stories: [],
        exceptions: { "src/components/ui/badge.tsx": reason },
      }),
    ).toEqual(["src/components/ui/badge.tsx: exception without a reason"]);
  });

  it("refuses an exception for a file that is gone", () => {
    expect(
      componentStoryGaps({
        components: [BADGE],
        stories: [BADGE_STORY],
        exceptions: { "src/components/ui/gone.tsx": "It draws nothing." },
      }),
    ).toEqual(["src/components/ui/gone.tsx: exception without a component"]);
  });

  it("refuses an exception for a file that exports no component any more", () => {
    expect(
      componentStoryGaps({
        components: [
          {
            file: "src/components/ui/badge.tsx",
            source: "export function useBadge() { return null; }",
          },
        ],
        stories: [],
        exceptions: { "src/components/ui/badge.tsx": "It draws nothing." },
      }),
    ).toEqual(["src/components/ui/badge.tsx: exception without a component"]);
  });

  it("refuses an exception for a component that has a story", () => {
    expect(
      componentStoryGaps({
        components: [BADGE],
        stories: [BADGE_STORY],
        exceptions: { "src/components/ui/badge.tsx": "It draws nothing." },
      }),
    ).toEqual([
      "src/components/ui/badge.tsx: exception although it has a story",
    ]);
  });

  test.prop([
    fc.stringMatching(/^[a-z]{1,8}$/),
    fc.stringMatching(/^-[a-z]{1,8}$/),
  ])(
    "a story of a component never covers one with a longer name",
    (name, suffix) => {
      expect(
        componentStoryGaps({
          components: [
            { ...BADGE, file: `src/components/ui/${name}.tsx` },
            { ...BADGE, file: `src/components/ui/${name}${suffix}.tsx` },
          ],
          stories: [story(`import { Badge } from "@/components/ui/${name}";`)],
          exceptions: {},
        }),
      ).toEqual([`src/components/ui/${name}${suffix}.tsx: no story`]);
    },
  );
});

describe("storyImportProblems", () => {
  it("accepts the app, react, lucide-react and Storybook", () => {
    expect(
      storyImportProblems(
        story(
          [
            'import { useState } from "react";',
            'import { Plus } from "lucide-react";',
            'import type { Meta, StoryObj } from "@storybook/nextjs-vite";',
            'import { fn } from "storybook/test";',
            'import { Button } from "@/components/ui/button";',
            'import type { DayRange } from "@/shared/lib/list/day-range";',
          ].join("\n"),
        ),
      ),
    ).toEqual([]);
  });

  it.each([
    ['import Link from "next/link";', "next/link"],
    ['import { z } from "zod";', "zod"],
    ['import type { Session } from "better-auth";', "better-auth"],
    ['import { readFile } from "node:fs/promises";', "node:fs/promises"],
    ['import { createPortal } from "react-dom";', "react-dom"],
    ['import { useForm } from "react-hook-form";', "react-hook-form"],
    [
      'import { DynamicIcon } from "lucide-react/dynamic";',
      "lucide-react/dynamic",
    ],
    ['import { rows } from "./rows";', "./rows"],
    [
      'import { Button } from "../../../src/components/ui/button";',
      "../../../src/components/ui/button",
    ],
    ['import "server-only";', "server-only"],
    ['export { rows } from "date-fns";', "date-fns"],
    ['const zod = await import("zod");', "zod"],
    ['const zod = require("zod");', "zod"],
    ['import { x } from "storybook-dark-mode";', "storybook-dark-mode"],
  ])("refuses %s", (source, specifier) => {
    expect(storyImportProblems(story(source))).toEqual([
      `apps/storybook/stories/x.stories.tsx: imports ${specifier}`,
    ]);
  });

  it.each([
    ['import { prisma } from "@/shared/lib/prisma";', "@/shared/lib/prisma"],
    [
      'import { getOrgContext } from "@/shared/lib/auth/org-context";',
      "@/shared/lib/auth/org-context",
    ],
    [
      'import { listUsers } from "@/features/users/services/queries/list-users";',
      "@/features/users/services/queries/list-users",
    ],
    [
      'import { banUser } from "@/features/users/services/commands/ban-user";',
      "@/features/users/services/commands/ban-user",
    ],
  ])("refuses the server code of %s", (source, specifier) => {
    expect(storyImportProblems(story(source))).toEqual([
      `apps/storybook/stories/x.stories.tsx: imports ${specifier}`,
    ]);
  });

  it.each([
    'const rows = await fetch("/api/rows");',
    `const rows = await ${"window"}.fetch("/api/rows");`,
    'const rows = await globalThis.fetch("/api/rows");',
  ])("refuses the request of %s", (source) => {
    expect(storyImportProblems(story(source))).toEqual([
      "apps/storybook/stories/x.stories.tsx: calls fetch",
    ]);
  });

  it.each([
    '// import { z } from "zod";',
    "const code = 'import { z } from \"zod\";';",
    'const code = "fetch(1)";',
    "const rows = fetchOptions();",
  ])("accepts %s", (source) => {
    expect(storyImportProblems(story(source))).toEqual([]);
  });

  it("names every problem in the order of the file", () => {
    expect(
      storyImportProblems(
        story('import { z } from "zod";\nimport Link from "next/link";'),
      ),
    ).toEqual([
      "apps/storybook/stories/x.stories.tsx: imports zod",
      "apps/storybook/stories/x.stories.tsx: imports next/link",
    ]);
  });
});

describe("the stories of this repository", () => {
  const readSource = (file: string) => ({
    file,
    source: fs.readFileSync(path.join(repoRoot, file), "utf8"),
  });

  const components = COMPONENT_DIRECTORIES.flatMap((directory) =>
    fs
      .readdirSync(path.join(repoRoot, directory))
      .filter((name) => name.endsWith(".tsx"))
      .map((name) => readSource(`${directory}/${name}`)),
  );

  function storyFolderFiles() {
    const directory = path.join(repoRoot, STORIES_DIRECTORY);
    return fs
      .readdirSync(directory, { recursive: true, encoding: "utf8" })
      .filter((name) => /\.tsx?$/.test(name))
      .map((name) =>
        readSource(`${STORIES_DIRECTORY}/${name.split(path.sep).join("/")}`),
      );
  }

  it("are asked for from the components of both folders", () => {
    const withComponents = components
      .filter(({ source }) => exportedComponents(source).length > 0)
      .map(({ file }) => file);
    expect(withComponents).toEqual(
      expect.arrayContaining([
        "src/components/ui/button.tsx",
        "src/components/ui/data-table.tsx",
        "src/shared/components/fields/searchable-select.tsx",
      ]),
    );
  });

  it("cover every component or have a reason", () => {
    expect(
      componentStoryGaps({
        components,
        stories: storyFolderFiles().filter(({ file }) =>
          file.endsWith(".stories.tsx"),
        ),
        exceptions: COMPONENTS_WITHOUT_STORY,
      }),
    ).toEqual([]);
  });

  it("import only what a story may import and ask no server", () => {
    const files = storyFolderFiles();
    expect(files.map(({ file }) => file)).toContain(
      "apps/storybook/stories/button.stories.tsx",
    );
    expect(files.flatMap(storyImportProblems)).toEqual([]);
  });
});
