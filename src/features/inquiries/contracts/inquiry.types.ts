export interface NewInquiry {
  formId: string;
  email: string;
  name: string | null;
  phone: string | null;
  company: string | null;
  message: string;
}
