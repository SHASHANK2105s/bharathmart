// Web Push subscribe/unsubscribe helpers (Phase 1 — push notifications).
// Talks to backend/src/routes/push.routes.ts. The service worker itself
// (src/sw.ts) only displays pushes it's sent — getting a subscription
// registered in the first place is this file's job, called from
// NotificationPreferences.tsx's "Enable notifications" button.

import { api } from "../api/client";

const VAPID_PUBLIC_KEY = import.meta.env.VITE_VAPID_PUBLIC_KEY as string | undefined;

export function isPushSupported(): boolean {
  return "serviceWorker" in navigator && "PushManager" in window && !!VAPID_PUBLIC_KEY;
}

// The Push API wants the VAPID public key as a Uint8Array, but it's
// distributed/copy-pasted as a URL-safe base64 string (that's what
// `web-push generate-vapid-keys` prints) — this is the standard conversion
// every Web Push tutorial uses, no library needed for one function.
function urlBase64ToUint8Array(base64String: string): Uint8Array {
  const padding = "=".repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, "+").replace(/_/g, "/");
  const rawData = window.atob(base64);
  const outputArray = new Uint8Array(rawData.length);
  for (let i = 0; i < rawData.length; i++) outputArray[i] = rawData.charCodeAt(i);
  return outputArray;
}

// Returns the browser's current permission state without prompting —
// used to decide what the "Enable notifications" button should say.
export function getPushPermission(): NotificationPermission | "unsupported" {
  if (!isPushSupported()) return "unsupported";
  return Notification.permission;
}

// Prompts for permission (if not already decided) and registers the
// resulting subscription with the backend. Safe to call again on an
// already-subscribed device — pushManager.subscribe() returns the existing
// subscription instead of creating a duplicate, and push.routes.ts's
// /register upserts on the token, so this is idempotent.
export async function enablePush(): Promise<boolean> {
  if (!isPushSupported()) return false;

  const permission = await Notification.requestPermission();
  if (permission !== "granted") return false;

  const registration = await navigator.serviceWorker.ready;
  const subscription = await registration.pushManager.subscribe({
    userVisibleOnly: true,
    // TS's DOM lib (5.5+) types PushSubscriptionOptionsInit.applicationServerKey
    // as ArrayBufferView<ArrayBuffer> specifically, which a plain
    // `new Uint8Array(...)` doesn't structurally satisfy (its buffer is
    // typed ArrayBufferLike) even though it's valid at runtime — this is a
    // known typings-only mismatch, not a real bug.
    applicationServerKey: urlBase64ToUint8Array(VAPID_PUBLIC_KEY as string) as BufferSource,
  });

  await api.post("/push/register", { token: JSON.stringify(subscription), platform: "WEB" });
  return true;
}

// Unsubscribes this browser both locally (so it stops holding a live
// subscription against the browser's push service) and on the backend
// (deletes the PushToken row) — used by a "Turn off on this device"
// control, distinct from per-category preference toggles which leave the
// device registered but mute specific notification types instead.
export async function disablePush(): Promise<void> {
  if (!("serviceWorker" in navigator)) return;
  const registration = await navigator.serviceWorker.ready;
  const subscription = await registration.pushManager.getSubscription();
  if (!subscription) return;

  const token = JSON.stringify(subscription);
  await subscription.unsubscribe();
  await api.post("/push/unregister", { token });
}

// Used by NotificationPreferences.tsx on mount to show the toggle as
// already-on if this specific browser has a live subscription, without
// needing a round trip — the backend's preference list is per-category,
// not per-device, so "is push enabled on this device" is a client-only
// question.
export async function isSubscribedOnThisDevice(): Promise<boolean> {
  if (!("serviceWorker" in navigator)) return false;
  const registration = await navigator.serviceWorker.getRegistration();
  if (!registration) return false;
  const subscription = await registration.pushManager.getSubscription();
  return !!subscription;
}
