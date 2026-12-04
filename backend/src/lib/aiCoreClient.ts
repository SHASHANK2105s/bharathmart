import axios from "axios";

const AI_CORE_URL = process.env.AI_CORE_URL || "http://127.0.0.1:8300";

const client = axios.create({
  baseURL: AI_CORE_URL,
  timeout: 30000,
  headers: { "Content-Type": "application/json" },
});

export async function aiCore<T = any>(path: string, payload: unknown): Promise<T> {
  const { data } = await client.post<T>(path, payload);
  return data;
}
