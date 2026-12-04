import axios from "axios";

const AI_SERVICE_URL = process.env.AI_SERVICE_URL || "http://127.0.0.1:8200";

const client = axios.create({
  baseURL: AI_SERVICE_URL,
  timeout: 30000,
  headers: { "Content-Type": "application/json" },
});

export async function aiProduction<T = any>(path: string, payload: unknown): Promise<T> {
  const response = await client.post<T>(path, payload);
  return response.data;
}
