import { PaymentStatus, Prisma } from "@prisma/client";
import { prisma } from "../../../lib/prisma";

export type PaymentProviderKind = "CASHFREE" | "RAZORPAY" | "MOCK" | "UPI_DIRECT";

export interface CreatePaymentRecordInput {
  orderId: string;
  userId: string;
  provider: PaymentProviderKind;
  providerOrderId?: string | null;
  providerPaymentId?: string | null;
  amount: number;
  currency?: string;
  status: string;
  paymentMethod?: string | null;
  failureReason?: string | null;
  rawResponse?: Prisma.JsonValue | Record<string, unknown> | null;
}

export const paymentService = {
  async createOrUpdate(input: CreatePaymentRecordInput) {
    return prisma.payment.upsert({
      where: { orderId: input.orderId },
      create: {
        orderId: input.orderId,
        userId: input.userId,
        provider: input.provider,
        providerOrderId: input.providerOrderId ?? null,
        providerPaymentId: input.providerPaymentId ?? null,
        amount: input.amount,
        currency: input.currency ?? "INR",
        status: input.status as PaymentStatus,
        paymentMethod: input.paymentMethod ?? "ONLINE",
        failureReason: input.failureReason ?? null,
        rawResponse: input.rawResponse == null ? undefined : (input.rawResponse as Prisma.InputJsonValue),
      },
      update: {
        provider: input.provider,
        providerOrderId: input.providerOrderId ?? undefined,
        providerPaymentId: input.providerPaymentId ?? undefined,
        amount: input.amount,
        currency: input.currency ?? undefined,
        status: input.status as PaymentStatus,
        paymentMethod: input.paymentMethod ?? undefined,
        failureReason: input.failureReason ?? undefined,
        rawResponse: input.rawResponse == null ? undefined : (input.rawResponse as Prisma.InputJsonValue),
        paidAt: input.status === "PAID" ? new Date() : undefined,
      },
    });
  },

  async updateByOrderId(orderId: string, input: Partial<CreatePaymentRecordInput> & { status?: string }) {
    return prisma.payment.update({
      where: { orderId },
      data: {
        provider: input.provider,
        providerOrderId: input.providerOrderId ?? undefined,
        providerPaymentId: input.providerPaymentId ?? undefined,
        amount: input.amount,
        currency: input.currency,
        status: input.status as PaymentStatus | undefined,
        paymentMethod: input.paymentMethod,
        failureReason: input.failureReason,
        rawResponse: input.rawResponse == null ? undefined : (input.rawResponse as Prisma.InputJsonValue),
        paidAt: input.status === "PAID" ? new Date() : undefined,
      },
    });
  },
};
