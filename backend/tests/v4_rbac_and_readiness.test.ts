import { describe, it, expect, beforeAll } from "vitest";
import { createShipment } from "../src/utils/shippingAdapter";
import { sendEmail } from "../src/utils/emailAdapter";

describe("BharathMart V4 Production Cutover & Security Guards", () => {
  beforeAll(() => {
    process.env.DATABASE_URL =
      process.env.DATABASE_URL ||
      "postgresql://bharathmart:bharathmart@localhost:5432/bharathmart_v2_dev?schema=public";
  });

  it("refuses fake MOCK shipment creation when NODE_ENV=production and SHIPPING_PROVIDER!=shiprocket", async () => {
    const prevEnv = process.env.NODE_ENV;
    const prevProv = process.env.SHIPPING_PROVIDER;
    try {
      process.env.NODE_ENV = "production";
      process.env.SHIPPING_PROVIDER = "mock";
      await expect(
        createShipment({
          orderId: "ord-prod-test",
          customerName: "Test Buyer",
          address: {
            line1: "100 Industrial Estate",
            city: "Coimbatore",
            state: "Tamil Nadu",
            pincode: "641001",
            phone: "9876543210",
          },
          items: [{ name: "VFFS Machine", quantity: 1, price: 250000 }],
          totalAmount: 250000,
          paymentMethod: "ONLINE",
        })
      ).rejects.toThrow(/SHIPPING_PROVIDER=shiprocket/i);
    } finally {
      process.env.NODE_ENV = prevEnv;
      if (prevProv === undefined) delete process.env.SHIPPING_PROVIDER;
      else process.env.SHIPPING_PROVIDER = prevProv;
    }
  });

  it("refuses console email silent-ok when NODE_ENV=production", async () => {
    const prevEnv = process.env.NODE_ENV;
    const prevProv = process.env.EMAIL_PROVIDER;
    try {
      process.env.NODE_ENV = "production";
      process.env.EMAIL_PROVIDER = "console";
      const res = await sendEmail({
        to: "buyer@example.com",
        subject: "Verification Code",
        text: "Secret code 999888",
      });
      expect(res.ok).toBe(false);
      expect(res.provider).toBe("unconfigured");
    } finally {
      process.env.NODE_ENV = prevEnv;
      if (prevProv === undefined) delete process.env.EMAIL_PROVIDER;
      else process.env.EMAIL_PROVIDER = prevProv;
    }
  });

  it("mobile offlineQueue (Journey J) prevents duplicate execution across rapid offline re-taps", async () => {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const { enqueueOfflineAction, flushOfflineQueue, getOfflineQueue } = require("../../mobile/src/lib/offlineQueue.js");
    const store = new Map<string, string>();
    const memStorage = {
      getItem: async (k: string) => store.get(k) ?? null,
      setItem: async (k: string, v: string) => {
        store.set(k, v);
      },
    };
    const r1 = await enqueueOfflineAction(
      { method: "POST", path: "/api/seller-tasks/task-1/done", body: { done: true }, dedupKey: "task-1-done" },
      memStorage
    );
    const r2 = await enqueueOfflineAction(
      { method: "POST", path: "/api/seller-tasks/task-1/done", body: { done: true }, dedupKey: "task-1-done" },
      memStorage
    );
    expect(r1.deduplicated).toBe(false);
    expect(r1.queueLength).toBe(1);
    expect(r2.deduplicated).toBe(true);
    expect((await getOfflineQueue(memStorage)).length).toBe(1);

    const calls: string[] = [];
    const flushed = await flushOfflineQueue(
      async (path: string) => {
        calls.push(path);
        return { ok: true };
      },
      "token-123",
      memStorage
    );
    expect(flushed.synced).toBe(1);
    expect(calls).toEqual(["/api/seller-tasks/task-1/done"]);
    expect((await getOfflineQueue(memStorage)).length).toBe(0);
  });
});
