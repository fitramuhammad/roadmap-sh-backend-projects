import {
  and,
  asc,
  count,
  desc,
  eq,
  sql,
  type SQL,
} from "drizzle-orm";
import { HTTPException } from "hono/http-exception";
import { z } from "zod";
import { db } from "../db/index";
import { cartItems, carts, orderItems, orders, payments, products } from "../db/schema";
import { restoreOrderStock } from "./inventory";
import { expireXenditInvoice } from "./xendit";

const orderStatusEnum = z.enum([
  "pending",
  "paid",
  "failed",
  "cancelled",
  "refunded",
]);

export const orderQueryParamsSchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  status: orderStatusEnum.optional(),
});

export const orderIdParamSchema = z.object({
  orderId: z.coerce.number().int().positive(),
});

export type OrderQueryParams = z.infer<typeof orderQueryParamsSchema>;
export type OrderIdParam = z.infer<typeof orderIdParamSchema>;

export const getOrders = async (
  userId: number,
  params: OrderQueryParams,
) => {
  const { page, limit, status } = params;

  const filters: SQL[] = [eq(orders.userId, userId)];

  if (status !== undefined) {
    filters.push(eq(orders.status, status));
  }

  const where = and(...filters);

  const [totalRow] = await db
    .select({ total: count() })
    .from(orders)
    .where(where);

  const total = totalRow?.total ?? 0;

  const items = await db
    .select({
      id: orders.id,
      status: orders.status,
      total: orders.total,
      currency: orders.currency,
      paidAt: orders.paidAt,
      createdAt: orders.createdAt,
      updatedAt: orders.updatedAt,
    })
    .from(orders)
    .where(where)
    .orderBy(desc(orders.createdAt), desc(orders.id))
    .limit(limit)
    .offset((page - 1) * limit);

  return {
    items,
    pagination: {
      page,
      limit,
      total,
      totalPages: Math.ceil(total / limit),
    },
  };
};

export const getOrderById = async (userId: number, orderId: number) => {
  const [order] = await db
    .select({
      id: orders.id,
      status: orders.status,
      total: orders.total,
      currency: orders.currency,
      paidAt: orders.paidAt,
      createdAt: orders.createdAt,
      updatedAt: orders.updatedAt,
    })
    .from(orders)
    .where(and(eq(orders.id, orderId), eq(orders.userId, userId)));

  if (!order) {
    throw new HTTPException(404, { message: "Order not found" });
  }

  const rows = await db
    .select({
      id: orderItems.id,
      productId: orderItems.productId,
      productName: orderItems.productName,
      unitPrice: orderItems.unitPrice,
      quantity: orderItems.quantity,
    })
    .from(orderItems)
    .where(eq(orderItems.orderId, order.id))
    .orderBy(asc(orderItems.id));

  const paymentRows = await db
    .select({
      id: payments.id,
      provider: payments.provider,
      providerPaymentId: payments.providerPaymentId,
      status: payments.status,
      amount: payments.amount,
      currency: payments.currency,
      invoiceUrl: payments.invoiceUrl,
      createdAt: payments.createdAt,
      updatedAt: payments.updatedAt,
    })
    .from(payments)
    .where(eq(payments.orderId, order.id))
    .orderBy(desc(payments.createdAt));

  return {
    ...order,
    items: rows.map((item) => ({
      ...item,
      lineTotal: item.unitPrice * item.quantity,
    })),
    payments: paymentRows,
  };
};

type CancelOrderOptions = {
  orderId: number;
  userId?: number;
};

