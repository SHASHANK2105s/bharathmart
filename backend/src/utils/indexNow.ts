import axios from "axios";

export const INDEXNOW_HOST = process.env.INDEXNOW_HOST || process.env.PRODUCTION_DOMAIN_HOST || "bharathmart-frontend.onrender.com";
export const INDEXNOW_KEY = process.env.INDEXNOW_KEY || "3a8c519d7b42426bb94c1e89df9102c7";
export const INDEXNOW_KEY_LOCATION =
  process.env.INDEXNOW_KEY_LOCATION || `https://${INDEXNOW_HOST}/3a8c519d7b42426bb94c1e89df9102c7.txt`;

export async function submitUrlsToIndexNow(urls: string[]): Promise<{ success: boolean; submittedCount: number; errors: any[] }> {
  if (!urls || urls.length === 0) {
    return { success: true, submittedCount: 0, errors: [] };
  }

  // Ensure full canonical URLs
  const cleanUrls = urls.map((u) => (u.startsWith("http") ? u : `https://${INDEXNOW_HOST}${u.startsWith("/") ? "" : "/"}${u}`));

  const payload = {
    host: INDEXNOW_HOST,
    key: INDEXNOW_KEY,
    keyLocation: INDEXNOW_KEY_LOCATION,
    urlList: cleanUrls,
  };

  const endpoints = [
    "https://www.bing.com/indexnow",
    "https://api.indexnow.org/indexnow",
  ];

  const errors: any[] = [];
  let submittedCount = 0;

  for (const endpoint of endpoints) {
    try {
      const response = await axios.post(endpoint, payload, {
        headers: {
          "Content-Type": "application/json; charset=utf-8",
        },
        timeout: 10000,
      });
      if (response.status >= 200 && response.status < 300) {
        submittedCount += cleanUrls.length;
      }
    } catch (err: any) {
      errors.push({
        endpoint,
        status: err.response?.status,
        data: err.response?.data || err.message,
      });
    }
  }

  return {
    success: errors.length < endpoints.length,
    submittedCount,
    errors,
  };
}

export async function submitProductToIndexNow(productId: string): Promise<boolean> {
  try {
    const url = `https://${INDEXNOW_HOST}/products/${productId}`;
    const result = await submitUrlsToIndexNow([url]);
    return result.success;
  } catch (err) {
    console.error(`[IndexNow] Failed to submit product ${productId}:`, err);
    return false;
  }
}


