// React Native helper for resilient product & uploaded media URLs
import { API_BASE_URL } from '../api/client';

const FALLBACK_PACKAGING = "https://images.unsplash.com/photo-1586528116311-ad8dd3c8310d?auto=format&fit=crop&w=600&q=80";
const FALLBACK_MACHINERY = "https://images.unsplash.com/photo-1581091226825-a6a2a5aee158?auto=format&fit=crop&w=600&q=80";

export function resolveMediaUrl(rawUrl) {
  if (!rawUrl || typeof rawUrl !== 'string') return null;
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;
  if (trimmed.startsWith('/uploads/') || trimmed.startsWith('/media/')) {
    return `${API_BASE_URL}${trimmed}`;
  }
  if (/^https?:\/\/(localhost|127\.0\.0\.1):4000\//i.test(trimmed)) {
    return `${API_BASE_URL}${trimmed.replace(/^https?:\/\/(localhost|127\.0\.0\.1):4000/i, '')}`;
  }
  return trimmed;
}

export function getProductImageUrl(product, index = 0) {
  if (!product) return FALLBACK_PACKAGING;

  const resolved = resolveMediaUrl(product.images?.[index]);
  if (resolved) {
    return resolved;
  }

  const name = (product.name || "").toLowerCase();
  if (/truck|stacker|pallet|conveyor|sealer|tunnel|strapping|wrapper|trolley|coder|packaging/i.test(name)) {
    return FALLBACK_PACKAGING;
  }

  return FALLBACK_MACHINERY;
}

