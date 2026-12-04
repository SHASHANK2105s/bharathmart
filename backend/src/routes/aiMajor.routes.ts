import { Router } from "express";
import { aiCore } from "../lib/aiCoreClient";
import { requireAuth } from "../middleware/auth";

const router = Router();

router.post("/core/understand", requireAuth, async (req, res, next) => {
  try { res.json(await aiCore("/core/understand", req.body)); } catch (e) { next(e); }
});

router.post("/core/decide", requireAuth, async (req, res, next) => {
  try { res.json(await aiCore("/core/decide", req.body)); } catch (e) { next(e); }
});

router.post("/procurement/create", requireAuth, async (req, res, next) => {
  try { res.json(await aiCore("/procurement/create", req.body)); } catch (e) { next(e); }
});

router.post("/procurement/shortlist", requireAuth, async (req, res, next) => {
  try { res.json(await aiCore("/procurement/shortlist", req.body)); } catch (e) { next(e); }
});

router.post("/procurement/rfq-draft", requireAuth, async (req, res, next) => {
  try { res.json(await aiCore("/procurement/rfq-draft", req.body)); } catch (e) { next(e); }
});

router.post("/procurement/compare-quotes", requireAuth, async (req, res, next) => {
  try { res.json(await aiCore("/procurement/compare-quotes", req.body)); } catch (e) { next(e); }
});

router.post("/trust/seller", requireAuth, async (req, res, next) => {
  try { res.json(await aiCore("/trust/seller", req.body)); } catch (e) { next(e); }
});

router.post("/trust/buyer", requireAuth, async (req, res, next) => {
  try { res.json(await aiCore("/trust/buyer", req.body)); } catch (e) { next(e); }
});

router.post("/catalog/analyze", requireAuth, async (req, res, next) => {
  try { res.json(await aiCore("/catalog/analyze", req.body)); } catch (e) { next(e); }
});

router.post("/price/analyze", requireAuth, async (req, res, next) => {
  try { res.json(await aiCore("/price/analyze", req.body)); } catch (e) { next(e); }
});

router.post("/compatibility/check", requireAuth, async (req, res, next) => {
  try { res.json(await aiCore("/compatibility/check", req.body)); } catch (e) { next(e); }
});

router.post("/events", requireAuth, async (req, res, next) => {
  try { res.json(await aiCore("/events", req.body)); } catch (e) { next(e); }
});

export default router;
