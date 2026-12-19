import { z } from "zod";
import { passwordMinLength } from "@/shared/lib/app/password-min-length";
import { userNameSchema } from "@/shared/lib/auth/user-profile-rules";

export const forgotPasswordSchema = z.object({
  email: z.email(),
});

export const signInSchema = z.object({
  email: z.email(),
  password: z.string().min(1),
});

export function passwordSchemas(minLength: number) {
  const signUpSchema = z.object({
    name: userNameSchema,
    email: z.email(),
    password: z.string().min(minLength),
  });

  const resetPasswordSchema = z
    .object({
      password: z.string().min(minLength),
      confirm: z.string().min(minLength),
    })
    .refine((data) => data.password === data.confirm, {
      path: ["confirm"],
      message: "passwords_mismatch",
    });

  const changePasswordSchema = z
    .object({
      currentPassword: z.string().min(1),
      newPassword: z.string().min(minLength),
      confirmPassword: z.string().min(minLength),
    })
    .refine((data) => data.newPassword === data.confirmPassword, {
      path: ["confirmPassword"],
      message: "passwords_mismatch",
    });

  const initialAccountSchema = z
    .object({
      name: z.string().min(1),
      email: z.email(),
      password: z.string().min(minLength),
      confirmPassword: z.string().min(minLength),
    })
    .refine((data) => data.password === data.confirmPassword, {
      path: ["confirmPassword"],
      message: "passwords_mismatch",
    });

  return {
    signUpSchema,
    resetPasswordSchema,
    changePasswordSchema,
    initialAccountSchema,
  };
}

export const {
  signUpSchema,
  resetPasswordSchema,
  changePasswordSchema,
  initialAccountSchema,
} = passwordSchemas(passwordMinLength());

export type ForgotPasswordValues = z.infer<typeof forgotPasswordSchema>;
export type SignInValues = z.infer<typeof signInSchema>;
export type SignUpValues = z.infer<typeof signUpSchema>;
export type ResetPasswordValues = z.infer<typeof resetPasswordSchema>;
export type ChangePasswordValues = z.infer<typeof changePasswordSchema>;
export type InitialAccountValues = z.infer<typeof initialAccountSchema>;
