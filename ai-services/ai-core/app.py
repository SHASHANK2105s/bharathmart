from __future__ import annotations

import hashlib
import re
from typing import Any

import numpy as np
from fastapi import FastAPI, HTTPException
from pydantic import BaseModel
from sklearn.metrics.pairwise import cosine_similarity

try:
    from sentence_transformers import SentenceTransformer
except Exception:
    SentenceTransformer = None

app = FastAPI(title="BharathMart AI Core v5", version="5.0.0")
MODEL_NAME = "all-MiniLM-L6-v2"
_model = None

def get_model():
    global _model
    if _model is None and SentenceTransformer:
        _model = SentenceTransformer(MODEL_NAME)
    return _model

def embedding(text: str):
    m = get_model()
    if m:
        return np.asarray(m.encode([text], normalize_embeddings=True))[0]
    # deterministic fallback, useful for local smoke testing
    h = hashlib.sha256(text.encode()).digest()
    arr = np.frombuffer(h, dtype=np.uint8).astype(float)
    return arr / (np.linalg.norm(arr) or 1)

def parse_money(text: str):
    m = re.search(r"(?:₹|rs\.?|inr)?\s*([\d,]+(?:\.\d+)?)\s*(crore|cr|lakh|lakhs|lac|lacs|k|thousand)?", text.lower())
    if not m: return None
    value = float(m.group(1).replace(",", ""))
    unit = m.group(2)
    if unit in ("crore", "cr"): value *= 10000000
    elif unit in ("lakh", "lakhs", "lac", "lacs"): value *= 100000
    elif unit in ("k", "thousand"): value *= 1000
    return value

def parse_quantity(text: str):
    m = re.search(r"([\d,]+(?:\.\d+)?)\s*(bpm|ppm|bags/min|pouches/min|bottles/min|pcs/min|kg/hr|kg/h|ton/day|tpd|kg|kgs|g|grams?|pcs|pieces|units?|nos|packs|cartons|boxes|bundles|reams|ton|tons|tonnes|litres?|liters?|ml|sqft|sqm|hp|kw|kva)\b", text.lower())
    return {"value": float(m.group(1).replace(",", "")), "unit": m.group(2)} if m else None

def parse_days(text: str):
    m = re.search(r"(?:within|in|by)\s*(\d+)\s*days?\b", text.lower())
    return int(m.group(1)) if m else None

_LOCATIONS = [
    "coimbatore", "tiruppur", "salem", "erode", "madurai", "trichy", "tiruchirappalli", "chennai",
    "bengaluru", "bangalore", "mysuru", "mysore", "belagavi", "belgaum", "hubballi", "hubli", "mangalore", "peenya",
    "hyderabad", "secunderabad", "visakhapatnam", "vizag", "vijayawada", "guntur",
    "mumbai", "pune", "thane", "navi mumbai", "nashik", "nagpur", "aurangabad", "kolhapur", "solapur", "chakan",
    "ahmedabad", "surat", "vadodara", "baroda", "rajkot", "vapi", "ankleshwar", "gandhinagar", "morbi", "jamnagar",
    "delhi", "new delhi", "noida", "greater noida", "ghaziabad", "gurugram", "gurgaon", "faridabad", "sonipat",
    "kolkata", "howrah", "asansol", "durgapur",
    "jaipur", "jodhpur", "udaipur", "bhilwara", "kota", "alwar",
    "ludhiana", "jalandhar", "amritsar", "mohali", "chandigarh", "panchkula", "baddi",
    "indore", "bhopal", "gwalior", "jabalpur", "pithampur",
    "kanpur", "lucknow", "agra", "varanasi", "meerut",
    "kochi", "cochin", "ernakulam", "kozhikode", "calicut", "thrissur", "thiruvananthapuram",
    "bhubaneswar", "cuttack", "rourkela", "guwahati", "patna", "raipur", "ranchi", "jamshedpur"
]
_CORE_LOCATIONS_REGEX = re.compile(r"\b(" + "|".join(re.escape(x) for x in _LOCATIONS) + r")\b", re.IGNORECASE)
_INTENT_TERMS = frozenset(["need", "buy", "require", "looking for", "source", "purchase", "quote", "rfq", "order"])

def understand(text: str, locale: str = "en"):
    low = text.lower()
    m_loc = _CORE_LOCATIONS_REGEX.search(low)
    location = m_loc.group(1).title() if m_loc else None
    words = low.split()
    is_procurement = any(term in low for term in _INTENT_TERMS)
    return {
        "intent": "procurement" if is_procurement else "product_search",
        "entities": {"location": location},
        "constraints": {"quantity": parse_quantity(text), "budgetMax": parse_money(text), "deliveryDays": parse_days(text)},
        "locale": locale,
        "keywords": re.findall(r"[A-Za-z0-9][A-Za-z0-9-]{2,}", text)[:40],
        "confidence": 0.94 if len(words) >= 4 else 0.75,
    }

@app.get("/health")
def health():
    return {"ok": True, "version": "5.0.0", "model": MODEL_NAME}

