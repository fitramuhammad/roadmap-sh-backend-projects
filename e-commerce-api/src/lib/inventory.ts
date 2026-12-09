import { eq, sql } from "drizzle-orm";
import { db } from "../db";
import { orderItems, products } from "../db/schema";

type Transaction = Parameters<Parameters<typeof db.transaction>[0]>[0];

export const restoreOrderStock = async (tx: Transaction, orderId: number) => {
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
