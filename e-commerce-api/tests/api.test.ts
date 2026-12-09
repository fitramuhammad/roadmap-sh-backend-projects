import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { eq } from "drizzle-orm";
import app from "../src/index";
import { db } from "../src/db";
import { carts, orders, payments, products, users } from "../src/db/schema";
import { env } from "../src/config/env";

type ApiResponse = {
  status: number;
  body: any;
};

const api = async (
  path: string,
  options: {
    method?: string;
    token?: string;
    body?: unknown;
  } = {},
): Promise<ApiResponse> => {
  const headers: Record<string, string> = {};

  if (options.token) {
    headers.Authorization = `Bearer ${options.token}`;
  }

  if (options.body !== undefined) {
    headers["Content-Type"] = "application/json";
  }

  const response = await app.request(path, {
    method: options.method ?? "GET",
    headers,
    body:
      options.body === undefined ? undefined : JSON.stringify(options.body),
  });

  const text = await response.text();

  return {
    status: response.status,
    body: text ? JSON.parse(text) : null,
  };
};

const callbackToken = env.XENDIT_CALLBACK_TOKEN ?? "";

const sendWebhook = async (
  body: Record<string, unknown>,
  token = callbackToken,
): Promise<ApiResponse> => {
  const response = await app.request("/payments/xendit/webhook", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-callback-token": token,
    },
    body: JSON.stringify(body),
  });
  const text = await response.text();

  return {
    status: response.status,
    body: text ? JSON.parse(text) : null,
  };
};

let token = "";
let userId = 0;
let productId = 0;
let productSlug = "";
const productPrice = 125_000;

const productStock = async (id: number) => {
  const [row] = await db
    .select({ stock: products.stock })
    .from(products)
    .where(eq(products.id, id));

  return row?.stock ?? -1;
};

const checkout = async (quantity = 1) => {
  const added = await api("/cart/items", {
    method: "POST",
    token,
    body: { productId, quantity },
  });
  expect(added.status).toBe(200);

  const created = await api("/orders", { method: "POST", token });
  expect(created.status).toBe(201);

  return created.body as { id: number; status: string; total: number };
};

const addPendingPayment = async (orderId: number, amount: number) => {
  const providerPaymentId = `test-invoice-${crypto.randomUUID()}`;

  await db.insert(payments).values({
    orderId,
    provider: "xendit",
    providerPaymentId,
    status: "pending",
    amount,
    currency: "idr",
  });

  return providerPaymentId;
};

beforeAll(async () => {
  const email = `test-${Date.now()}@example.com`;
  const signup = await api("/auth/signup", {
    method: "POST",
    body: { email, password: "password123", name: "API Tester" },
  });

  expect(signup.status).toBe(201);
  token = signup.body.token;

  const me = await api("/auth/me", { token });
  userId = me.body.id;

  await db.update(users).set({ role: "admin" }).where(eq(users.id, userId));

  productSlug = `test-product-${Date.now()}`;
  const created = await api("/products", {
    method: "POST",
    token,
    body: {
      slug: productSlug,
      name: "Test Product",
      price: productPrice,
      stock: 50,
      currency: "idr",
    },
  });

  expect(created.status).toBe(201);
  productId = created.body.id;
});

afterAll(async () => {
  if (userId) {
    await db.delete(orders).where(eq(orders.userId, userId));
    await db.delete(carts).where(eq(carts.userId, userId));
    await db.delete(users).where(eq(users.id, userId));
  }

  if (productId) {
    await db.delete(products).where(eq(products.id, productId));
  }
});

describe("checkout", () => {
  test("creates an order, reserves stock, and cancels it", async () => {
    const stockBefore = await productStock(productId);
    const order = await checkout(2);

    expect(order.status).toBe("pending");
    expect(order.total).toBe(productPrice * 2);
    expect(await productStock(productId)).toBe(stockBefore - 2);

    const cart = await api("/cart", { token });
    expect(cart.body.checkoutable).toBe(false);

    const cancelled = await api(`/orders/${order.id}/cancel`, {
      method: "POST",
      token,
    });

    expect(cancelled.status).toBe(200);
    expect(cancelled.body.status).toBe("cancelled");
    expect(await productStock(productId)).toBe(stockBefore);

    const again = await api(`/orders/${order.id}/cancel`, {
      method: "POST",
      token,
    });
    expect(again.status).toBe(409);
  });
});

