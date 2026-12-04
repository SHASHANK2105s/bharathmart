import { Router } from "express";
import { requireAuth, requireRole } from "../middleware/auth";
import { aiProduction } from "../lib/aiProductionClient";

const router = Router();

router.post("/catalog/normalize", requireAuth, requireRole("SELLER"), async (req, res, next) => {
  try {
    const result = await aiProduction("/catalog/normalize", {
      rows: Array.isArray(req.body?.rows) ? req.body.rows : [],
      sellerContext: req.body?.sellerContext || {},
    });
    res.json(result);
  } catch (err) { next(err); }
});

router.post("/catalog/quality-score", requireAuth, requireRole("SELLER"), async (req, res, next) => {
  try {
    res.json(await aiProduction("/catalog/quality-score", req.body));
  } catch (err) { next(err); }
});

router.post("/catalog/duplicate-check", requireAuth, requireRole("SELLER"), async (req, res, next) => {
  try {
    res.json(await aiProduction("/catalog/duplicate-check", req.body));
  } catch (err) { next(err); }
});

router.post("/quotes/compare", requireAuth, async (req, res, next) => {
  try {
    res.json(await aiProduction("/quotes/compare", req.body));
  } catch (err) { next(err); }
});

router.post("/leads/score", requireAuth, async (req, res, next) => {
  try {
    res.json(await aiProduction("/leads/score", req.body));
  } catch (err) { next(err); }
});

router.post("/rfq/match-suppliers", requireAuth, requireRole("BUYER"), async (req, res, next) => {
  try {
    res.json(await aiProduction("/rfq/match-suppliers", req.body));
  } catch (err) { next(err); }
});

router.post("/rfq/rank-suppliers", requireAuth, async (req, res, next) => {
  try {
    res.json(await aiProduction("/rfq/rank-suppliers", req.body));
  } catch (err) { next(err); }
});

router.post("/image/search", requireAuth, async (req, res, next) => {
  try {
    res.json(await aiProduction("/image/search", req.body));
  } catch (err) { next(err); }
});

router.post("/voice/transcribe", requireAuth, async (req, res, next) => {
  try {
    res.json(await aiProduction("/voice/transcribe", req.body));
  } catch (err) { next(err); }
});

router.post("/translate", requireAuth, async (req, res, next) => {
  try {
    res.json(await aiProduction("/translate", req.body));
  } catch (err) { next(err); }
});

export default router;
