import { Hono } from "hono";
import { auth } from "./routes/auth";
import { HTTPException } from "hono/http-exception";
import { prettyJSON } from "hono/pretty-json";
import { cart } from "./routes/cart";
import { db } from "./db";
import { sql } from "drizzle-orm";
import { product } from "./routes/product";
import { admin } from "./routes/admin";
import { order } from "./routes/order";
import { payment } from "./routes/payment";

const app = new Hono();

app.use(prettyJSON());
app.route("/auth", auth);
app.route("/cart", cart);
app.route("/products", product);
app.route("/admin", admin);
app.route("/orders", order);
app.route("/payments", payment);
app.get("/health", async (c) => {
  await db.execute(sql`SELECT 1`);

  return c.json("OK");
});

app.onError((err, c) => {
  if (err instanceof HTTPException) {
    return c.json(
      {
        error: {
          code: "http_error",
          message: err.message,
        },
      },
      err.status,
    );
  }

  console.error(err);

  return c.json(
    {
      error: {
        code: "internal_error",
        message: "Internal server error",
      },
    },
    500,
  );
});

export default app;
