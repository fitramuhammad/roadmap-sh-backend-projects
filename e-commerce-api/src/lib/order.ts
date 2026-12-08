import {
  and,
  asc,
  count,
  desc,
  eq,
  type SQL,
} from "drizzle-orm";
import { HTTPException } from "hono/http-exception";
import { z } from "zod";
import { db } from "../db/index";
import { orderItems, orders } from "../db/schema";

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

  return {
    ...order,
    items: rows.map((item) => ({
      ...item,
      lineTotal: item.unitPrice * item.quantity,
    })),
  };
};
