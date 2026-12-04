from __future__ import annotations

import base64
import io
import os
import re
from datetime import datetime
from typing import Any

import numpy as np
from fastapi import FastAPI, HTTPException
from pydantic import BaseModel, Field
from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.metrics.pairwise import cosine_similarity

try:
    from sentence_transformers import SentenceTransformer
except Exception:
    SentenceTransformer = None

try:
    from PIL import Image
except Exception:
    Image = None

try:
    import pytesseract
except Exception:
    pytesseract = None

app = FastAPI(title="BharathMart AI Production Service", version="4.0.0")

MODEL_NAME = os.getenv("EMBEDDING_MODEL", "all-MiniLM-L6-v2")
_model = None

def model():
    global _model
    if _model is None and SentenceTransformer:
        _model = SentenceTransformer(MODEL_NAME)
    return _model

def embed(texts: list[str]) -> np.ndarray:
    m = model()
    if m:
        return np.asarray(m.encode(texts, normalize_embeddings=True))
    # Safe lightweight fallback when the transformer is unavailable.
    tfidf = TfidfVectorizer(ngram_range=(1, 2), min_df=1)
    return tfidf.fit_transform(texts).toarray()

def norm(v: Any) -> str:
    if v is None:
        return ""
    if isinstance(v, dict):
        return " ".join(f"{k}:{v}" for k, v in v.items())
    return str(v)

def parse_money(text: str):
    m = re.search(r"(?:₹|rs\.?|inr)?\s*([\d,]+(?:\.\d+)?)\s*(crore|cr|lakh|lakhs|lac|lacs|k|thousand)?", text.lower())
    if not m:
        return None
    value = float(m.group(1).replace(",", ""))
    unit = m.group(2)
    if unit in ("crore", "cr"):
        value *= 10000000
    elif unit in ("lakh", "lakhs", "lac", "lacs"):
        value *= 100000
    elif unit in ("k", "thousand"):
        value *= 1000
    return value

def parse_quantity(text: str):
    m = re.search(r"([\d,]+(?:\.\d+)?)\s*(bpm|ppm|bags/min|pouches/min|bottles/min|pcs/min|kg/hr|kg/h|ton/day|tpd|kg|kgs|kilogram|kilograms|g|gram|grams|pcs|pieces|units|unit|nos|packs|cartons|boxes|bundles|reams|ton|tons|tonnes|l|litre|liter|litres|liters|ml|sqft|sqm|hp|kw|kva)\b", text.lower())
    if not m:
        return None
    return {"value": float(m.group(1).replace(",", "")), "unit": m.group(2)}

def parse_days(text: str):
    patterns = [
        r"(?:within|in|by)\s*(\d+)\s*(?:days?|day)\b",
        r"(\d+)\s*(?:days?|day)\b",
    ]
    for p in patterns:
        m = re.search(p, text.lower())
        if m:
            return int(m.group(1))
    return None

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
_PRODUCTION_LOCATIONS_REGEX = re.compile(r"\b(" + "|".join(re.escape(x) for x in _LOCATIONS) + r")\b", re.IGNORECASE)

def structure_requirement(text: str) -> dict:
    q = parse_quantity(text)
    budget = parse_money(text)
    days = parse_days(text)
    m_loc = _PRODUCTION_LOCATIONS_REGEX.search(text)
    location = m_loc.group(1).title() if m_loc else None
    return {
        "rawText": text,
        "quantity": q,
        "budgetMax": budget,
        "deliveryDays": days,
        "location": location,
        "keywords": [x for x in re.findall(r"[A-Za-z0-9][A-Za-z0-9-]{2,}", text)][:30],
    }

@app.get("/health")
def health():
    return {"ok": True, "model": MODEL_NAME, "version": "4.0.0"}

