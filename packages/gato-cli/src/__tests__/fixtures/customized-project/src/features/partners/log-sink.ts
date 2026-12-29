import { defineLogSink } from "@gatojs/observability";

export const logSink = defineLogSink({ name: "partners", write: () => {} });
