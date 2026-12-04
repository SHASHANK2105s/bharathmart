// Push-delivery adapter — console (default) or real Expo Push + Web Push,
// selected by PUSH_PROVIDER, same one-file/env-var-switch pattern as
// paymentAdapter.ts/shippingAdapter.ts/emailAdapter.ts.
//
// Leave PUSH_PROVIDER unset (default "console") for local dev/demo — every
// push just logs to this server's terminal instead of hitting a real push
// service, so the rest of the notification flow (preferences, token
// storage, the notify() call sites) is fully exercisable with no
// third-party account. Set PUSH_PROVIDER="real" to actually deliver:
//
//   - ANDROID / IOS tokens go out via Expo's push service (expo-server-sdk).
//     This is deliberately NOT raw Firebase Cloud Messaging — the mobile
//     app under mobile/ is a plain Expo Go / EAS app with no
//     google-services.json or Apple push cert wired up, and Expo's own
//     push service is what expo-notifications is built to talk to without
//     either. It sits on top of FCM/APNs under the hood, so a device is
//     still ultimately reached via the same rails the phase spec named —
//     this just means TechnoMart doesn't need its own Firebase project
//     for mobile push to work. If you DO want raw FCM (e.g. to unify
//     analytics in one Firebase console), swap this branch for
//     firebase-admin's messaging().send() — mobile/src/lib/push.js would
//     need to call Notifications.getDevicePushTokenAsync() instead of
//     getExpoPushTokenAsync(), which requires an EAS dev build (Expo Go
//     can't return raw FCM tokens).
//   - WEB tokens (PushSubscription JSON from the browser's Push API) go
//     out via the "web-push" library using VAPID keys — the standard,
//     account-free way to push to a browser tab that isn't open. This IS
//     literally "Web Push" as the phase spec asked for.
//
// NOTE ON VERIFICATION: the "real" branch below was written against
// expo-server-sdk's and web-push's documented APIs but has NOT been
// exercised against a live device/browser in this environment (no network
// access here — see README's Docker "Known gap" note for the same
// limitation elsewhere in this project). Point PUSH_PROVIDER=real at a
// real VAPID key pair + a device that's actually registered a token and
// report back the exact error if anything doesn't match.

import { prisma } from "../lib/prisma";

const provider = process.env.PUSH_PROVIDER || "console";

export interface PushPayload {
  title: string;
  body: string;
  link?: string;
  // NotificationType (see prisma/schema.prisma) as a plain string — carried
  // through so a client that can't/shouldn't rely on `link` (mobile has no
  // web-style router) can still decide what tapping the notification
  // should open. See notify.ts, which is the only caller and always sets
  // this to the NotificationType it was given.
  type?: string;
}

// Lazily constructed so requiring this file never fails just because
// expo-server-sdk/web-push aren't installed yet in a dev environment that
// hasn't run `npm install` since Phase 1 landed, and so PUSH_PROVIDER can
// stay "console" with zero setup.
let expoClient: import("expo-server-sdk").Expo | null = null;
function getExpoClient(): import("expo-server-sdk").Expo {
  if (!expoClient) {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const { Expo } = require("expo-server-sdk");
    expoClient = new Expo();
  }
  return expoClient as import("expo-server-sdk").Expo;
}

let webPushConfigured = false;
function getWebPush() {
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const webpush = require("web-push");
  if (!webPushConfigured) {
    const publicKey = process.env.VAPID_PUBLIC_KEY;
    const privateKey = process.env.VAPID_PRIVATE_KEY;
    if (!publicKey || !privateKey) {
      throw new Error(
        "PUSH_PROVIDER=real requires VAPID_PUBLIC_KEY and VAPID_PRIVATE_KEY — generate a pair with `npx web-push generate-vapid-keys` and see .env.example",
      );
    }
    webpush.setVapidDetails(
      process.env.VAPID_SUBJECT || "mailto:support@technomart.example",
      publicKey,
      privateKey,
    );
    webPushConfigured = true;
  }
  return webpush;
}

// Marks a token disabled (never deleted — see PushToken.disabled's schema
// comment) once its channel confirms it's dead, so future sends stop
// wasting calls on it.
async function disableToken(tokenId: string) {
  try {
    await prisma.pushToken.update({ where: { id: tokenId }, data: { disabled: true } });
  } catch {
    // best-effort only
  }
}

async function sendExpo(tokens: { id: string; token: string }[], payload: PushPayload) {
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const { Expo } = require("expo-server-sdk");
  const client = getExpoClient();
  const valid = tokens.filter((t) => Expo.isExpoPushToken(t.token));
  if (valid.length === 0) return;

  const messages = valid.map((t) => ({
    to: t.token,
    title: payload.title,
    body: payload.body,
    data: { link: payload.link, type: payload.type },
  }));

  const chunks = client.chunkPushNotifications(messages);
  for (const chunk of chunks) {
    try {
      const receipts = await client.sendPushNotificationsAsync(chunk);
      receipts.forEach((receipt: { status: string; details?: { error?: string } }, i: number) => {
        if (receipt.status === "error" && receipt.details?.error === "DeviceNotRegistered") {
          disableToken(valid[i].id);
        }
      });
    } catch {
      // best-effort — a batch failing shouldn't block the caller
    }
  }
}

async function sendWebPush(tokens: { id: string; token: string }[], payload: PushPayload) {
  const webpush = getWebPush();
  const body = JSON.stringify({ title: payload.title, body: payload.body, link: payload.link, type: payload.type });

  await Promise.all(
    tokens.map(async (t) => {
      try {
        const subscription = JSON.parse(t.token);
        await webpush.sendNotification(subscription, body);
      } catch (err: any) {
        // 404/410 = the browser/OS revoked this subscription — nothing left
        // to send to. Any other error (network blip, malformed payload) is
        // left alone so a transient failure doesn't wrongly disable a live
        // token.
        if (err?.statusCode === 404 || err?.statusCode === 410) {
          disableToken(t.id);
        }
      }
    }),
  );
}

// Sends to every active, non-disabled token a user has (across however
// many devices/browsers they're registered on). Fire-and-forget from the
// caller's point of view — never throws, matching notify()'s own
// best-effort contract, since a push failing shouldn't fail the
// order/message/etc. that triggered it.
export async function sendPush(userId: string, payload: PushPayload) {
  if (provider !== "real") {
    // eslint-disable-next-line no-console
    console.log(`[push:console] -> user ${userId}: ${payload.title} — ${payload.body}`);
    return;
  }

  try {
    const tokens = await prisma.pushToken.findMany({
      where: { userId, disabled: false },
      select: { id: true, token: true, platform: true },
    });
    if (tokens.length === 0) return;

    const mobileTokens = tokens.filter((t) => t.platform === "ANDROID" || t.platform === "IOS");
    const webTokens = tokens.filter((t) => t.platform === "WEB");

    await Promise.all([
      mobileTokens.length ? sendExpo(mobileTokens, payload) : Promise.resolve(),
      webTokens.length ? sendWebPush(webTokens, payload) : Promise.resolve(),
    ]);
  } catch {
    // best-effort only — see notify()'s own comment for why this never
    // throws into the caller
  }
}