@app.post("/catalog/normalize")
def catalog_normalize(payload: dict):
    rows = payload.get("rows", [])
    out = []
    for row in rows:
        title = norm(row.get("name") or row.get("title"))
        desc = norm(row.get("description"))
        specs = row.get("specs") or {}
        text = f"{title} {desc} {norm(specs)}"
        attributes = {
            "material": None,
            "grade": None,
            "size": None,
            "color": None,
            "application": None,
            "capacity": None,
        }
        low = text.lower()
        for key, patterns in {
            "material": [r"\b(stainless steel|ss\s*304|ss\s*316|hdpe|ldpe|pp|pet|aluminium|aluminum|mild steel|ms)\b"],
            "grade": [r"\b(304|316|food[- ]grade|industrial[- ]grade|medical[- ]grade)\b"],
            "size": [r"\b\d+(?:\.\d+)?\s*(?:mm|cm|inch|in)\b"],
            "capacity": [r"\b\d+(?:\.\d+)?\s*(?:kg|ton|tons|lpm|tph|units/hour)\b"],
        }.items():
            for p in patterns:
                m = re.search(p, low)
                if m:
                    attributes[key] = m.group(1)
                    break
        out.append({"source": row, "normalized": {**row, "attributes": attributes}})
    return {"count": len(out), "items": out, "modelVersion": "catalog-normalizer-v4"}

@app.post("/catalog/quality-score")
def catalog_quality(payload: dict):
    product = payload.get("product") or payload
    checks = {
        "title": len(norm(product.get("name") or product.get("title"))) >= 12,
        "description": len(norm(product.get("description"))) >= 80,
        "images": len(product.get("images") or []) >= 3,
        "specifications": bool(product.get("specs")),
        "pricing": any(product.get(k) is not None for k in ["priceMin", "priceMax", "priceFixed"]),
        "moq": product.get("moq") is not None,
        "category": bool(product.get("categoryId") or product.get("category")),
    }
    score = sum(checks.values()) / len(checks)
    return {"score": round(score, 3), "scorePercent": round(score * 100), "checks": checks, "modelVersion": "listing-quality-v4"}

@app.post("/catalog/duplicate-check")
def duplicate_check(payload: dict):
    candidate = payload.get("candidate") or {}
    existing = payload.get("existingProducts") or []
    texts = [
        f"{candidate.get('name','')} {candidate.get('description','')} {norm(candidate.get('specs'))}"
    ] + [
        f"{p.get('name','')} {p.get('description','')} {norm(p.get('specs'))}" for p in existing
    ]
    if len(texts) <= 1:
        return {"matches": []}
    vectors = embed(texts)
    sims = cosine_similarity(vectors[:1], vectors[1:])[0]
    matches = []
    for p, s in zip(existing, sims):
        if float(s) >= 0.72:
            matches.append({"productId": p.get("id"), "name": p.get("name"), "similarity": round(float(s), 4)})
    return {"matches": sorted(matches, key=lambda x: x["similarity"], reverse=True)}

@app.post("/quotes/compare")
def quote_compare(payload: dict):
    quotes = payload.get("quotes") or []
    if len(quotes) < 2:
        raise HTTPException(400, "At least two quotes are required")
    max_price = max(float(q.get("unitPrice", 0) or 0) for q in quotes) or 1
    max_moq = max(float(q.get("moq", 0) or 0) for q in quotes) or 1
    max_days = max(float(q.get("deliveryTimeDays", 0) or 0) for q in quotes) or 1

    ranked = []
    for q in quotes:
        price_score = 1 - (float(q.get("unitPrice", 0)) / max_price) if max_price else 0
        moq_score = 1 - (float(q.get("moq", 0)) / max_moq) if max_moq else 0
        speed_score = 1 - (float(q.get("deliveryTimeDays", 0)) / max_days) if max_days else 0
        terms_score = 1.0 if q.get("terms") else 0.5
        score = 0.55 * price_score + 0.15 * moq_score + 0.20 * speed_score + 0.10 * terms_score
        ranked.append({
            **q,
            "score": round(float(max(0, min(1, score))), 4),
            "reason": f"Price {round(price_score*100)}%, MOQ {round(moq_score*100)}%, delivery {round(speed_score*100)}%.",
        })
    ranked.sort(key=lambda x: x["score"], reverse=True)
    winner = ranked[0]
    return {
        "ranked": ranked,
        "recommended": {
            "sellerName": winner.get("sellerName"),
            "reason": "Highest composite score across price, MOQ, delivery and commercial terms. Review the original quote before accepting.",
        },
        "disclaimer": "AI comparison is decision support and does not approve or place an order.",
        "modelVersion": "quote-ranker-v4",
    }

