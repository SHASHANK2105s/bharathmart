import { prisma } from "./prisma";
import { NotificationType } from "@prisma/client";
import { sendPush } from "../utils/pushAdapter";

type NotifyInput = {
  userId: string;
  // Sourced from the Prisma-generated enum (prisma/schema.prisma) instead of
  // a hand-duplicated string union, so adding a new NotificationType value
  // to the schema doesn't silently go stale here again.
  type: NotificationType;
  message: string;
  link?: string;
};

// Fire-and-forget in-app notification. Never throws into the caller's flow —
// a notification failing to write shouldn't fail the order/review/etc. it's
// attached to (same fire-and-forget pattern as sendEmail elsewhere).
//
// Phase 1 (push notifications): every call site below already gets a real
// push for free now, in addition to the in-app row — new order, quotation
// received/accepted/rejected, question answered, review reply, trust badge
// status, saved-search/buy-requirement matches, chat messages, boost
// expiry. No call site needed to change; this is the one place that talks
// to pushAdapter.ts.
export async function notify({ userId, type, message, link }: NotifyInput) {
  try {
    await prisma.notification.create({ data: { userId, type, message, link } });
  } catch (err: any) {
    // eslint-disable-next-line no-console
    console.warn(`[notify] Failed to persist in-app notification for user=${userId} type=${type}:`, err?.message || err);
  }

  try {
    const pref = await prisma.notificationPreference.findUnique({
      where: { userId_category: { userId, category: type } },
    });
    if (pref && !pref.pushEnabled) return;

    await sendPush(userId, { title: notificationTitle(type), body: message, link, type });
  } catch (err: any) {
    // eslint-disable-next-line no-console
    console.warn(`[notify] Push dispatch error for user=${userId} type=${type}:`, err?.message || err);
  }
}

// Short, human category label for the push notification's title bar (the
// in-app Notification list just shows `message` directly — this is push-only,
// since a bare push with no title reads as broken on both Android and iOS).
function notificationTitle(type: NotificationType): string {
  switch (type) {
    case "ORDER_STATUS":
      return "Order update";
    case "INQUIRY_REPLY":
      return "New reply to your inquiry";
    case "PRICE_DROP":
      return "Price drop";
    case "REVIEW_REPLY":
      return "New review reply";
    case "QUESTION_ANSWERED":
      return "Your question was answered";
    case "QUOTATION_RECEIVED":
      return "New quotation";
    case "QUOTATION_ACCEPTED":
      return "Quotation accepted";
    case "QUOTATION_REJECTED":
      return "Quotation rejected";
    case "TRUST_BADGE_STATUS":
      return "Trust badge update";
    case "SAVED_SEARCH_MATCH":
      return "New match for your saved search";
    case "BUY_REQUIREMENT_MATCH":
      return "New supplier match";
    case "MESSAGE_RECEIVED":
      return "New message";
    case "BOOST_EXPIRING":
      return "Boost expiring soon";
    default:
      return "BharathMart";
  }
}
