import { Hono } from "hono";
import { jwt, type JwtVariables } from "hono/jwt";
import { env } from "../config/env";
import {
  addItem,
  addItemSchema,
  removeItem,
  removeItemParamSchema,
} from "../lib/cart";
import { zValidator } from "../lib/validator-wrapper";

export const cart = new Hono<{ Variables: JwtVariables }>();

cart.use(
  "/*",
  jwt({
    secret: env.JWT_SECRET,
    alg: "HS256",
  }),
);

cart.post("/items", zValidator("json", addItemSchema), async (c) => {
  const payload = c.get("jwtPayload");
  const item = await addItem(Number(payload.sub), c.req.valid("json"));

  return c.json(item);
});

cart.delete(
  "/items/:productId",
  zValidator("param", removeItemParamSchema),
  async (c) => {
    const payload = c.get("jwtPayload");
    const productId = c.req.valid("param");

    await removeItem(Number(payload.sub), productId);

    return c.body(null, 204);
  },
);
