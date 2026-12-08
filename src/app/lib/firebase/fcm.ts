import { cert, getApps, initializeApp, type App } from "firebase-admin/app";
import { getMessaging } from "firebase-admin/messaging";
import { config } from "../../config/config.js";

// undefined = not tried yet, null = not configured / failed to initialise.
let app: App | null | undefined;

const getFirebaseApp = (): App | null => {
  if (app !== undefined) return app;

  const raw = config.firebase_service_account?.trim();
  if (!raw) {
    console.warn(
      "[fcm] FIREBASE_SERVICE_ACCOUNT is not set. Push notifications are disabled.",
    );
    return (app = null);
  }

  try {
    const json = raw.startsWith("{")
      ? raw
      : Buffer.from(raw, "base64").toString("utf8");
    const account = JSON.parse(json);
    // Env vars often store the key with literal "\n" sequences.
    if (typeof account.private_key === "string") {
      account.private_key = account.private_key.replace(/\\n/g, "\n");
    }
    app = getApps()[0] ?? initializeApp({ credential: cert(account) });
  } catch (err) {
    console.error("[fcm] Could not initialise Firebase Admin:", err);
    app = null;
  }
  return app;
};

export type PushMessage = {
  token: string;
  title: string;
  body: string;
  data: Record<string, string>;
  // Urgent = emergency channel, high priority, short lifetime. Default true.
  urgent?: boolean;
};

export type PushResult = {
  sent: number;
  failed: number;
  // Tokens FCM says are dead; the caller should delete them.
  invalidTokens: string[];
};

const DEAD_TOKEN_CODES = new Set([
  "messaging/registration-token-not-registered",
  "messaging/invalid-registration-token",
]);

const CHUNK_SIZE = 500; // FCM sendEach limit

export const EMERGENCY_CHANNEL_ID = "emergency";
// Ordinary blood-request notices (not an emergency). Created by the app.
export const REQUESTS_CHANNEL_ID = "blood_requests";

export const sendPush = async (messages: PushMessage[]): Promise<PushResult> => {
  const result: PushResult = { sent: 0, failed: 0, invalidTokens: [] };
  if (messages.length === 0) return result;

  const firebase = getFirebaseApp();
  if (!firebase) {
    result.failed = messages.length;
    return result;
  }
  const fcm = getMessaging(firebase);

  for (let i = 0; i < messages.length; i += CHUNK_SIZE) {
    const chunk = messages.slice(i, i + CHUNK_SIZE);
    try {
      const response = await fcm.sendEach(
        chunk.map((m) => {
          const urgent = m.urgent !== false;
          return {
            token: m.token,
            notification: { title: m.title, body: m.body },
            data: m.data,
            android: {
              priority: urgent ? ("high" as const) : ("normal" as const),
              // Urgent alerts are stale after 30 minutes; ordinary ones last longer.
              ttl: (urgent ? 30 * 60 : 6 * 60 * 60) * 1000,
              notification: {
                channelId: urgent ? EMERGENCY_CHANNEL_ID : REQUESTS_CHANNEL_ID,
                priority: urgent ? ("max" as const) : ("high" as const),
                sound: "default",
              },
            },
          };
        }),
      );
      response.responses.forEach((r, idx) => {
        if (r.success) {
          result.sent += 1;
          return;
        }
        result.failed += 1;
        const code = r.error?.code;
        if (code && DEAD_TOKEN_CODES.has(code)) {
          result.invalidTokens.push(chunk[idx].token);
        }
      });
    } catch (err) {
      console.error("[fcm] sendEach failed:", err);
      result.failed += chunk.length;
    }
  }
  return result;
};