export const cancelPendingOrder = async ({
  orderId,
  userId,
}: CancelOrderOptions) => {
  const filters: SQL[] = [eq(orders.id, orderId)];

  if (userId !== undefined) {
    filters.push(eq(orders.userId, userId));
  }

  const [order] = await db
    .select({
      id: orders.id,
      status: orders.status,
      total: orders.total,
      currency: orders.currency,
      paidAt: orders.paidAt,
      createdAt: orders.createdAt,
      updatedAt: orders.updatedAt,
    })
    .from(orders)
    .where(and(...filters));

  if (!order) {
    throw new HTTPException(404, { message: "Order not found" });
  }

  if (order.status !== "pending") {
    throw new HTTPException(409, {
      message: `Order is ${order.status}`,
    });
  }

  const [pendingPayment] = await db
    .select({
      id: payments.id,
      providerPaymentId: payments.providerPaymentId,
    })
    .from(payments)
    .where(
      and(eq(payments.orderId, orderId), eq(payments.status, "pending")),
    )
    .orderBy(desc(payments.createdAt))
    .limit(1);

  if (pendingPayment?.providerPaymentId) {
    await expireXenditInvoice(pendingPayment.providerPaymentId);
  }

  return db.transaction(async (tx) => {
    const [locked] = await tx
      .select({
        id: orders.id,
        status: orders.status,
        total: orders.total,
        currency: orders.currency,
        paidAt: orders.paidAt,
        createdAt: orders.createdAt,
        updatedAt: orders.updatedAt,
      })
      .from(orders)
      .where(and(eq(orders.id, orderId), eq(orders.status, "pending")))
      .for("update");

    if (!locked) {
      throw new HTTPException(409, {
        message: "Order is no longer pending",
      });
    }

    const now = new Date();

    await tx
      .update(payments)
      .set({ status: "failed", updatedAt: now })
      .where(
        and(eq(payments.orderId, orderId), eq(payments.status, "pending")),
      );

    await restoreOrderStock(tx, orderId);

    const [cancelled] = await tx
      .update(orders)
      .set({ status: "cancelled", updatedAt: now })
      .where(eq(orders.id, orderId))
      .returning({
        id: orders.id,
        status: orders.status,
        total: orders.total,
        currency: orders.currency,
        paidAt: orders.paidAt,
        createdAt: orders.createdAt,
        updatedAt: orders.updatedAt,
      });

    return cancelled;
  });
};

export const cancelOrder = (userId: number, orderId: number) =>
  cancelPendingOrder({ orderId, userId });

export const createOrder = async (userId: number) => {
  return db.transaction(async (tx) => {
    const [cart] = await tx
      .select({ id: carts.id })
      .from(carts)
      .where(and(eq(carts.userId, userId), eq(carts.status, "active")))
      .for("update");

    if (!cart) {
      throw new HTTPException(404, { message: "Cart not found" });
    }

    const rows = await tx
      .select({
        productId: cartItems.productId,
        quantity: cartItems.quantity,
        productName: products.name,
        unitPrice: products.price,
        stock: products.stock,
        isActive: products.isActive,
      })
      .from(cartItems)
      .innerJoin(products, eq(cartItems.productId, products.id))
      .where(eq(cartItems.cartId, cart.id))
      .orderBy(asc(cartItems.productId))
      .for("update");

    if (rows.length === 0) {
      throw new HTTPException(409, { message: "Cart is empty" });
    }

    for (const item of rows) {
      if (!item.isActive) {
        throw new HTTPException(409, {
          message: `Product ${item.productName} is no longer available`,
        });
      }

      if (item.stock < item.quantity) {
        throw new HTTPException(409, {
          message: `Insufficient stock for ${item.productName}`,
        });
      }
    }

    const total = rows.reduce(
      (sum, item) => sum + item.unitPrice * item.quantity,
      0,
    );

    const [created] = await tx
      .insert(orders)
      .values({ userId, total, currency: "idr" })
      .returning({
        id: orders.id,
        status: orders.status,
        total: orders.total,
        currency: orders.currency,
        paidAt: orders.paidAt,
        createdAt: orders.createdAt,
        updatedAt: orders.updatedAt,
      });

    if (!created) {
      throw new HTTPException(500, { message: "Failed to create order" });
    }

    const items = await tx
      .insert(orderItems)
      .values(
        rows.map((item) => ({
          orderId: created.id,
          productId: item.productId,
          productName: item.productName,
          unitPrice: item.unitPrice,
          quantity: item.quantity,
        })),
      )
      .returning({
        id: orderItems.id,
        productId: orderItems.productId,
        productName: orderItems.productName,
        unitPrice: orderItems.unitPrice,
        quantity: orderItems.quantity,
      });

    for (const item of rows) {
      await tx
        .update(products)
        .set({
          stock: sql`${products.stock} - ${item.quantity}`,
          updatedAt: new Date(),
        })
        .where(eq(products.id, item.productId));
    }

    await tx
      .update(carts)
      .set({ status: "converted", updatedAt: new Date() })
      .where(eq(carts.id, cart.id));

    return {
      ...created,
      items: items.map((item) => ({
        ...item,
        lineTotal: item.unitPrice * item.quantity,
      })),
    };
  });
};
