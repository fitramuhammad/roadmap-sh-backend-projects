import { Hono } from "hono";
import { jwt, type JwtVariables } from "hono/jwt";
import { env } from "../config/env";
import { assertAdmin } from "../lib/auth";
import {
  addProduct,
  createProductSchema,
  getProducts,
  queryParamsSchema,
} from "../lib/product";
import { zValidator } from "../lib/validator-wrapper";

export const product = new Hono<{ Variables: JwtVariables }>();

product.get("/", zValidator("query", queryParamsSchema), async (c) => {
  const result = await getProducts(c.req.valid("query"));

  return c.json(result);
});

product.post(
  "/",
  jwt({
    secret: env.JWT_SECRET,
    alg: "HS256",
  }),
  zValidator("json", createProductSchema),
  async (c) => {
    const payload = c.get("jwtPayload");
    await assertAdmin(payload.sub);

    const created = await addProduct(c.req.valid("json"));

    c.header("Location", `/products/${created.slug}`);

    return c.json(created, 201);
  },
);
