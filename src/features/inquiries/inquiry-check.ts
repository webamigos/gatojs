export interface InquiryToCheck {
  formId: string;
  email: string;
  name: string | null;
  phone: string | null;
  company: string | null;
  message: string;
}

export async function checkInquiry(
  _inquiry: InquiryToCheck,
): Promise<"accept" | "reject"> {
  throw new Error("not implemented");
}
