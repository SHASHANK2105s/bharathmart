import hashlib
import os
import re
import sys
from typing import Any
from urllib.parse import parse_qs, urlencode, urlsplit, urlunsplit

import numpy as np
import psycopg
from dotenv import load_dotenv
from fastapi import FastAPI, HTTPException
from pydantic import BaseModel, Field
from sentence_transformers import SentenceTransformer

# BUG FIX: this used to be `os.environ["DATABASE_URL"]` with no default and
# no local .env loading, so running this service the way the README's
# manual/native "AI microservices" instructions describe it (plain
# `uvicorn app:app --port 8100`, no DATABASE_URL exported in that shell)
# crashed immediately with an opaque `KeyError: 'DATABASE_URL'` traceback
# on the very first import, before uvicorn ever bound the port. It only
# ever worked via docker-compose.yml, which sets DATABASE_URL for the
# `ai-search` container automatically — that difference is exactly the
# AV_SCAN_MODE/CLAMAV_HOST class of native-vs-docker env mismatch bug. This
# is also the only one of the four AI services that talks to Postgres
# directly (for pgvector similarity queries), so it's the only one that
# needs this at all.
#
# Fix: load a local `.env` next to this file (see .env.example) so the
# native path has somewhere to put it without exporting it by hand every
# time, and fail with a clear, actionable message instead of a bare
# KeyError if it's still missing either way.
load_dotenv(os.path.join(os.path.dirname(os.path.abspath(__file__)), ".env"))

DATABASE_URL = os.getenv("DATABASE_URL")
if not DATABASE_URL:
    sys.exit(
        "DATABASE_URL is not set for the AI search service.\n"
        "This service queries Postgres directly (pgvector similarity search) "
        "and needs its own DATABASE_URL — it does not inherit the backend's.\n"
        "Fix: cd ai-services/search && cp .env.example .env, then edit "
        ".env to match backend/.env's DATABASE_URL, and restart."
    )
MODEL_NAME = os.getenv("EMBEDDING_MODEL", "sentence-transformers/all-MiniLM-L6-v2")
model = SentenceTransformer(MODEL_NAME)
app = FastAPI(title="BharathMart AI Search", version="3.0.0")


def _normalize_database_url(url: str) -> str:
    # BUG FIX: `DATABASE_URL` in this repo is a Prisma-style connection
    # string, e.g. "postgresql://user:pass@host:5432/db?schema=public" —
    # Prisma understands that `schema` query param, but plain libpq/psycopg
    # (which this service uses directly, since it needs raw pgvector
    # queries Prisma doesn't do) does not, and rejects the connection with
    # `psycopg.ProgrammingError: invalid URI query parameter: "schema"`.
    # So copying the DATABASE_URL straight out of backend/.env — the
    # obvious, documented thing to do (see .env.example next to this
    # file) — used to crash every single request that touched the DB.
    # Strip the `schema` param and, if it names a non-default schema,
    # apply it the libpq way via `options=-c search_path=...` instead so
    # schema targeting still actually works rather than silently being
    # dropped.
    parts = urlsplit(url)
    query = parse_qs(parts.query, keep_blank_values=True)
    schema = (query.pop("schema", [None])[0] or "").strip()
    new_query = urlencode(query, doseq=True)
    normalized = urlunsplit((parts.scheme, parts.netloc, parts.path, new_query, parts.fragment))
    return normalized, schema


def db():
    url, schema = _normalize_database_url(DATABASE_URL)
    if schema and schema != "public":
        return psycopg.connect(url, options=f"-c search_path={schema}")
    return psycopg.connect(url)


def money(value: str | None):
    if not value:
        return None
    raw = (
        value.lower()
        .replace(",", "")
        .replace("₹", "")
        .replace("rs.", "")
        .replace("rs", "")
        .replace("inr", "")
        .strip()
    )
    mult = 1
    if "crore" in raw or "cr" in raw:
        mult = 10000000
    elif "lakh" in raw or "lac" in raw or "lacs" in raw or "lakhs" in raw:
        mult = 100000
    elif "k" in raw or "thousand" in raw:
        mult = 1000
    m = re.search(r"\d+(?:\.\d+)?", raw)
    return float(m.group()) * mult if m else None


