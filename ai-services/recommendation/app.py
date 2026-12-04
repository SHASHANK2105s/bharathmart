from __future__ import annotations

import hashlib
import math
import os
from typing import Any, Dict, List, Optional

import numpy as np
from fastapi import FastAPI, HTTPException
from pydantic import BaseModel, Field
from sklearn.decomposition import TruncatedSVD
from sklearn.preprocessing import normalize

try:
    from sentence_transformers import SentenceTransformer
except Exception as exc:  # pragma: no cover
    SentenceTransformer = None
    _ST_IMPORT_ERROR = str(exc)

app = FastAPI(title="BharathMart AI Recommendation Engine", version="2.0.0")

MODEL_NAME = os.getenv("EMBEDDING_MODEL", "all-MiniLM-L6-v2")
EMBEDDING_WEIGHT = float(os.getenv("EMBEDDING_WEIGHT", "0.58"))
COLLAB_WEIGHT = float(os.getenv("COLLAB_WEIGHT", "0.27"))
POPULARITY_WEIGHT = float(os.getenv("POPULARITY_WEIGHT", "0.10"))
CATEGORY_WEIGHT = float(os.getenv("CATEGORY_WEIGHT", "0.05"))

_encoder = None
_catalog_cache: Dict[str, Any] = {"hash": None, "ids": [], "matrix": None, "products": {}}
_collab_cache: Dict[str, Any] = {"hash": None, "user_index": {}, "item_index": {}, "matrix": None, "item_factors": None}


class Product(BaseModel):
    id: str
    name: str
    description: str = ""
    categoryId: str
    categoryName: Optional[str] = None
    specs: Any = None
    priceMin: Optional[float] = None
    priceMax: Optional[float] = None
    priceFixed: Optional[float] = None
    moq: Optional[int] = None
    views: float = 0


class Signal(BaseModel):
    productId: str
    weight: float = 1
    type: str = "VIEW"


class Interaction(BaseModel):
    userId: str
    productId: str
    weight: float = 1


class RecommendRequest(BaseModel):
    mode: str = Field(pattern="^(personalized|similar)$")
    products: List[Product]
    targetProductId: Optional[str] = None
    signals: List[Signal] = []
    interactions: List[Interaction] = []
    accountType: Optional[str] = None
    limit: int = Field(default=12, ge=1, le=50)


def _get_encoder():
    global _encoder
    if _encoder is None:
        if SentenceTransformer is None:
            raise RuntimeError(f"sentence-transformers unavailable: {_ST_IMPORT_ERROR}")
        _encoder = SentenceTransformer(MODEL_NAME)
    return _encoder


def _product_text(p: Product) -> str:
    specs = p.specs
    if isinstance(specs, dict):
        specs_text = " ".join(f"{k} {v}" for k, v in specs.items())
    elif isinstance(specs, list):
        specs_text = " ".join(str(x) for x in specs)
    else:
        specs_text = str(specs or "")

    price_str = ""
    if p.priceFixed:
        price_str = f"price ₹{p.priceFixed}"
    elif p.priceMin and p.priceMax:
        price_str = f"price ₹{p.priceMin} to ₹{p.priceMax}"
    moq_str = f"moq {p.moq}" if p.moq else ""

    return " | ".join(filter(None, [p.name, p.description, p.categoryName, specs_text, price_str, moq_str]))


def _catalog_key(products: List[Product]) -> str:
    raw = "\n".join(f"{p.id}|{_product_text(p)}" for p in products)
    return hashlib.sha256(raw.encode()).hexdigest()


def _catalog_embeddings(products: List[Product]):
    key = _catalog_key(products)
    if _catalog_cache["hash"] == key:
        return _catalog_cache["ids"], _catalog_cache["matrix"]
    encoder = _get_encoder()
    texts = [_product_text(p) for p in products]
    matrix = encoder.encode(texts, normalize_embeddings=True, show_progress_bar=False)
    _catalog_cache.update({"hash": key, "ids": [p.id for p in products], "matrix": np.asarray(matrix), "products": {p.id: p for p in products}})
    return _catalog_cache["ids"], _catalog_cache["matrix"]


def _interaction_key(interactions: List[Interaction]) -> str:
    raw = "\n".join(f"{x.userId}|{x.productId}|{x.weight}" for x in interactions)
    return hashlib.sha256(raw.encode()).hexdigest()


def _collaborative_factors(interactions: List[Interaction]):
    if not interactions:
        return None
    key = _interaction_key(interactions)
    if _collab_cache["hash"] == key:
        return _collab_cache

    users = sorted({x.userId for x in interactions})
    items = sorted({x.productId for x in interactions})
    if len(users) < 2 or len(items) < 2:
        return None

    ui = {u: i for i, u in enumerate(users)}
    ii = {p: i for i, p in enumerate(items)}
    matrix = np.zeros((len(users), len(items)), dtype=np.float32)
    for x in interactions:
        matrix[ui[x.userId], ii[x.productId]] += float(x.weight)

    # Latent factors discover products that are consumed by similar users.
    max_components = min(32, matrix.shape[0] - 1, matrix.shape[1] - 1)
    if max_components < 1 or np.count_nonzero(matrix) < 3:
        return None
    svd = TruncatedSVD(n_components=max_components, random_state=42)
    user_factors = svd.fit_transform(matrix)
    item_factors = svd.components_.T
    item_factors = normalize(item_factors)
    _collab_cache.update({"hash": key, "user_index": ui, "item_index": ii, "matrix": matrix, "item_factors": item_factors, "user_factors": user_factors})
    return _collab_cache


