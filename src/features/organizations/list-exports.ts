import gatoConfig from "@/gato.config";
import { defaultLocale } from "@/i18n/config";
import { defineListExport } from "@/shared/lib/list/list-export";
import { labelCatalog, roleLabel } from "./components/role-label";
import { memberList } from "./services/member-list";

const catalog = labelCatalog(gatoConfig);

export const listExports = [
  defineListExport({
    key: "organizations.members",
    source: memberList,
    permission: "organizations.export-members",
    columns: [
      { key: "name", type: "text", value: (row) => row.name },
      { key: "email", type: "text", value: (row) => row.email },
      {
        key: "role",
        type: "text",
        value: ({ role }, { locale, text }) =>
          roleLabel({
            role,
            locale,
            defaultLocale,
            catalog,
            t: (key, values) => text(`organizations.${key}`, values),
          }),
      },
      {
        key: "status",
        type: "text",
        value: ({ suspended }, { text }) =>
          text(
            suspended
              ? "organizations.member-suspended"
              : "organizations.member-status-active",
          ),
      },
      {
        key: "joined-at",
        type: "moment",
        value: ({ joinedAt }) => new Date(joinedAt),
      },
    ],
  }),
];
