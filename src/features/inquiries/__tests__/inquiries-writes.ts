import { assignInquiryCommand } from "../services/commands/assign-inquiry-command";
import { changeFormAddressCommand } from "../services/commands/change-form-address-command";
import { changeStatusCommand } from "../services/commands/change-status-command";
import { closeFormCommand } from "../services/commands/close-form-command";
import { createFormCommand } from "../services/commands/create-form-command";
import { openFormCommand } from "../services/commands/open-form-command";
import { saveNoteCommand } from "../services/commands/save-note-command";
import { submitInquiryCommand } from "../services/commands/submit-inquiry-command";
import { updateFormCommand } from "../services/commands/update-form-command";
import { ADDRESS, FORM_INPUT, ORG_A, OTHER_KEY } from "./inquiries-data";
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
import { seedInquiry, storedHistory } from "./inquiry-work-fixture";

const forms = { open: "", closed: "" };
const work = { inquiry: "", owner: "" };

export async function seedFormsToWrite(): Promise<void> {
  const { olga } = await createWorld();
  forms.open = await seedForm(ORG_A);
  forms.closed = await seedForm(ORG_A, { key: OTHER_KEY, closedAt: SAVED_AT });
  work.inquiry = await seedInquiry(ORG_A, forms.open);
  work.owner = olga.id;
  await signInAs(olga, ORG_A);
}

const FORM_CHANGED = "inquiries.form-changed";

export const WRITES: [string, string, () => Promise<{ success: boolean }>][] = [
  ["createForm", FORM_CHANGED, () => createFormCommand(FORM_INPUT)],
  [
    "updateForm",
    FORM_CHANGED,
    () =>
      updateFormCommand({
        ...FORM_INPUT,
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
  [
    "changeStatus",
    "inquiries.status-changed",
    () =>
      changeStatusCommand({
        recordId: work.inquiry,
        transition: "start",
        from: "new",
      }),
  ],
  [
    "assignInquiry",
    "inquiries.assigned",
    () => assignInquiryCommand({ id: work.inquiry, ownerId: work.owner }),
  ],
  [
    "saveNote",
    "inquiries.note-saved",
    () => saveNoteCommand({ id: work.inquiry, note: "Call", noteBefore: null }),
  ],
];

export async function storedEverything() {
  return {
    forms: await storedForms(),
    inquiries: await storedInquiries(),
    history: await storedHistory(),
  };
}
