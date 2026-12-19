import {
  defineSignupHandler,
  type SignupHandlerInput,
} from "@/shared/lib/auth/signup-handlers";

export const fixtureSignupRecorder: {
  calls: SignupHandlerInput[];
  onCall: ((input: SignupHandlerInput) => Promise<void>) | null;
} = { calls: [], onCall: null };

export const signupHandler = defineSignupHandler(async (input) => {
  fixtureSignupRecorder.calls.push(input);
  await fixtureSignupRecorder.onCall?.(input);
});
