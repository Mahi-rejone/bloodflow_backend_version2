import { Resend } from "resend";
import { config } from "../../config/config.js";

export const resend = new Resend(config.resend_api_key);
