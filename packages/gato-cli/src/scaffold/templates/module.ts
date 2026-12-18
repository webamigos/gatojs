const NAV_ORDER = 100;

function navBlock(feature: string, icon: string): string {
  return `  nav: [
    {
      id: "${feature}.home",
      href: "/${feature}",
      labelKey: "nav",
      icon: "${icon}",
      order: ${NAV_ORDER},
    },
  ],
`;
}

export function moduleTemplate(input: {
  feature: string;
  icon: string;
  withPage: boolean;
}): string {
  const nav = input.withPage
    ? navBlock(input.feature, input.icon)
    : "  nav: [],\n";
  return `import { defineModule } from "@/shared/lib/modules/define-module";

export default defineModule({
  key: "${input.feature}",
${nav}  routePrefixes: ["/${input.feature}"],
  commands: [],
});
`;
}
