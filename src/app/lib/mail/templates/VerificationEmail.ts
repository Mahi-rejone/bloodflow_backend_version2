import { createElement as h } from "react";
import {
  Html,
  Head,
  Font,
  Preview,
  Heading,
  Row,
  Section,
  Text,
  Body,
} from "react-email";

interface VerificationEmailProps {
  username: string;
  otp: string;
}

export default function VerificationEmail({
  username,
  otp,
}: VerificationEmailProps) {
  return h(
    Html,
    { lang: "en", dir: "ltr" },
    h(
      Head,
      null,
      h("title", null, "Verification Code"),
      h(Font, {
        fontFamily: "Roboto",
        fallbackFontFamily: "Verdana",
        webFont: {
          url: "https://fonts.gstatic.com/s/roboto/v27/KFOmCnqEu92Fr1Mu4mxKKTU1Kg.woff2",
          format: "woff2",
        },
        fontWeight: 400,
        fontStyle: "normal",
      }),
    ),
    h(Preview, null, `Here's your verification code: ${otp}`),
    h(
      Body,
      null,
      h(
        Section,
        null,
        h(Row, null, h(Heading, { as: "h2" }, `Hello ${username},`)),
        h(
          Row,
          null,
          h(
            Text,
            null,
            "Thank you for registering. Please use the following verification code to complete your registration:",
          ),
        ),
        h(
          Row,
          null,
          h(
            Text,
            {
              style: {
                fontSize: "32px",
                fontWeight: "bold",
                letterSpacing: "6px",
                textAlign: "center",
              },
            },
            otp,
          ),
        ),
        h(
          Row,
          null,
          h(
            Text,
            null,
            "If you did not request this code, please ignore this email.",
          ),
        ),
      ),
    ),
  );
}
