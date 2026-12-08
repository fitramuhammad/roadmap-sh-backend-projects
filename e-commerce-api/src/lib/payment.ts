import { timingSafeEqual } from "node:crypto";
import { and, eq, sql } from "drizzle-orm";
import { HTTPException } from "hono/http-exception";
import { z } from "zod";
import { env } from "../config/env";
import { db } from "../db/index";
import { orderItems, orders, payments, products, users } from "../db/schema";
import { createXenditInvoice } from "./xendit";

export const xenditWebhookSchema = z.object({
  id: z.string().min(1),
  external_id: z.string().min(1),
  status: z.string().min(1),
  amount: z.number().int().nonnegative().optional(),
  paid_amount: z.number().int().nonnegative().optional(),
  paid_at: z.coerce.date().optional(),
});

export type XenditWebhook = z.infer<typeof xenditWebhookSchema>;

const paymentStatusMap: Record<
  string,
  "succeeded" | "failed" | "refunded"
> = {
  PAID: "succeeded",
  SETTLED: "succeeded",
  EXPIRED: "failed",
  REFUNDED: "refunded",
};

export const verifyXenditCallbackToken = (token: string | undefined) => {
  const expected = env.XENDIT_CALLBACK_TOKEN;

  if (!expected) {
    throw new HTTPException(503, {
      message: "Payment provider is not configured",
    });
  }

  if (!token || token.length !== expected.length) {
    return false;
  }

  return timingSafeEqual(Buffer.from(token), Buffer.from(expected));
};

export const createPayment = async (userId: number, orderId: number) => {
  const payment = await db.transaction(async (tx) => {
    const [order] = await tx
      .select({
        id: orders.id,
        status: orders.status,
        total: orders.total,
        currency: orders.currency,
      })
      .from(orders)
      .where(and(eq(orders.id, orderId), eq(orders.userId, userId)))
      .for("update");

    if (!order) {
      throw new HTTPException(404, { message: "Order not found" });
    }

    if (order.status !== "pending") {
      throw new HTTPException(409, {
        message: `Order is ${order.status}`,
      });
    }

    const [existing] = await tx
      .select({ id: payments.id })
      .from(payments)
      .where(
        and(eq(payments.orderId, orderId), eq(payments.status, "pending")),
      );

    if (existing) {
      throw new HTTPException(409, {
        message: "Payment already pending",
      });
    }

    const [created] = await tx
      .insert(payments)
      .values({
        orderId,
        provider: "xendit",
        status: "pending",
        amount: order.total,
        currency: order.currency,
      })
      .returning();

    if (!created) {
      throw new HTTPException(500, {
        message: "Failed to create payment",
      });
    }

    return created;
  });

  const [user] = await db
    .select({ email: users.email })
    .from(users)
    .where(eq(users.id, userId));

  try {
    const invoice = await createXenditInvoice({
      externalId: `order-${orderId}-payment-${payment.id}`,
      amount: payment.amount,
      description: `Order #${orderId}`,
      payerEmail: user?.email,
    });

    const [updated] = await db
      .update(payments)
      .set({ providerPaymentId: invoice.id, updatedAt: new Date() })
      .where(eq(payments.id, payment.id))
      .returning();

    return {
      ...updated,
      invoiceUrl: invoice.invoice_url,
    };
  } catch (error) {
    await db.delete(payments).where(eq(payments.id, payment.id));

    throw error;
  }
};

type Transaction = Parameters<Parameters<typeof db.transaction>[0]>[0];

const restoreStock = async (tx: Transaction, orderId: number) => {
  const items = await tx
    .select({
      productId: orderItems.productId,
      quantity: orderItems.quantity,
    })
    .from(orderItems)
    .where(eq(orderItems.orderId, orderId));

  for (const item of items) {
    if (item.productId === null) {
      continue;
    }

    await tx
      .update(products)
      .set({
        stock: sql`${products.stock} + ${item.quantity}`,
        updatedAt: new Date(),
      })
      .where(eq(products.id, item.productId));
  }
};

export const handleXenditWebhook = async (payload: XenditWebhook) => {
  const nextStatus = paymentStatusMap[payload.status];

  return db.transaction(async (tx) => {
    const [payment] = await tx
      .select()
      .from(payments)
      .where(
        and(
          eq(payments.provider, "xendit"),
          eq(payments.providerPaymentId, payload.id),
        ),
      )
      .for("update");

    if (!payment) {
      throw new HTTPException(404, { message: "Payment not found" });
    }

    if (!nextStatus) {
      return { processed: false, reason: "Unhandled status" };
    }

    const isRefund = nextStatus === "refunded";
    const expectedStatus = isRefund ? "succeeded" : "pending";

    if (payment.status !== expectedStatus) {
      return { processed: false, reason: "Payment already processed" };
    }

    const [order] = await tx
      .select({
        id: orders.id,
        status: orders.status,
        paidAt: orders.paidAt,
      })
      .from(orders)
      .where(eq(orders.id, payment.orderId))
      .for("update");

    if (!order) {
      throw new HTTPException(404, { message: "Order not found" });
    }

    if (nextStatus === "succeeded") {
      if (payload.paid_amount === undefined) {
        throw new HTTPException(400, {
          message: "Missing paid amount",
        });
      }

      if (payload.paid_amount !== payment.amount) {
        throw new HTTPException(400, {
          message: "Payment amount mismatch",
        });
      }
    }

    if (nextStatus === "failed" && order.status === "pending") {
      await restoreStock(tx, order.id);
    }

    if (isRefund) {
      if (order.status !== "paid") {
        return { processed: false, reason: "Order is not paid" };
      }

      await restoreStock(tx, order.id);
    }

    const now = new Date();

    await tx
      .update(payments)
      .set({ status: nextStatus, updatedAt: now })
      .where(eq(payments.id, payment.id));

    const orderStatus: "paid" | "failed" | "refunded" =
      nextStatus === "succeeded"
        ? "paid"
        : nextStatus === "refunded"
          ? "refunded"
          : "failed";

    await tx
      .update(orders)
      .set({
        status: orderStatus,
        paidAt:
          nextStatus === "succeeded" ? (payload.paid_at ?? now) : order.paidAt,
        updatedAt: now,
      })
      .where(eq(orders.id, order.id));

    return { processed: true, status: nextStatus };
  });
};
