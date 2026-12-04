import axios from "axios";

const baseURL = process.env.AI_SEARCH_URL || "http://127.0.0.1:8100";

export const aiSearchClient = axios.create({
  baseURL,
  timeout: Number(process.env.AI_SEARCH_TIMEOUT_MS || 8000),
  headers: { "Content-Type": "application/json" },
});

export async function aiSearch<T>(path: string, payload: unknown): Promise<T> {
  const response = await aiSearchClient.post<T>(path, payload);
  return response.data;
}
