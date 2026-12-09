import { Hono } from "hono";
import { jwt, type JwtVariables } from "hono/jwt";
import { env } from "../config/env";
import {
  cancelOrder,
  createOrder,
  getOrderById,
  getOrders,
  orderIdParamSchema,
  orderQueryParamsSchema,
} from "../lib/order";
import { createPayment } from "../lib/payment";
import { zValidator } from "../lib/validator-wrapper";

export const order = new Hono<{ Variables: JwtVariables }>();

order.use(
  "/*",
  jwt({
    secret: env.JWT_SECRET,
    alg: "HS256",
  }),
);

order.post("/", async (c) => {
  const payload = c.get("jwtPayload");
  const created = await createOrder(Number(payload.sub));

  c.header("Location", `/orders/${created.id}`);

  return c.json(created, 201);
});

order.post(
  "/:orderId/payments",
  zValidator("param", orderIdParamSchema),
  async (c) => {
    const payload = c.get("jwtPayload");
    const { orderId } = c.req.valid("param");
    const { payment, reused } = await createPayment(Number(payload.sub), orderId);

    if (reused) {
      c.header("Location", `/orders/${orderId}/payments/${payment.id}`);
    }

    return c.json(payment, reused ? 200 : 201);
  },
);

order.post(
  "/:orderId/cancel",
  zValidator("param", orderIdParamSchema),
  async (c) => {
    const payload = c.get("jwtPayload");
    const { orderId } = c.req.valid("param");
    const cancelled = await cancelOrder(Number(payload.sub), orderId);

    return c.json(cancelled);
  },
);

order.get(
  "/",
  zValidator("query", orderQueryParamsSchema),
  async (c) => {
    const payload = c.get("jwtPayload");
    const result = await getOrders(Number(payload.sub), c.req.valid("query"));

    return c.json(result);
  },
);

order.get(
  "/:orderId",
  zValidator("param", orderIdParamSchema),
  async (c) => {
    const payload = c.get("jwtPayload");
    const { orderId } = c.req.valid("param");
    const result = await getOrderById(Number(payload.sub), orderId);

    return c.json(result);
  },
);