@app.post("/leads/score")
def lead_score(payload: dict):
    lead = payload.get("lead") or payload
    score = 0.0
    reasons = []
    if lead.get("budget") or lead.get("budgetMax"):
        score += 0.18; reasons.append("Budget specified")
    if lead.get("quantity"):
        score += 0.18; reasons.append("Quantity specified")
    if lead.get("deliveryDays"):
        score += 0.15; reasons.append("Delivery deadline specified")
    if lead.get("productId"):
        score += 0.12; reasons.append("Specific product interest")
    if lead.get("message") and len(str(lead["message"])) >= 80:
        score += 0.12; reasons.append("Detailed requirement")
    if lead.get("verifiedBuyer"):
        score += 0.12; reasons.append("Verified buyer")
    if lead.get("previousOrders", 0):
        score += 0.13; reasons.append("Previous purchase history")
    score = min(1.0, score)
    return {"score": round(score, 4), "scorePercent": round(score*100), "label": "HIGH" if score >= .75 else "WARM" if score >= .5 else "LOW", "reasons": reasons, "modelVersion": "lead-score-v4"}

@app.post("/rfq/match-suppliers")
def match_suppliers(payload: dict):
    text = payload.get("requirementText", "")
    suppliers = payload.get("suppliers") or []
    req = structure_requirement(text)
    req_vec = embed([text])[0]
    ranked = []
    for s in suppliers:
        supplier_text = f"{s.get('companyName','')} {s.get('aboutUs','')} {norm(s.get('categories'))} {norm(s.get('products'))} {s.get('city','')} {s.get('state','')}"
        sim = float(cosine_similarity([req_vec], [embed([supplier_text])[0]])[0][0]) if supplier_text.strip() else 0
        location_bonus = 0.08 if req.get("location") and req["location"].lower() in supplier_text.lower() else 0
        rating_bonus = min(float(s.get("rating", 0) or 0) / 5.0, 1.0) * 0.07
        score = min(1.0, max(0.0, 0.85 * sim + location_bonus + rating_bonus))
        ranked.append({
            "sellerId": s.get("sellerId") or s.get("id"),
            "companyName": s.get("companyName"),
            "matchScore": round(score, 4),
            "reason": "Semantic requirement match plus location/rating signals.",
        })
    ranked.sort(key=lambda x: x["matchScore"], reverse=True)
    return {"requirement": req, "suppliers": ranked[:int(payload.get("maxSuppliers", 8))], "modelVersion": "rfq-match-v4"}

@app.post("/rfq/rank-suppliers")
def rank_suppliers(payload: dict):
    suppliers = payload.get("suppliers") or []
    scored = []
    for s in suppliers:
        score = (
            0.30 * float(s.get("matchScore", 0)) +
            0.20 * min(float(s.get("rating", 0)) / 5, 1) +
            0.15 * min(float(s.get("responseRate", 0)) / 100, 1) +
            0.15 * (1 if s.get("verified") else 0) +
            0.10 * min(float(s.get("yearsInBusiness", 0)) / 20, 1) +
            0.10 * (1 if s.get("servesLocation") else 0)
        )
        scored.append({**s, "supplierScore": round(min(1, score), 4)})
    scored.sort(key=lambda x: x["supplierScore"], reverse=True)
    return {"suppliers": scored, "modelVersion": "supplier-ranker-v4"}

@app.post("/image/search")
def image_search(payload: dict):
    if Image is None:
        raise HTTPException(503, "Image support is unavailable")
    data = payload.get("imageBase64")
    if not data:
        raise HTTPException(400, "imageBase64 is required")
    raw = base64.b64decode(data.split(",", 1)[-1])
    image = Image.open(io.BytesIO(raw)).convert("RGB")
    ocr_text = pytesseract.image_to_string(image) if pytesseract else ""
    # This endpoint returns OCR and a text query foundation. For production image-to-image
    # retrieval, store CLIP/SigLIP vectors in pgvector and query them against product images.
    return {
        "width": image.width,
        "height": image.height,
        "ocrText": ocr_text.strip(),
        "derivedSearchText": ocr_text.strip(),
        "nextStep": "Use derivedSearchText against the semantic search endpoint, or add CLIP/SigLIP embeddings for true visual similarity.",
        "modelVersion": "image-search-v4",
    }

