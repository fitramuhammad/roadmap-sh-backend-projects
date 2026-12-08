import { Hono } from "hono";
import { type JwtVariables, jwt } from "hono/jwt";
import { env } from "../config/env";
import { assertAdmin } from "../lib/admin";
import {
  adminQueryParamsSchema,
  deactivateProduct,
  getAdminProducts,
  productIdParamSchema,
  updateProduct,
  updateProductSchema,
} from "../lib/product";
import { zValidator } from "../lib/validator-wrapper";

export const admin = new Hono<{ Variables: JwtVariables }>();

admin.use(
  "/*",
  jwt({
    secret: env.JWT_SECRET,
    alg: "HS256",
  }),
);
admin.use("/*", assertAdmin);

admin.get(
  "/products",
  zValidator("query", adminQueryParamsSchema),
  async (c) => {
    const result = await getAdminProducts(c.req.valid("query"));

    return c.json(result);
  },
);

admin.patch(
  "/products/:productId",
  zValidator("param", productIdParamSchema),
  zValidator("json", updateProductSchema),
  async (c) => {
    const { productId } = c.req.valid("param");
    const updated = await updateProduct(productId, c.req.valid("json"));

    return c.json(updated);
  },
);

admin.delete(
  "/products/:productId",
  zValidator("param", productIdParamSchema),
  async (c) => {
    const { productId } = c.req.valid("param");

    await deactivateProduct(productId);

    return c.body(null, 204);
  },
);