# Precompiled static regexes and vocabulary for single-pass parsing & O(1) lookups
_INDIAN_CITIES = [
    "Coimbatore", "Tiruppur", "Salem", "Erode", "Madurai", "Trichy", "Tiruchirappalli", "Chennai",
    "Bengaluru", "Bangalore", "Mysuru", "Mysore", "Belagavi", "Belgaum", "Hubballi", "Hubli", "Mangalore", "Peenya",
    "Hyderabad", "Secunderabad", "Visakhapatnam", "Vizag", "Vijayawada", "Guntur",
    "Mumbai", "Pune", "Thane", "Navi Mumbai", "Nashik", "Nagpur", "Aurangabad", "Kolhapur", "Solapur", "Chakan",
    "Ahmedabad", "Surat", "Vadodara", "Baroda", "Rajkot", "Vapi", "Ankleshwar", "Gandhinagar", "Morbi", "Jamnagar",
    "Delhi", "New Delhi", "Noida", "Greater Noida", "Ghaziabad", "Gurugram", "Gurgaon", "Faridabad", "Sonipat",
    "Kolkata", "Howrah", "Asansol", "Durgapur",
    "Jaipur", "Jodhpur", "Udaipur", "Bhilwara", "Kota", "Alwar",
    "Ludhiana", "Jalandhar", "Amritsar", "Mohali", "Chandigarh", "Panchkula", "Baddi",
    "Indore", "Bhopal", "Gwalior", "Jabalpur", "Pithampur",
    "Kanpur", "Lucknow", "Agra", "Varanasi", "Meerut",
    "Kochi", "Cochin", "Ernakulam", "Kozhikode", "Calicut", "Thrissur", "Thiruvananthapuram",
    "Bhubaneswar", "Cuttack", "Rourkela", "Guwahati", "Patna", "Raipur", "Ranchi", "Jamshedpur"
]
_CITY_MAP = {c.lower(): c for c in _INDIAN_CITIES}
_CITY_REGEX = re.compile(r"\b(" + "|".join(re.escape(c.lower()) for c in _INDIAN_CITIES) + r")\b", re.IGNORECASE)

_ATTR_TERMS = [
    "food grade", "industrial", "commercial", "custom printed", "matte", "glossy",
    "stainless steel", "ss 304", "ss304", "ss 316", "ss316", "mild steel", "ms",
    "hdpe", "ldpe", "pp", "pet", "bopp", "alu foil", "4 colour", "4-color", "4 color",
    "export quality", "heavy duty", "servo driven", "servo", "plc controlled", "plc",
    "siemens", "schneider", "delta", "festo", "smc", "touch hmi", "touchscreen",
    "continuous motion", "intermittent", "rotary", "linear", "multihead weigher", "multihead",
    "auger filler", "liquid filler", "piston filler", "vffs", "hffs", "shrink wrap",
    "nitrogen flushing", "gas flush", "checkweigher", "metal detector", "cleanroom",
    "standup pouch", "zipper pouch", "doypack", "gusseted", "pillow pouch", "monoblock",
    "induction sealing", "capping machine", "automatic", "semi automatic", "ce certified", "iso certified"
]
_ATTR_REGEX = re.compile(r"\b(" + "|".join(re.escape(t) for t in sorted(_ATTR_TERMS, key=len, reverse=True)) + r")\b", re.IGNORECASE)

_QTY_PATTERNS = [
    re.compile(r"(?:need|want|require|quantity|qty|capacity|speed)\D{0,20}(\d+(?:\.\d+)?)\s*(bpm|ppm|bags/min|pouches/min|bottles/min|pcs/min|kg/hr|kg/h|ton/day|tpd|kg|kgs|kilograms|g|grams|ton|tons|tonnes|units|pcs|pieces|nos|packs|cartons|boxes|bundles|reams|litre|liter|litres|liters|ml|metre|meter|metres|meters|m|mm|cm|inch|in|sqft|sqm|hp|kw|kva)"),
    re.compile(r"(\d+(?:\.\d+)?)\s*(bpm|ppm|bags/min|pouches/min|bottles/min|pcs/min|kg/hr|kg/h|ton/day|tpd|kg|kgs|kilograms|g|grams|ton|tons|tonnes|units|pcs|pieces|nos|packs|cartons|boxes|bundles|reams|litre|liter|litres|liters|ml|metre|meter|metres|meters|m|mm|cm|inch|in|sqft|sqm|hp|kw|kva)"),
]

_BUDGET_REGEX = re.compile(
    r"(?:budget|under|below|upto|up to|max(?:imum)?|target)\s*[:₹rs. ]*([\d,.]+(?:\s*(?:lakh|lakhs|lac|lacs|crore|cr|k))?)",
    re.IGNORECASE,
)
_PRICES_ALL_REGEX = re.compile(r"₹\s*([\d,.]+)")
_STOPWORDS_REGEX = re.compile(
    r"\b(?:i|we|need|want|require|looking for|please|find|buy|get|under|below|budget|within|delivered to|delivery to|deliver to|target price|wholesale price)\b",
    re.IGNORECASE,
)
_QTY_CLEAN_REGEX = re.compile(
    r"\d+(?:\.\d+)?\s*(?:bpm|ppm|bags/min|pouches/min|bottles/min|pcs/min|kg/hr|kg/h|ton/day|tpd|kg|kgs|kilograms|g|grams|ton|tons|tonnes|units|pcs|pieces|nos|packs|cartons|boxes|bundles|reams|litre|liter|litres|liters|ml|metre|meter|metres|meters|m|mm|cm|inch|in|sqft|sqm|hp|kw|kva)\b",
    re.IGNORECASE,
)