@app.post("/voice/transcribe")
def voice_transcribe(payload: dict):
    # Keeps the transport provider-neutral. Send audioBase64 to a configured
    # speech-to-text provider in your infrastructure, then feed the transcript
    # into the existing AI search endpoint.
    transcript = payload.get("transcript")
    if transcript:
        return {"text": transcript, "language": payload.get("language"), "provider": "client/provider-supplied"}
    raise HTTPException(501, "Configure a speech-to-text provider and pass its transcript to this adapter.")

@app.post("/translate")
def translate(payload: dict):
    # Provider-neutral translation adapter. In production, route this through
    # your chosen managed translation/LLM provider and cache translations.
    text = payload.get("text", "")
    target = payload.get("targetLanguage", "en")
    if target == "en":
        return {"text": text, "targetLanguage": "en", "translated": False}
    return {
        "text": text,
        "targetLanguage": target,
        "translated": False,
        "requiresProvider": True,
        "note": "Connect your approved translation provider here; keep BharathMart's search API provider-neutral.",
    }

@app.post("/media/filtration-check")
def media_filtration_check(payload: dict):
    # Detects duplicate media copies across customer and seller catalog assets
    media_type = payload.get("mediaType", "image")
    candidate_hash = payload.get("sha256")
    candidate_dhash = payload.get("dHash")
    existing_hashes = payload.get("existingHashes") or []

    for item in existing_hashes:
        if candidate_hash and item.get("sha256") == candidate_hash:
            return {
                "isDuplicate": True,
                "similarity": 1.0,
                "code": "EXACT_COPY_BLOCKED",
                "matchedOwnerId": item.get("ownerId"),
                "sourceType": item.get("sourceType"),
                "message": f"Duplicate {media_type} detected (exact match). Media belongs to another {item.get('sourceType','user')} listing.",
                "modelVersion": "media-filtration-v4",
            }
        if candidate_dhash and item.get("dHash"):
            h1 = candidate_dhash
            h2 = item.get("dHash")
            dist = sum(bin(int(c1, 16) ^ int(c2, 16)).count("1") for c1, c2 in zip(h1, h2))
            sim = max(0.0, 1.0 - (dist / 64.0))
            if sim >= 0.85:
                return {
                    "isDuplicate": True,
                    "similarity": round(sim, 4),
                    "code": "PERCEPTUAL_COPY_BLOCKED",
                    "matchedOwnerId": item.get("ownerId"),
                    "sourceType": item.get("sourceType"),
                    "message": f"Perceptual duplicate {media_type} detected ({round(sim*100)}% similarity). Copying media from other listings or customers is prohibited.",
                    "modelVersion": "media-filtration-v4",
                }

    return {"isDuplicate": False, "similarity": 0.0, "code": "ALLOWED", "modelVersion": "media-filtration-v4"}

@app.post("/price/realism-check")
def price_realism_check(payload: dict):
    product = payload.get("product") or payload
    title = str(product.get("name") or product.get("title") or "").lower()
    price_fixed = product.get("priceFixed")
    price_min = product.get("priceMin")
    price_max = product.get("priceMax")

    violations = []
    if price_fixed is not None:
        pf = float(price_fixed)
        if pf <= 0:
            violations.append("Non-positive retail price")
        elif pf < 1.0:
            violations.append("Unrealistic dummy micro-price (< ₹1.00)")
        elif any(k in title for k in ["lathe", "cnc", "excavator", "crane", "tractor", "generator"]) and pf < 10000:
            violations.append("Heavy machinery price is unrealistically low (< ₹10,000)")
        elif any(k in title for k in ["laptop", "iphone", "smartphone", "macbook"]) and pf < 1500:
            violations.append("Consumer electronics price is unrealistically low (< ₹1,500)")

    if price_min is not None:
        p_min = float(price_min)
        if p_min <= 0:
            violations.append("Non-positive wholesale price")
        elif price_max is not None:
            p_max = float(price_max)
            if p_min > p_max:
                violations.append("Inverted wholesale range: minPrice > maxPrice")
            elif p_max / max(0.01, p_min) > 50:
                violations.append("Excessive price spread (> 50x spread)")

    is_realistic = len(violations) == 0
    return {
        "isRealistic": is_realistic,
        "confidence": 0.98 if is_realistic else 0.99,
        "status": "VALID" if is_realistic else "UNREALISTIC",
        "violations": violations,
        "modelVersion": "price-realism-v4",
    }

