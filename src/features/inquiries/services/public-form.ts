import type { PublicForm } from "../contracts/form.types";

export async function publicFormAt(
  _address: string,
): Promise<PublicForm | null> {
  throw new Error("not implemented");
}
