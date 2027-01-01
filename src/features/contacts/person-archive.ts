import { defineArchive } from "@/shared/lib/archive/define-archive";

export const personArchive = defineArchive({
  key: "contacts.person",
  model: "Person",
});