@app.post("/core/understand")
def core_understand(payload: dict):
    result = understand(payload.get("text", ""), payload.get("locale", "en"))
    result["modelVersion"] = "ai-core-v5"
    return result

@app.post("/core/decide")
def core_decide(payload: dict):
    candidates = payload.get("candidates") or []
    objective = payload.get("objective", "best_match")
    ranked = []
    for c in candidates:
        scores = c.get("signals") or {}
        score = (
            0.40 * float(scores.get("relevance", 0)) +
            0.20 * float(scores.get("supplierTrust", 0)) +
            0.15 * float(scores.get("price", 0)) +
            0.10 * float(scores.get("availability", 0)) +
            0.10 * float(scores.get("delivery", 0)) +
            0.05 * float(scores.get("location", 0))
        )
        ranked.append({**c, "aiScore": round(min(1, max(0, score)), 4)})
    ranked.sort(key=lambda x: x["aiScore"], reverse=True)
    return {
        "objective": objective,
        "ranked": ranked,
        "explanation": "Candidates ranked using relevance, trust, price, availability, delivery and location.",
        "confidence": 0.82,
        "policyFlags": [],
        "modelVersion": "decision-engine-v5",
    }

@app.post("/procurement/create")
def procurement_create(payload: dict):
    text = payload.get("requirementText", "")
    if not text.strip():
        raise HTTPException(400, "requirementText is required")
    req = understand(text, payload.get("locale", "en"))
    return {
        "workflowId": "draft-" + hashlib.sha1(text.encode()).hexdigest()[:16],
        "requirement": req,
        "nextAction": "supplier_shortlist",
        "shortlist": [],
        "approvalRequired": True,
        "modelVersion": "procurement-agent-v5",
    }

@app.post("/procurement/shortlist")
def procurement_shortlist(payload: dict):
    suppliers = payload.get("suppliers") or []
    ranked = []
    for s in suppliers:
        score = (
            0.35 * float(s.get("matchScore", 0)) +
            0.20 * float(s.get("trustScore", 0)) +
            0.15 * float(s.get("ratingScore", 0)) +
            0.10 * float(s.get("responseRateScore", 0)) +
            0.10 * float(s.get("deliveryScore", 0)) +
            0.10 * float(s.get("locationScore", 0))
        )
        ranked.append({**s, "shortlistScore": round(min(1, max(0, score)), 4)})
    ranked.sort(key=lambda x: x["shortlistScore"], reverse=True)
    return {"shortlist": ranked[: int(payload.get("maxSuppliers", 8))], "approvalRequired": True}

@app.post("/procurement/rfq-draft")
def rfq_draft(payload: dict):
    req = payload.get("requirement") or {}
    raw = req.get("rawText") or req.get("text") or ""
    return {
        "draft": {
            "subject": "Request for Quotation — BharathMart",
            "body": (
                "Hello,\n\nWe are requesting a quotation based on the following requirement:\n\n"
                + raw +
                "\n\nPlease provide unit price, MOQ, availability, lead time, GST, shipping, payment terms and warranty.\n"
            ),
        },
        "recipients": payload.get("suppliers") or [],
        "approvalRequired": True,
        "modelVersion": "rfq-writer-v5",
    }

@app.post("/procurement/compare-quotes")
def compare_quotes(payload: dict):
    quotes = payload.get("quotes") or []
    if len(quotes) < 2:
        raise HTTPException(400, "At least two quotes are required")
    max_price = max(float(q.get("unitPrice", 0) or 0) for q in quotes) or 1
    max_days = max(float(q.get("deliveryDays", 0) or 0) for q in quotes) or 1
    ranked = []
    for q in quotes:
        price = 1 - float(q.get("unitPrice", 0)) / max_price
        delivery = 1 - float(q.get("deliveryDays", 0)) / max_days
        trust = float(q.get("trustScore", 0))
        score = 0.55 * price + 0.20 * delivery + 0.15 * trust + 0.10 * float(q.get("termsScore", 0.5))
        ranked.append({**q, "score": round(max(0, min(1, score)), 4)})
    ranked.sort(key=lambda x: x["score"], reverse=True)
    return {
        "ranked": ranked,
        "landedCost": None,
        "recommendation": ranked[0] if ranked else None,
        "approvalRequired": True,
        "disclaimer": "Decision support only. Buyer must review and approve the original quotation.",
        "modelVersion": "quote-decision-v5",
    }

