import { changeFormAddressCommand } from "../services/commands/change-form-address-command";
import { closeFormCommand } from "../services/commands/close-form-command";
import { createFormCommand } from "../services/commands/create-form-command";
import { openFormCommand } from "../services/commands/open-form-command";
import { submitInquiryCommand } from "../services/commands/submit-inquiry-command";
import { updateFormCommand } from "../services/commands/update-form-command";
import { ADDRESS, FORM_FIELDS, ORG_A, OTHER_KEY } from "./inquiries-data";
import {
  createWorld,
  inquiryInput,
  SAVED_AT,
  SAVED_VERSION,
  seedForm,
  signInAs,
  storedForms,
  storedInquiries,
} from "./inquiries-fixture";

const forms = { open: "", closed: "" };

export async function seedFormsToWrite(): Promise<void> {
  const { olga } = await createWorld();
  forms.open = await seedForm(ORG_A);
  forms.closed = await seedForm(ORG_A, { key: OTHER_KEY, closedAt: SAVED_AT });
  await signInAs(olga, ORG_A);
}

const FORM_CHANGED = "inquiries.form-changed";

export const WRITES: [string, string, () => Promise<{ success: boolean }>][] = [
  ["createForm", FORM_CHANGED, () => createFormCommand(FORM_FIELDS)],
  [
    "updateForm",
    FORM_CHANGED,
    () =>
      updateFormCommand({
        ...FORM_FIELDS,
        id: forms.open,
        version: SAVED_VERSION,
      }),
  ],
  [
    "changeFormAddress",
    FORM_CHANGED,
    () => changeFormAddressCommand({ id: forms.open }),
  ],
  ["closeForm", FORM_CHANGED, () => closeFormCommand({ id: forms.open })],
  ["openForm", FORM_CHANGED, () => openFormCommand({ id: forms.closed })],
  [
    "submitInquiry",
    "inquiries.received",
    () => submitInquiryCommand(ADDRESS, inquiryInput()),
  ],
];

export async function storedEverything() {
  return { forms: await storedForms(), inquiries: await storedInquiries() };
}
