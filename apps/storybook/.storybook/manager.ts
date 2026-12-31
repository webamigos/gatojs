import { addons } from "storybook/manager-api";
import { currentTheme, followThemeChoice, onThemeChange } from "./chosen-theme";
import { STORYBOOK_THEMES } from "./theme";

function showTheme(): void {
  const theme = currentTheme();
  addons.setConfig({ theme: STORYBOOK_THEMES[theme] });
  document.documentElement.style.colorScheme = theme;
}

showTheme();
addons.register("gatojs/theme", () => {
  followThemeChoice(addons.getChannel());
  onThemeChange(showTheme);
});
