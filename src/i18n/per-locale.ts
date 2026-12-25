import type { ProjectLocale } from "./project-locales";

export type PerLocale<T> = Partial<Record<ProjectLocale, T>>;