def trust_score(signals: dict, entity_type: str):
    base = 0.0
    weights = {
        "verified": .18,
        "rating": .16,
        "responseRate": .12,
        "fulfillmentRate": .16,
        "complaintRate": -.12,
        "cancellationRate": -.12,
        "accountAge": .08,
        "previousOrders": .10,
    }
    reasons = []
    flags = []
    for k, w in weights.items():
        val = float(signals.get(k, 0) or 0)
        if k in ("complaintRate", "cancellationRate"):
            val = min(1, val / 100)
            base += w * val
        elif k == "accountAge":
            base += w * min(1, val / 5)
        elif k == "previousOrders":
            base += w * min(1, val / 20)
        elif k == "rating":
            base += w * min(1, val / 5)
        elif k in ("responseRate", "fulfillmentRate"):
            base += w * min(1, val / 100)
        else:
            base += w * min(1, val)
    score = min(1, max(0, 0.55 + base))
    if float(signals.get("complaintRate", 0) or 0) > 10:
        flags.append("elevated_complaint_rate")
    if float(signals.get("cancellationRate", 0) or 0) > 10:
        flags.append("elevated_cancellation_rate")
    if signals.get("verified"):
        reasons.append("Verified account/business signal")
    if float(signals.get("fulfillmentRate", 0) or 0) >= 90:
        reasons.append("Strong fulfillment history")
    band = "LOW_RISK" if score >= .8 and not flags else "REVIEW" if score >= .6 else "HIGH_RISK"
    return {"score": round(score, 4), "band": band, "reasons": reasons, "flags": flags}

@app.post("/trust/seller")
def trust_seller(payload: dict):
    return {**trust_score(payload.get("signals") or payload, "seller"), "modelVersion": "seller-trust-v5"}

@app.post("/trust/buyer")
def trust_buyer(payload: dict):
    return {**trust_score(payload.get("signals") or payload, "buyer"), "modelVersion": "buyer-trust-v5"}

@app.post("/catalog/analyze")
def catalog_analyze(payload: dict):
    product = payload.get("product") or payload
    title = str(product.get("name") or product.get("title") or "")
    description = str(product.get("description") or "")
    quality = 0
    quality += 1 if len(title) >= 12 else 0
    quality += 1 if len(description) >= 80 else 0
    quality += 1 if product.get("images") else 0
    quality += 1 if product.get("specs") else 0
    quality += 1 if product.get("categoryId") else 0
    draft = {
        "application": None,
        "material": None,
        "grade": None,
        "size": None,
        "capacity": None,
    }
    low = f"{title} {description}".lower()
    for attr, terms in {
        "material": ["stainless steel", "hdpe", "ldpe", "pp", "pet", "aluminium", "aluminum", "mild steel"],
        "grade": ["304", "316", "food grade", "industrial grade"],
    }.items():
        for term in terms:
            if term in low:
                draft[attr] = term
                break
    return {
        "normalized": {**product, "aiAttributes": draft},
        "quality": {"score": quality / 5, "scorePercent": quality * 20},
        "duplicateCandidates": [],
        "draftAttributes": draft,
        "requiresSellerReview": True,
        "modelVersion": "catalog-intelligence-v5",
    }

@app.post("/price/analyze")
def price_analyze(payload: dict):
    samples = [float(x) for x in (payload.get("marketSamples") or []) if x is not None]
    product_price = payload.get("product", {}).get("price")
    median = float(np.median(samples)) if samples else None
    low = float(np.percentile(samples, 25)) if samples else None
    high = float(np.percentile(samples, 75)) if samples else None
    shipping = float(payload.get("shipping", 0) or 0)
    tax = float(payload.get("tax", 0) or 0)
    landed = float(product_price or 0) + shipping + tax if product_price is not None else None
    return {
        "marketPosition": (
            "unknown" if median is None or product_price is None
            else "below_market" if float(product_price) < median * .95
            else "above_market" if float(product_price) > median * 1.05
            else "near_market"
        ),
        "marketRange": {"p25": low, "median": median, "p75": high},
        "landedCost": landed,
        "explanation": "Market position is based on supplied comparable samples; validate sample quality before pricing decisions.",
        "modelVersion": "price-intelligence-v5",
    }

@app.post("/compatibility/check")
def compatibility(payload: dict):
    primary = payload.get("primaryProduct") or {}
    candidates = payload.get("candidateProducts") or []
    primary_specs = {str(k).lower(): str(v).lower() for k, v in (primary.get("specs") or {}).items()}
    compatible, conditional, incompatible = [], [], []
    for c in candidates:
        specs = {str(k).lower(): str(v).lower() for k, v in (c.get("specs") or {}).items()}
        overlap = 0
        compared = 0
        conflicts = []
        for k, v in primary_specs.items():
            if k in specs:
                compared += 1
                if specs[k] == v:
                    overlap += 1
                else:
                    conflicts.append(k)
        ratio = overlap / compared if compared else .5
        item = {"id": c.get("id"), "name": c.get("name"), "score": round(ratio, 3), "conflicts": conflicts}
        if conflicts:
            incompatible.append(item) if ratio < .5 else conditional.append(item)
        elif ratio >= .7:
            compatible.append(item)
        else:
            conditional.append(item)
    return {"compatible": compatible, "conditional": conditional, "incompatible": incompatible, "modelVersion": "compatibility-v5"}

@app.post("/events")
def events(payload: dict):
    required = ["eventType", "entityType"]
    missing = [x for x in required if not payload.get(x)]
    if missing:
        raise HTTPException(400, f"Missing: {', '.join(missing)}")
    event_id = hashlib.sha256(f"{payload.get('eventType')}|{payload.get('entityId')}|{payload.get('userId')}|{payload.get('timestamp')}".encode()).hexdigest()[:24]
    return {"accepted": True, "eventId": event_id, "modelVersion": "event-router-v5"}
