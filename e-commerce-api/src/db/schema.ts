import {
  pgTable,
  uniqueIndex,
  index,
  foreignKey,
  serial,
  integer,
  timestamp,
  check,
  unique,
  text,
  boolean,
  pgEnum,
} from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";

export const cartStatus = pgEnum("cart_status", [
  "active",
  "converted",
  "abandoned",
]);
export const orderStatus = pgEnum("order_status", [
  "pending",
  "paid",
  "failed",
  "cancelled",
  "refunded",
]);
export const paymentStatus = pgEnum("payment_status", [
  "pending",
  "succeeded",
  "failed",
  "refunded",
]);
export const userRole = pgEnum("user_role", ["customer", "admin"]);

export const carts = pgTable(
  "carts",
  {
    id: serial().primaryKey().notNull(),
    userId: integer("user_id").notNull(),
    status: cartStatus().default("active").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "string" })
      .defaultNow()
      .notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true, mode: "string" })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    uniqueIndex("carts_one_active_per_user_idx")
      .using("btree", table.userId.asc().nullsLast().op("int4_ops"))
      .where(sql`(status = 'active'::cart_status)`),
    index("carts_user_id_idx").using(
      "btree",
      table.userId.asc().nullsLast().op("int4_ops"),
    ),
    foreignKey({
      columns: [table.userId],
      foreignColumns: [users.id],
      name: "carts_user_id_users_id_fk",
    }).onDelete("cascade"),
  ],
);

export const cartItems = pgTable(
  "cart_items",
  {
    id: serial().primaryKey().notNull(),
    cartId: integer("cart_id").notNull(),
    productId: integer("product_id").notNull(),
    quantity: integer().default(1).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "string" })
      .defaultNow()
      .notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true, mode: "string" })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    index("cart_items_cart_id_idx").using(
      "btree",
      table.cartId.asc().nullsLast().op("int4_ops"),
    ),
    uniqueIndex("cart_items_cart_id_product_id_idx").using(
      "btree",
      table.cartId.asc().nullsLast().op("int4_ops"),
      table.productId.asc().nullsLast().op("int4_ops"),
    ),
    foreignKey({
      columns: [table.cartId],
      foreignColumns: [carts.id],
      name: "cart_items_cart_id_carts_id_fk",
    }).onDelete("cascade"),
    foreignKey({
      columns: [table.productId],
      foreignColumns: [products.id],
      name: "cart_items_product_id_products_id_fk",
    }).onDelete("restrict"),
    check("cart_items_quantity_positive", sql`quantity > 0`),
  ],
);

export const products = pgTable(
  "products",
  {
    id: serial().primaryKey().notNull(),
    slug: text().notNull(),
    name: text().notNull(),
    description: text(),
    imageUrl: text("image_url"),
    priceCents: integer("price_cents").notNull(),
    currency: text().default("usd").notNull(),
    stock: integer().default(0).notNull(),
    isActive: boolean("is_active").default(true).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "string" })
      .defaultNow()
      .notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true, mode: "string" })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    unique("products_slug_unique").on(table.slug),
    check("products_price_cents_positive", sql`price_cents > 0`),
    check("products_stock_non_negative", sql`stock >= 0`),
  ],
);

export const users = pgTable(
  "users",
  {
    id: serial().primaryKey().notNull(),
    email: text().notNull(),
    passwordHash: text("password_hash").notNull(),
    name: text().notNull(),
    role: userRole().default("customer").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "string" })
      .defaultNow()
      .notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true, mode: "string" })
      .defaultNow()
      .notNull(),
  },
  (table) => [unique("users_email_unique").on(table.email)],
);

export const orders = pgTable(
  "orders",
  {
    id: serial().primaryKey().notNull(),
    userId: integer("user_id").notNull(),
    status: orderStatus().default("pending").notNull(),
    totalCents: integer("total_cents").notNull(),
    currency: text().default("usd").notNull(),
    paidAt: timestamp("paid_at", { withTimezone: true, mode: "string" }),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "string" })
      .defaultNow()
      .notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true, mode: "string" })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    index("orders_status_idx").using(
      "btree",
      table.status.asc().nullsLast().op("enum_ops"),
    ),
    index("orders_user_id_idx").using(
      "btree",
      table.userId.asc().nullsLast().op("int4_ops"),
    ),
    foreignKey({
      columns: [table.userId],
      foreignColumns: [users.id],
      name: "orders_user_id_users_id_fk",
    }).onDelete("restrict"),
    check("orders_total_cents_non_negative", sql`total_cents >= 0`),
  ],
);

export const orderItems = pgTable(
  "order_items",
  {
    id: serial().primaryKey().notNull(),
    orderId: integer("order_id").notNull(),
    productId: integer("product_id"),
    productName: text("product_name").notNull(),
    unitPriceCents: integer("unit_price_cents").notNull(),
    quantity: integer().notNull(),
  },
  (table) => [
    index("order_items_order_id_idx").using(
      "btree",
      table.orderId.asc().nullsLast().op("int4_ops"),
    ),
    foreignKey({
      columns: [table.orderId],
      foreignColumns: [orders.id],
      name: "order_items_order_id_orders_id_fk",
    }).onDelete("cascade"),
    foreignKey({
      columns: [table.productId],
      foreignColumns: [products.id],
      name: "order_items_product_id_products_id_fk",
    }).onDelete("set null"),
    check("order_items_quantity_positive", sql`quantity > 0`),
    check(
      "order_items_unit_price_cents_non_negative",
      sql`unit_price_cents >= 0`,
    ),
  ],
);

export const payments = pgTable(
  "payments",
  {
    id: serial().primaryKey().notNull(),
    orderId: integer("order_id").notNull(),
    provider: text().default("stripe").notNull(),
    providerPaymentId: text("provider_payment_id"),
    status: paymentStatus().default("pending").notNull(),
    amountCents: integer("amount_cents").notNull(),
    currency: text().default("usd").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "string" })
      .defaultNow()
      .notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true, mode: "string" })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    index("payments_order_id_idx").using(
      "btree",
      table.orderId.asc().nullsLast().op("int4_ops"),
    ),
    uniqueIndex("payments_provider_provider_payment_id_idx").using(
      "btree",
      table.provider.asc().nullsLast().op("text_ops"),
      table.providerPaymentId.asc().nullsLast().op("text_ops"),
    ),
    foreignKey({
      columns: [table.orderId],
      foreignColumns: [orders.id],
      name: "payments_order_id_orders_id_fk",
    }).onDelete("cascade"),
    check("payments_amount_cents_positive", sql`amount_cents > 0`),
  ],
);