def parse_requirement_text(text: str) -> dict[str, Any]:
    q = text.strip()
    lower = q.lower()
    out: dict[str, Any] = {"rawQuery": q, "attributes": {}}

    for pattern in _QTY_PATTERNS:
        m = pattern.search(lower)
        if m:
            out["quantity"] = float(m.group(1))
            out["unit"] = m.group(2)
            break

    budget = _BUDGET_REGEX.search(lower)
    if budget:
        out["budgetMax"] = money(budget.group(1))
    else:
        prices = _PRICES_ALL_REGEX.findall(lower)
        if prices:
            out["budgetMax"] = money(prices[-1])

    city_match = _CITY_REGEX.search(lower)
    if city_match:
        matched_str = city_match.group(1).lower()
        if matched_str in _CITY_MAP:
            out["city"] = _CITY_MAP[matched_str]

    for m in _ATTR_REGEX.finditer(lower):
        out["attributes"][m.group(1).lower()] = "true"

    cleaned = _STOPWORDS_REGEX.sub(" ", lower)
    cleaned = _QTY_CLEAN_REGEX.sub(" ", cleaned)
    cleaned = re.sub(r"[^a-z0-9\s-]", " ", cleaned)
    words = [w for w in cleaned.split() if len(w) > 2]
    out["product"] = " ".join(words[:12]) if words else q
    return out
    return out


def product_text(row):
    return " | ".join([
        str(row["name"] or ""),
        str(row["description"] or ""),
        str(row["category_name"] or ""),
        str(row["specs"] or ""),
        str(row["seller_name"] or ""),
        str(row["seller_city"] or ""),
    ])


def vector_literal(vec: np.ndarray) -> str:
    return "[" + ",".join(f"{float(x):.8f}" for x in vec.tolist()) + "]"


@app.get("/health")
def health():
    return {"status": "ok", "model": MODEL_NAME}


@app.post("/parse-requirement")
def parse_requirement(payload: dict[str, Any]):
    return parse_requirement_text(payload["text"])


@app.post("/reindex")
def reindex():
    with db() as conn:
        rows = conn.execute('''
            SELECT p.id, p.name, p.description, p.specs, c.name AS category_name,
                   s."companyName" AS seller_name, s.city AS seller_city
            FROM "Product" p
            JOIN "Category" c ON c.id = p."categoryId"
            JOIN "SellerProfile" s ON s.id = p."sellerId"
            WHERE p.status = 'ACTIVE'
        ''').fetchall()
        if not rows:
            return {"indexed": 0}
        texts = [product_text({"id": r[0], "name": r[1], "description": r[2], "specs": r[3], "category_name": r[4], "seller_name": r[5], "seller_city": r[6]}) for r in rows]
        vectors = model.encode(texts, normalize_embeddings=True, batch_size=64, show_progress_bar=False)
        with conn.cursor() as cur:
            for row, vec, text in zip(rows, vectors, texts):
                source_hash = hashlib.sha256(text.encode("utf-8")).hexdigest()
                cur.execute('''
                    INSERT INTO "ProductEmbedding" ("productId", model, "sourceHash", "updatedAt", embedding)
                    VALUES (%s, %s, %s, NOW(), %s::vector)
                    ON CONFLICT ("productId") DO UPDATE SET model = EXCLUDED.model, "sourceHash" = EXCLUDED."sourceHash", "updatedAt" = NOW(), embedding = EXCLUDED.embedding
                ''', (row[0], MODEL_NAME, source_hash, vector_literal(vec)))
            conn.commit()
    return {"indexed": len(rows), "model": MODEL_NAME}


class SearchPayload(BaseModel):
    q: str
    city: str | None = None
    mode: str | None = None
    minPrice: float | None = None
    maxPrice: float | None = None
    minRating: float | None = None
    limit: int = Field(default=24, ge=1, le=60)
    userId: str | None = None


