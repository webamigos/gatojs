import { defineArchive } from "@/shared/lib/archive/define-archive";

export const requestArchive = defineArchive({
  key: "requests.request",
  model: "Request",
  reason: "optional",
});