def _signal_profile(signal_ids: List[tuple[str, float]], ids: List[str], matrix: np.ndarray):
    index = {pid: i for i, pid in enumerate(ids)}
    vec = np.zeros(matrix.shape[1], dtype=np.float32)
    total = 0.0
    for pid, weight in signal_ids:
        i = index.get(pid)
        if i is not None:
            vec += matrix[i] * float(weight)
            total += abs(float(weight))
    if total <= 0:
        return None
    norm = np.linalg.norm(vec)
    return vec / norm if norm else None


def _reason(mode: str, emb: float, collab: float, cat: float) -> str:
    if mode == "similar":
        return "AI semantic match using product embeddings"
    if collab > 0.55 and emb > 0.35:
        return "Recommended from similar buyers and your interests"
    if emb > 0.60:
        return "Matches products you have viewed or interacted with"
    if cat > 0.7:
        return "Based on your preferred product category"
    return "Popular among relevant products"


@app.get("/health")
def health():
    return {"ok": True, "version": "2.0.0", "embedding_model": MODEL_NAME, "model_loaded": _encoder is not None}


@app.post("/recommend")
def recommend(req: RecommendRequest):
    if not req.products:
        return {"recommendations": [], "model": "hybrid-v2"}
    if req.mode == "similar" and not req.targetProductId:
        raise HTTPException(400, "targetProductId is required for similar mode")

    ids, embeddings = _catalog_embeddings(req.products)
    by_id = {p.id: p for p in req.products}
    n = len(req.products)

    if req.mode == "similar":
        target_index = ids.index(req.targetProductId) if req.targetProductId in ids else -1
        if target_index < 0:
            raise HTTPException(404, "Target product not found in products payload")
        target = embeddings[target_index]
        semantic = np.clip(embeddings @ target, 0, 1)
        signal_scores = np.zeros(n)
        cat_scores = np.array([1.0 if p.categoryId == by_id[req.targetProductId].categoryId else 0.0 for p in req.products])
        popularity = np.array([math.log1p(max(0, p.views)) for p in req.products])
    else:
        signal_pairs = [(s.productId, s.weight) for s in req.signals]
        profile = _signal_profile(signal_pairs, ids, embeddings)
        semantic = np.clip(embeddings @ profile, 0, 1) if profile is not None else np.zeros(n)
        cat_counts: Dict[str, float] = {}
        for s in req.signals:
            p = by_id.get(s.productId)
            if p:
                cat_counts[p.categoryId] = cat_counts.get(p.categoryId, 0) + max(0, s.weight)
        top_cat = max(cat_counts, key=cat_counts.get) if cat_counts else None
        cat_scores = np.array([1.0 if top_cat and p.categoryId == top_cat else 0.0 for p in req.products])
        popularity = np.array([math.log1p(max(0, p.views)) for p in req.products])
        signal_scores = np.zeros(n)

    popularity = popularity / max(float(popularity.max()), 1.0)

    collab = _collaborative_factors(req.interactions)
    if collab and req.mode == "personalized":
        # Build the user's latent vector from the supplied signals and score all items.
        user_vec = np.zeros(collab["item_factors"].shape[1], dtype=np.float32)
        total = 0.0
        for s in req.signals:
            j = collab["item_index"].get(s.productId)
            if j is not None:
                user_vec += collab["item_factors"][j] * float(s.weight)
                total += abs(float(s.weight))
        if total:
            user_vec /= max(np.linalg.norm(user_vec), 1e-8)
            for i, pid in enumerate(ids):
                j = collab["item_index"].get(pid)
                if j is not None:
                    signal_scores[i] = max(0.0, float(collab["item_factors"][j] @ user_vec))
    elif collab and req.mode == "similar":
        j = collab["item_index"].get(req.targetProductId or "")
        if j is not None:
            target_factor = collab["item_factors"][j]
            for i, pid in enumerate(ids):
                k = collab["item_index"].get(pid)
                if k is not None:
                    signal_scores[i] = max(0.0, float(collab["item_factors"][k] @ target_factor))

    def _price_num(prod: Product) -> float:
        return float(prod.priceFixed or prod.priceMin or prod.priceMax or 0)

    price_sim = np.ones(n, dtype=np.float32)
    if req.mode == "similar" and req.targetProductId:
        target_p = by_id.get(req.targetProductId)
        tp_price = _price_num(target_p) if target_p else 0
        if tp_price > 0:
            for i, p in enumerate(req.products):
                pv = _price_num(p)
                if pv > 0:
                    price_sim[i] = float(min(pv, tp_price) / max(pv, tp_price))
                else:
                    price_sim[i] = 0.5

    # Calibrated multi-factor ranking combining semantic embeddings, price proximity, and behavior
    score = (
        0.50 * semantic
        + 0.15 * price_sim
        + 0.20 * signal_scores
        + 0.10 * popularity
        + 0.05 * cat_scores
    )

    blocked = set(s.productId for s in req.signals if s.type == "PURCHASE") if req.mode == "personalized" else {req.targetProductId}
    ranked = np.argsort(-score)
    out = []
    for idx in ranked:
        pid = ids[int(idx)]
        if pid in blocked:
            continue
        out.append({"productId": pid, "score": round(float(score[idx]), 6), "reason": _reason(req.mode, float(semantic[idx]), float(signal_scores[idx]), float(cat_scores[idx]))})
        if len(out) >= req.limit:
            break

    return {"recommendations": out, "model": "hybrid-v2", "features": ["semantic-embeddings", "collaborative-filtering", "behavior-signals", "popularity"]}
