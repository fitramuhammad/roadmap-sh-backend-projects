import { Hono } from "hono";
import { jwt, type JwtVariables } from "hono/jwt";
import { env } from "../config/env";
import {
  addItem,
  addItemSchema,
  getCart,
  removeItem,
  removeItemParamSchema,
  updateItem,
  updateItemSchema,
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

cart.get("/", async (c) => {
  const payload = c.get("jwtPayload");
  const result = await getCart(Number(payload.sub));

  return c.json(result);
});

cart.post("/items", zValidator("json", addItemSchema), async (c) => {
  const payload = c.get("jwtPayload");
  const item = await addItem(Number(payload.sub), c.req.valid("json"));

  return c.json(item);
});

cart.patch(
  "/items/:productId",
  zValidator("param", removeItemParamSchema),
  zValidator("json", updateItemSchema),
  async (c) => {
    const payload = c.get("jwtPayload");
    const { productId } = c.req.valid("param");
    const { quantity } = c.req.valid("json");

    const item = await updateItem(Number(payload.sub), productId, quantity);

    return c.json(item);
  },
);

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
