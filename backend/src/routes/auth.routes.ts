import { Router } from "express";
import bcrypt from "bcryptjs";
import { z } from "zod";
import { prisma } from "../lib/prisma";
import { signAccessToken, generateRefreshToken, hashRefreshToken } from "../utils/jwt";
import { generateAndStoreOtp, verifyOtp } from "../utils/otp";

const router = Router();

// Issues an access token + a refresh token, storing only the refresh token's
// hash in the DB so a leaked database dump can't be replayed as a session.
async function issueTokens(userId: string, role: "BUYER" | "SELLER" | "AGENT" | "ADMIN") {
  const accessToken = signAccessToken({ sub: userId, role });
  const { raw, hash, expiresAt } = generateRefreshToken();
  await prisma.refreshToken.create({ data: { userId, tokenHash: hash, expiresAt } });
  return { accessToken, refreshToken: raw };
}

const registerSchema = z.object({
  name: z.string().min(2),
  email: z.string().email(),
  phone: z.string().min(10).max(15).optional(),
  password: z.string().min(6),
  role: z.enum(["BUYER", "SELLER", "AGENT"]).default("BUYER"),
  // Agent-only signup fields (see AgentProfile) — optional so the same
  // /register endpoint keeps working for buyers/sellers unchanged.
  serviceArea: z.string().min(2).optional(),
  city: z.string().min(2).optional(),
  state: z.string().min(2).optional(),
});

router.post("/register", async (req, res, next) => {
  try {
    const data = registerSchema.parse(req.body);
    const existing = await prisma.user.findUnique({ where: { email: data.email } });
    if (existing) return res.status(409).json({ error: "Email already registered" });

    const passwordHash = await bcrypt.hash(data.password, 10);
    const user = await prisma.user.create({
      data: {
        name: data.name,
        email: data.email,
        phone: data.phone,
        passwordHash,
        role: data.role,
      },
    });

    // Sellers get a pending profile immediately so admin moderation queue is populated.
    if (data.role === "SELLER") {
      await prisma.sellerProfile.create({
        data: { userId: user.id, companyName: `${data.name}'s Business` },
      });
    }

    // Service agents likewise get a PENDING profile awaiting admin approval,
    // same moderation pattern as sellers.
    if (data.role === "AGENT") {
      await prisma.agentProfile.create({
        data: {
          userId: user.id,
          serviceArea: data.serviceArea,
          city: data.city,
          state: data.state,
        },
      });
    }

    const { accessToken, refreshToken } = await issueTokens(user.id, user.role);
    res.status(201).json({
      token: accessToken,
      refreshToken,
      user: { id: user.id, name: user.name, email: user.email, role: user.role },
    });
  } catch (err) {
    next(err);
  }
});

const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(6),
});

router.post("/login", async (req, res, next) => {
  try {
    const data = loginSchema.parse(req.body);
    const user = await prisma.user.findUnique({ where: { email: data.email } });
    if (!user) return res.status(401).json({ error: "Invalid credentials" });
    if (user.isBanned) return res.status(403).json({ error: "This account has been suspended. Contact support." });

    const valid = await bcrypt.compare(data.password, user.passwordHash);
    if (!valid) return res.status(401).json({ error: "Invalid credentials" });

    const { accessToken, refreshToken } = await issueTokens(user.id, user.role);
    res.json({
      token: accessToken,
      refreshToken,
      user: { id: user.id, name: user.name, email: user.email, role: user.role },
    });
  } catch (err) {
    next(err);
  }
});

// --- Mobile OTP login (common IndiaMart-style flow) ---

const otpRequestSchema = z.object({ phone: z.string().min(10).max(15) });

router.post("/otp/request", async (req, res, next) => {
  try {
    const { phone } = otpRequestSchema.parse(req.body);
    await generateAndStoreOtp(phone);
    // Dev mode (default): OTP is logged server-side by smsAdapter.ts instead of
    // actually sent — set SMS_PROVIDER=twilio/msg91 with real credentials to change that.
    res.json({ message: "OTP sent" });
  } catch (err) {
    next(err);
  }
});

const otpVerifySchema = z.object({
  phone: z.string().min(10).max(15),
  code: z.string().length(6),
  name: z.string().min(2).optional(), // used if this is a first-time signup via OTP
});

router.post("/otp/verify", async (req, res, next) => {
  try {
    const { phone, code, name } = otpVerifySchema.parse(req.body);
    const ok = verifyOtp(phone, code);
    if (!ok) return res.status(401).json({ error: "Invalid or expired OTP" });

    let user = await prisma.user.findUnique({ where: { phone } });
    if (!user) {
      user = await prisma.user.create({
        data: {
          name: name || "New User",
          email: `${phone}@otp.bharathmart.local`,
          phone,
          passwordHash: await bcrypt.hash(Math.random().toString(36), 10),
          role: "BUYER",
          isVerified: true,
        },
      });
    }
    if (user.isBanned) return res.status(403).json({ error: "This account has been suspended. Contact support." });

    const { accessToken, refreshToken } = await issueTokens(user.id, user.role);
    res.json({
      token: accessToken,
      refreshToken,
      user: { id: user.id, name: user.name, phone: user.phone, role: user.role },
    });
  } catch (err) {
    next(err);
  }
});

// --- Refresh token rotation ---

const refreshSchema = z.object({ refreshToken: z.string().min(20) });

router.post("/refresh", async (req, res, next) => {
  try {
    const { refreshToken } = refreshSchema.parse(req.body);
    const tokenHash = hashRefreshToken(refreshToken);
    const record = await prisma.refreshToken.findUnique({ where: { tokenHash } });

    if (!record || record.revokedAt || record.expiresAt < new Date()) {
      return res.status(401).json({ error: "Invalid or expired refresh token" });
    }

    const user = await prisma.user.findUnique({ where: { id: record.userId } });
    if (!user) return res.status(401).json({ error: "Invalid refresh token" });

    // Rotate: revoke the used token and issue a brand new pair. This limits
    // the blast radius if a refresh token is ever stolen and replayed.
    await prisma.refreshToken.update({ where: { id: record.id }, data: { revokedAt: new Date() } });
    const { accessToken, refreshToken: newRefreshToken } = await issueTokens(user.id, user.role);

    res.json({ token: accessToken, refreshToken: newRefreshToken });
  } catch (err) {
    next(err);
  }
});

router.post("/logout", async (req, res, next) => {
  try {
    const { refreshToken } = refreshSchema.parse(req.body);
    const tokenHash = hashRefreshToken(refreshToken);
    await prisma.refreshToken.updateMany({
      where: { tokenHash, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    res.json({ loggedOut: true });
  } catch (err) {
    next(err);
  }
});

export default router;