@app.post("/search")
def search(payload: SearchPayload):
    intent = parse_requirement_text(payload.q)
    query_text = " | ".join([payload.q, str(intent.get("product") or ""), " ".join(intent.get("attributes", {}).keys())])
    qvec = model.encode([query_text], normalize_embeddings=True)[0]
    qlit = vector_literal(qvec)

    filters = ["p.status = 'ACTIVE'"]
    # NOTE: query_params below already prepends the SELECT-clause qlit and
    # appends the ORDER BY qlit + limit, so this only accumulates the
    # WHERE-clause filter values, in the same order the filters are
    # appended below. (Previously this was seeded with `[qlit]`, which
    # duplicated the SELECT-clause vector param and threw off every
    # placeholder after it — psycopg would raise a param-count mismatch
    # on literally every /search call, filters or not.)
    params: list[Any] = []
    if payload.mode in ("B2B", "B2C"):
        filters.append('s."accountType" = %s')
        params.append(payload.mode)
    if payload.city and payload.city != "All India":
        filters.append("LOWER(COALESCE(s.city, '')) = LOWER(%s)")
        params.append(payload.city)
    if payload.minRating is not None:
        filters.append("s.rating >= %s")
        params.append(payload.minRating)
    if payload.minPrice is not None:
        filters.append("(COALESCE(p.\"priceMax\", p.\"priceFixed\", 0) >= %s)")
        params.append(payload.minPrice)
    if payload.maxPrice is not None:
        filters.append("(COALESCE(p.\"priceMin\", p.\"priceFixed\", 0) <= %s)")
        params.append(payload.maxPrice)

    sql = f'''
      SELECT p.id,
        1 - (pe.embedding <=> %s::vector) AS semantic_score,
        LEAST(1.0, LN(1 + p.views) / 12.0) AS popularity_score,
        LEAST(1.0, COALESCE(s.rating, 0) / 5.0) AS seller_score
      FROM "ProductEmbedding" pe
      JOIN "Product" p ON p.id = pe."productId"
      JOIN "SellerProfile" s ON s.id = p."sellerId"
      WHERE {' AND '.join(filters)}
      ORDER BY (0.78 * (1 - (pe.embedding <=> %s::vector)) + 0.12 * LEAST(1.0, LN(1 + p.views) / 12.0) + 0.10 * LEAST(1.0, COALESCE(s.rating, 0) / 5.0)) DESC
      LIMIT %s
    '''
    # q vector is used twice: similarity projection + ordering.
    query_params = [qlit] + params + [qlit, payload.limit]
    with db() as conn:
        rows = conn.execute(sql, query_params).fetchall()

    ids = [r[0] for r in rows]
    scores = {r[0]: round(float(r[1]) * 100, 2) for r in rows}
    explanation = ["Matched by meaning, specifications, seller quality and marketplace popularity."]
    if intent.get("quantity"):
        explanation.append(f"Detected quantity: {intent['quantity']} {intent.get('unit', '')}".strip())
    if intent.get("budgetMax"):
        explanation.append(f"Detected budget ceiling: ₹{int(intent['budgetMax']):,}")
    return {"ids": ids, "scores": scores, "intent": intent, "explanation": explanation}


@app.post("/match-suppliers")
def match_suppliers(payload: dict[str, Any]):
    req = payload.get("requirement") or {}
    city = payload.get("city")
    text = " | ".join([str(req.get("product") or req.get("rawQuery") or ""), str(req.get("attributes") or "")])
    qvec = model.encode([text], normalize_embeddings=True)[0]
    qlit = vector_literal(qvec)
    limit = int(payload.get("limit") or 12)

    with db() as conn:
        rows = conn.execute('''
          SELECT s.id,
                 MAX(1 - (pe.embedding <=> %s::vector)) AS semantic_score,
                 LEAST(1.0, COALESCE(s.rating, 0) / 5.0) AS seller_score,
                 CASE WHEN %s IS NOT NULL AND LOWER(COALESCE(s.city, '')) = LOWER(%s) THEN 1.0 ELSE 0.0 END AS city_score,
                 COUNT(*) AS listing_count
          FROM "ProductEmbedding" pe
          JOIN "Product" p ON p.id = pe."productId"
          JOIN "SellerProfile" s ON s.id = p."sellerId"
          WHERE p.status = 'ACTIVE' AND s.status = 'APPROVED'
          GROUP BY s.id, s.rating, s.city
          ORDER BY (0.72 * MAX(1 - (pe.embedding <=> %s::vector)) + 0.18 * LEAST(1.0, COALESCE(s.rating,0)/5.0) + 0.10 * CASE WHEN %s IS NOT NULL AND LOWER(COALESCE(s.city,'')) = LOWER(%s) THEN 1.0 ELSE 0.0 END) DESC
          LIMIT %s
        ''', (qlit, city, city, qlit, city, city, limit)).fetchall()

    sellers = []
    for r in rows:
        score = round(float(r[1]) * 72 + float(r[2]) * 18 + float(r[3]) * 10, 1)
        reasons = ["Relevant products", f"{int(r[4])} active matching listings"]
        if city and r[3] == 1:
            reasons.insert(1, "Located in your selected city")
        sellers.append({"sellerId": r[0], "score": score, "reasons": reasons})
    return {"sellers": sellers}
