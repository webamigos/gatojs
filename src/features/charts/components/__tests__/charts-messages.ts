import coreEn from "@/app/messages/en.json";
import corePl from "@/app/messages/pl.json";
import chartsEn from "../../i18n/en.json";
import chartsPl from "../../i18n/pl.json";

export type ChartsLocale = "en" | "pl";

export const chartsMessages = {
  en: { ...coreEn, charts: chartsEn },
  pl: { ...corePl, charts: chartsPl },
};
