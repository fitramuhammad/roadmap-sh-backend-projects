import { and, asc, eq, lt } from "drizzle-orm";
import { env } from "../config/env";
import { db } from "../db";
import { orders } from "../db/schema";
import { cancelPendingOrder } from "../lib/order";

export const cleanupPendingOrders = async (now = new Date()) => {
  const cutoff = new Date(
    now.getTime() - env.ORDER_PENDING_TTL_MINUTES * 60_000,
  );

  const stale = await db
    .select({ id: orders.id })
    .from(orders)
    .where(and(eq(orders.status, "pending"), lt(orders.createdAt, cutoff)))
    .orderBy(asc(orders.createdAt));

  const result = { cancelled: 0, failed: 0 };

  for (const order of stale) {
    try {
      await cancelPendingOrder({ orderId: order.id });
      result.cancelled += 1;
    } catch (error) {
      result.failed += 1;
      console.error(`Failed to cancel pending order ${order.id}`, error);
    }
  }

  return result;
};

if (import.meta.main) {
  const result = await cleanupPendingOrders();

  console.log(
    `Cleaned up pending orders: ${result.cancelled} cancelled, ${result.failed} failed`,
  );

  process.exit(result.failed > 0 ? 1 : 0);
}
