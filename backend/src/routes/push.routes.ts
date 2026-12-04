import { Router } from "express";
import { z } from "zod";
import { prisma } from "../lib/prisma";
import { AuthedRequest, requireAuth } from "../middleware/auth";
import { NotificationType } from "@prisma/client";

const router = Router();

router.use(requireAuth);

// Registers (or re-registers) this device/browser's push target. Called by
// frontend/src/lib/push.ts after a successful pushManager.subscribe(), and
// by mobile/src/lib/push.js after Notifications.getExpoPushTokenAsync().
// Upserting on the unique `token` means the same device calling this again
// (e.g. re-opening the app, or the browser rotating its subscription) just
// re-points the existing row at the current user instead of accumulating
// duplicates — important on shared/reset devices where a different
// TechnoMart account may have registered the same token before.
const registerSchema = z.object({
  token: z.string().min(1),
  platform: z.enum(["WEB", "ANDROID", "IOS"]),
});

router.post("/register", async (req: AuthedRequest, res, next) => {
  try {
    const { token, platform } = registerSchema.parse(req.body);
    const pushToken = await prisma.pushToken.upsert({
      where: { token },
      update: { userId: req.user!.id, platform, disabled: false, lastUsedAt: new Date() },
      create: { userId: req.user!.id, token, platform },
    });
    res.status(201).json(pushToken);
  } catch (err) {
    next(err);
  }
});

// Called on logout / "turn off notifications on this device" — deletes
// outright (unlike the soft-disable pushAdapter.ts does for dead tokens)
// since this is the user deliberately opting this specific device out, not
// the channel telling us the token is dead.
const unregisterSchema = z.object({ token: z.string().min(1) });

router.post("/unregister", async (req: AuthedRequest, res, next) => {
  try {
    const { token } = unregisterSchema.parse(req.body);
    await prisma.pushToken.deleteMany({ where: { token, userId: req.user!.id } });
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

// Returns every category with its current pushEnabled state, defaulting
// unset categories to true — mirrors notify()'s "no row = enabled" rule so
// the toggle UI never has to special-case a missing row itself.
router.get("/preferences", async (req: AuthedRequest, res, next) => {
  try {
    const rows = await prisma.notificationPreference.findMany({ where: { userId: req.user!.id } });
    const byCategory = new Map(rows.map((r) => [r.category, r.pushEnabled]));
    const categories = Object.values(NotificationType).map((category) => ({
      category,
      pushEnabled: byCategory.get(category) ?? true,
    }));
    res.json(categories);
  } catch (err) {
    next(err);
  }
});

const updatePreferenceSchema = z.object({
  category: z.nativeEnum(NotificationType),
  pushEnabled: z.boolean(),
});

router.patch("/preferences", async (req: AuthedRequest, res, next) => {
  try {
    const { category, pushEnabled } = updatePreferenceSchema.parse(req.body);
    const pref = await prisma.notificationPreference.upsert({
      where: { userId_category: { userId: req.user!.id, category } },
      update: { pushEnabled },
      create: { userId: req.user!.id, category, pushEnabled },
    });
    res.json(pref);
  } catch (err) {
    next(err);
  }
});

export default router;
