import nodemailer, { type Transporter } from "nodemailer";
import type { SmtpOptions } from "@gatojs/env";

let smtpTransport: Transporter | null = null;

export function getSmtpTransport(settings: string | SmtpOptions): Transporter {
  smtpTransport ??= nodemailer.createTransport(settings);
  return smtpTransport;
}
