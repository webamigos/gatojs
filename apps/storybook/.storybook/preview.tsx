import type { Preview } from "@storybook/nextjs-vite";
import { NextIntlClientProvider } from "next-intl";
import { ThemeProvider } from "next-themes";
import { useLayoutEffect } from "react";
import coreEn from "@/app/messages/en.json";
import corePl from "@/app/messages/pl.json";
import apiKeysEn from "@/features/api-keys/i18n/en.json";
import apiKeysPl from "@/features/api-keys/i18n/pl.json";
import auditLogsEn from "@/features/audit-logs/i18n/en.json";
import auditLogsPl from "@/features/audit-logs/i18n/pl.json";
import dashboardEn from "@/features/dashboard/i18n/en.json";
import dashboardPl from "@/features/dashboard/i18n/pl.json";
import jobsEn from "@/features/jobs/i18n/en.json";
import jobsPl from "@/features/jobs/i18n/pl.json";
import usersEn from "@/features/users/i18n/en.json";
import usersPl from "@/features/users/i18n/pl.json";
import webhooksEn from "@/features/webhooks/i18n/en.json";
import webhooksPl from "@/features/webhooks/i18n/pl.json";
import { fontVariables } from "@/gato.fonts";
import { TimezoneProvider } from "@/shared/components/timezone/timezone-provider";
import "@/app/globals.css";

const MESSAGES = {
  en: {
    ...coreEn,
    "api-keys": apiKeysEn,
    "audit-logs": auditLogsEn,
    dashboard: dashboardEn,
    jobs: jobsEn,
    users: usersEn,
    webhooks: webhooksEn,
  },
  pl: {
    ...corePl,
    "api-keys": apiKeysPl,
    "audit-logs": auditLogsPl,
    dashboard: dashboardPl,
    jobs: jobsPl,
    users: usersPl,
    webhooks: webhooksPl,
  },
};
const TIMEZONE = "Europe/Warsaw";
// WHY: next-themes renders a script, and React reports every runnable script rendered in a browser.
const NOT_RUNNABLE = { type: "application/json" };

const preview: Preview = {
  tags: ["autodocs"],
  parameters: {
    layout: "centered",
    nextjs: { appDirectory: true },
    options: {
      storySort: { order: ["Introduction", "UI", "Fields", "Lists", "Layout"] },
    },
  },
  globalTypes: {
    locale: {
      description: "Language of the components",
      toolbar: {
        icon: "globe",
        items: [
          { value: "en", title: "English" },
          { value: "pl", title: "Polski" },
        ],
        dynamicTitle: true,
      },
    },
    theme: {
      description: "Theme of the components",
      toolbar: {
        icon: "contrast",
        items: [
          { value: "light", title: "Light" },
          { value: "dark", title: "Dark" },
        ],
        dynamicTitle: true,
      },
    },
  },
  initialGlobals: { locale: "en", theme: "light" },
  decorators: [
    (Story, { globals }) => {
      const locale = globals.locale === "pl" ? "pl" : "en";
      const theme = globals.theme === "dark" ? "dark" : "light";
      useLayoutEffect(() => {
        const page = document.documentElement;
        page.lang = locale;
        page.classList.toggle("dark", theme === "dark");
        page.classList.add(...fontVariables.split(" "));
      }, [locale, theme]);
      return (
        <ThemeProvider
          attribute="class"
          forcedTheme={theme}
          scriptProps={NOT_RUNNABLE}
        >
          <NextIntlClientProvider
            key={locale}
            locale={locale}
            messages={MESSAGES[locale]}
            timeZone={TIMEZONE}
          >
            <TimezoneProvider timezone={TIMEZONE}>
              <div className="bg-background p-6 text-foreground">
                <Story />
              </div>
            </TimezoneProvider>
          </NextIntlClientProvider>
        </ThemeProvider>
      );
    },
  ],
};

export default preview;