describe("xendit webhook", () => {
  test("marks a paid order and ignores duplicate notifications", async () => {
    const stockBefore = await productStock(productId);
    const order = await checkout(1);
    const providerPaymentId = await addPendingPayment(order.id, order.total);
    const paidAt = new Date("2026-12-09T10:00:00.000Z").toISOString();

    const paid = await sendWebhook({
      id: providerPaymentId,
      external_id: `order-${order.id}`,
      status: "PAID",
      amount: order.total,
      paid_amount: order.total,
      paid_at: paidAt,
    });

    expect(paid.status).toBe(200);
    expect(paid.body).toEqual({ processed: true, status: "succeeded" });

    const detail = await api(`/orders/${order.id}`, { token });
    expect(detail.body.status).toBe("paid");
    expect(detail.body.paidAt).toBe(paidAt);
    expect(await productStock(productId)).toBe(stockBefore - 1);

    const duplicate = await sendWebhook({
      id: providerPaymentId,
      external_id: `order-${order.id}`,
      status: "PAID",
      amount: order.total,
      paid_amount: order.total,
      paid_at: paidAt,
    });

    expect(duplicate.body).toEqual({
      processed: false,
      reason: "Payment already processed",
    });
    expect(await productStock(productId)).toBe(stockBefore - 1);
  });

  test("refunds a paid order and restores stock once", async () => {
    const stockBefore = await productStock(productId);
    const order = await checkout(2);
    const providerPaymentId = await addPendingPayment(order.id, order.total);

    await sendWebhook({
      id: providerPaymentId,
      external_id: `order-${order.id}`,
      status: "PAID",
      amount: order.total,
      paid_amount: order.total,
    });

    expect(await productStock(productId)).toBe(stockBefore - 2);

    const refunded = await sendWebhook({
      id: providerPaymentId,
      external_id: `order-${order.id}`,
      status: "REFUNDED",
      amount: order.total,
    });

    expect(refunded.body).toEqual({ processed: true, status: "refunded" });
    expect(await productStock(productId)).toBe(stockBefore);

    const detail = await api(`/orders/${order.id}`, { token });
    expect(detail.body.status).toBe("refunded");

    const duplicate = await sendWebhook({
      id: providerPaymentId,
      external_id: `order-${order.id}`,
      status: "REFUNDED",
      amount: order.total,
    });

    expect(duplicate.body).toEqual({
      processed: false,
      reason: "Payment already processed",
    });
    expect(await productStock(productId)).toBe(stockBefore);
  });

  test("expires an unpaid order and restores stock", async () => {
    const stockBefore = await productStock(productId);
    const order = await checkout(1);
    const providerPaymentId = await addPendingPayment(order.id, order.total);

    const expired = await sendWebhook({
      id: providerPaymentId,
      external_id: `order-${order.id}`,
      status: "EXPIRED",
      amount: order.total,
    });

    expect(expired.body).toEqual({ processed: true, status: "failed" });
    expect(await productStock(productId)).toBe(stockBefore);

    const detail = await api(`/orders/${order.id}`, { token });
    expect(detail.body.status).toBe("failed");
  });

  test("rejects missing paid amount and amount mismatches", async () => {
    const order = await checkout(1);
    const providerPaymentId = await addPendingPayment(order.id, order.total);

    const missingAmount = await sendWebhook({
      id: providerPaymentId,
      external_id: `order-${order.id}`,
      status: "PAID",
      amount: order.total,
    });
    expect(missingAmount.status).toBe(400);

    const mismatch = await sendWebhook({
      id: providerPaymentId,
      external_id: `order-${order.id}`,
      status: "PAID",
      amount: order.total,
      paid_amount: order.total - 1,
    });
    expect(mismatch.status).toBe(400);

    const badToken = await sendWebhook(
      {
        id: providerPaymentId,
        external_id: `order-${order.id}`,
        status: "PAID",
        amount: order.total,
        paid_amount: order.total,
      },
      "wrong-token",
    );
    expect(badToken.status).toBe(401);
  });
});
