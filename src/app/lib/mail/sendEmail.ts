import type { ReactElement } from "react";
import { resend } from "./client.js";
import ResetPasswordEmail from "./templates/ResetPasswordEmail.js";
import VerificationEmail from "./templates/VerificationEmail.js";

const FROM_ADDRESS = "BloodFlow <support@bloodflow.sayemtech.com>";

type SendEmailResult = { success: boolean; message: string };

type SendEmailOptions = {
  to: string;
  subject: string;
  react: ReactElement;
  successMessage: string;
  failureMessage: string;
};

async function sendEmail({
  to,
  subject,
  react,
  successMessage,
  failureMessage,
}: SendEmailOptions): Promise<SendEmailResult> {
  try {
    await resend.emails.send({ from: FROM_ADDRESS, to, subject, react });
    return { success: true, message: successMessage };
  } catch (error) {
    console.error(`${failureMessage}:`, error);
    return { success: false, message: failureMessage };
  }
}

export function sendVerificationEmail(props: {
  email: string;
  username: string;
  otp: string;
}) {
  return sendEmail({
    to: props.email,
    subject: "BloodFlow: Verify your email address",
    react: VerificationEmail({ username: props.username, otp: props.otp }),
    successMessage: "Verification email sent successfully",
    failureMessage: "Failed to send verification email",
  });
}

export function sendResetPasswordEmail(props: {
  email: string;
  username: string;
  resetLink: string;
}) {
  return sendEmail({
    to: props.email,
    subject: "BloodFlow: Reset your password",
    react: ResetPasswordEmail({
      username: props.username,
      resetLink: props.resetLink,
    }),
    successMessage: "Reset email sent successfully",
    failureMessage: "Failed to send reset password email",
  });
}
