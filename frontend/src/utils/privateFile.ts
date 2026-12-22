import { AxiosInstance } from "axios";

/**
 * Normalizes a document or evidence URL so relative API paths work with the
 * authenticated axios client, and opens protected `/api/uploads/private/*`
 * assets via an authenticated Blob fetch rather than an unauthenticated `<a>`.
 */
export function isSafeDocumentUrl(url?: string | null): boolean {
  if (!url || typeof url !== "string") return false;
  return (
    /^https?:\/\//i.test(url) ||
    url.startsWith("/uploads/") ||
    url.startsWith("/api/uploads/")
  );
}

export function isPrivateApiUploadUrl(url: string): boolean {
  return (
    url.startsWith("/api/uploads/private/") ||
    url.startsWith("/uploads/private/")
  );
}

export async function openProtectedFile(
  api: AxiosInstance,
  rawUrl: string
): Promise<void> {
  if (!isSafeDocumentUrl(rawUrl)) return;

  if (!isPrivateApiUploadUrl(rawUrl)) {
    window.open(rawUrl, "_blank", "noopener,noreferrer");
    return;
  }

  // `api` already carries `baseURL` (typically `/api`), so strip a leading `/api`.
  const requestPath = rawUrl.startsWith("/api/") ? rawUrl.slice(4) : rawUrl;
  const res = await api.get(requestPath, { responseType: "blob" });
  const contentType =
    (res.headers && (res.headers["content-type"] as string)) ||
    res.data?.type ||
    "application/octet-stream";
  const blobUrl = URL.createObjectURL(
    new Blob([res.data], { type: contentType })
  );
  window.open(blobUrl, "_blank", "noopener,noreferrer");
  setTimeout(() => URL.revokeObjectURL(blobUrl), 60_000);
}
