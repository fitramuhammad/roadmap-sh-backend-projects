import { Hono } from "hono";
import { HTTPException } from "hono/http-exception";
import {
  handleXenditWebhook,
  verifyXenditCallbackToken,
  xenditWebhookSchema,
} from "../lib/payment";
import { validationError } from "../lib/validator-wrapper";

export const payment = new Hono();

payment.post("/xendit/webhook", async (c) => {
  const token = c.req.header("x-callback-token");

  if (!verifyXenditCallbackToken(token)) {
    throw new HTTPException(401, { message: "Invalid callback token" });
  }

  const body = await c.req.json().catch(() => null);
  const parsed = xenditWebhookSchema.safeParse(body);

  if (!parsed.success) {
    return c.json(validationError(parsed.error), 400);
  }

  const result = await handleXenditWebhook(parsed.data);

  return c.json(result);
});
