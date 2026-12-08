import { and, asc, eq, sql } from "drizzle-orm";
import { HTTPException } from "hono/http-exception";
import { z } from "zod";
import { db } from "../db/index";
import { cartItems, carts, products } from "../db/schema";

export const addItemSchema = z.object({
  productId: z.number().int().positive(),
  quantity: z.number().int().positive().default(1),
});

export const removeItemParamSchema = z.object({
  productId: z.coerce.number().int().positive(),
});

export const updateItemSchema = z.object({
  quantity: z.number().int().positive(),
});

export type AddItemInput = z.infer<typeof addItemSchema>;
export type RemoveItemParam = z.infer<typeof removeItemParamSchema>;
export type UpdateItemInput = z.infer<typeof updateItemSchema>;

type Transaction = Parameters<Parameters<typeof db.transaction>[0]>[0];

const getOrCreateActiveCart = async (tx: Transaction, userId: number) => {
  const [created] = await tx
    .insert(carts)
    .values({ userId })
    .onConflictDoNothing({
      target: carts.userId,
      where: sql`status = 'active'::cart_status`,
    })
    .returning({ id: carts.id });

  if (created) {
    return created.id;
  }

  const [existing] = await tx
    .select({ id: carts.id })
    .from(carts)
    .where(and(eq(carts.userId, userId), eq(carts.status, "active")));

  if (!existing) {
    throw new HTTPException(500, { message: "Failed to create cart" });
  }

  return existing.id;
};

export const getCart = async (userId: number) => {
  const [cart] = await db
    .select({ id: carts.id })
    .from(carts)
    .where(and(eq(carts.userId, userId), eq(carts.status, "active")));

  if (!cart) {
    return {
      id: null,
      items: [],
      total: 0,
      currency: "idr",
      checkoutable: false,
      unavailableItems: 0,
    };
  }

  const rows = await db
    .select({
      productId: cartItems.productId,
      quantity: cartItems.quantity,
      slug: products.slug,
      name: products.name,
      price: products.price,
      currency: products.currency,
      stock: products.stock,
      isActive: products.isActive,
    })
    .from(cartItems)
    .innerJoin(products, eq(cartItems.productId, products.id))
    .where(eq(cartItems.cartId, cart.id))
    .orderBy(asc(cartItems.createdAt));

  const items = rows.map((item) => ({
    ...item,
    lineTotal: item.price * item.quantity,
  }));

  const total = items.reduce((sum, item) => sum + item.lineTotal, 0);
  const unavailableItems = items.filter(
    (item) => !item.isActive || item.stock < item.quantity,
  ).length;

  return {
    id: cart.id,
    items,
    total,
    currency: "idr",
    checkoutable: items.length > 0 && unavailableItems === 0,
    unavailableItems,
  };
};

export const addItem = async (
  userId: number,
  { productId, quantity }: AddItemInput,
) => {
  return db.transaction(async (tx) => {
    const [product] = await tx
      .select({ id: products.id, stock: products.stock })
      .from(products)
      .where(and(eq(products.id, productId), eq(products.isActive, true)));

    if (!product) {
      throw new HTTPException(404, { message: "Product not found" });
    }

    const cartId = await getOrCreateActiveCart(tx, userId);

    await tx
      .select({ id: carts.id })
      .from(carts)
      .where(eq(carts.id, cartId))
      .for("update");

    const [existing] = await tx
      .select({ quantity: cartItems.quantity })
      .from(cartItems)
      .where(
        and(eq(cartItems.cartId, cartId), eq(cartItems.productId, productId)),
      );

    const nextQuantity = (existing?.quantity ?? 0) + quantity;

    if (nextQuantity > product.stock) {
      throw new HTTPException(409, { message: "Insufficient stock" });
    }

    const [item] = await tx
      .insert(cartItems)
      .values({ cartId, productId, quantity })
      .onConflictDoUpdate({
        target: [cartItems.cartId, cartItems.productId],
        set: {
          quantity: sql`${cartItems.quantity} + ${quantity}`,
          updatedAt: new Date(),
        },
      })
      .returning({
        cartId: cartItems.cartId,
        productId: cartItems.productId,
        quantity: cartItems.quantity,
      });

    if (!item) {
      throw new HTTPException(500, { message: "Failed to update cart" });
    }

    await tx
      .update(carts)
      .set({ updatedAt: new Date() })
      .where(eq(carts.id, cartId));

    return item;
  });
};

export const updateItem = async (
  userId: number,
  productId: number,
  quantity: number,
) => {
  return db.transaction(async (tx) => {
    const [cart] = await tx
      .select({ id: carts.id })
      .from(carts)
      .where(and(eq(carts.userId, userId), eq(carts.status, "active")))
      .for("update");

    if (!cart) {
      throw new HTTPException(404, { message: "Cart not found." });
    }

    const [product] = await tx
      .select({ id: products.id, stock: products.stock })
      .from(products)
      .where(and(eq(products.id, productId), eq(products.isActive, true)));

    if (!product) {
      throw new HTTPException(404, { message: "Product not found" });
    }

    if (quantity > product.stock) {
      throw new HTTPException(409, { message: "Insufficient stock" });
    }

    const [updated] = await tx
      .update(cartItems)
      .set({ quantity, updatedAt: new Date() })
      .where(
        and(eq(cartItems.cartId, cart.id), eq(cartItems.productId, productId)),
      )
      .returning({
        cartId: cartItems.cartId,
        productId: cartItems.productId,
        quantity: cartItems.quantity,
      });

    if (!updated) {
      throw new HTTPException(404, { message: "Cart item not found" });
    }

    await tx
      .update(carts)
      .set({ updatedAt: new Date() })
      .where(eq(carts.id, cart.id));

    return updated;
  });
};

export const removeItem = async (
  userId: number,
  { productId }: RemoveItemParam,
) => {
  await db.transaction(async (tx) => {
    const [cart] = await tx
      .select({ id: carts.id })
      .from(carts)
      .where(and(eq(carts.userId, userId), eq(carts.status, "active")))
      .for("update");

    if (!cart) {
      throw new HTTPException(404, { message: "Cart not found." });
    }

    const removed = await tx
      .delete(cartItems)
      .where(
        and(eq(cartItems.cartId, cart.id), eq(cartItems.productId, productId)),
      )
      .returning({ id: cartItems.id });

    if (removed.length > 0) {
      await tx
        .update(carts)
        .set({ updatedAt: new Date() })
        .where(eq(carts.id, cart.id));
    }
  });
};
