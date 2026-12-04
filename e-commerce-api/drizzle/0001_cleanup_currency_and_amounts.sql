ALTER TABLE "products" RENAME COLUMN "price_cents" TO "price";--> statement-breakpoint
ALTER TABLE "products" RENAME CONSTRAINT "products_price_cents_positive" TO "products_price_positive";--> statement-breakpoint
ALTER TABLE "orders" RENAME COLUMN "total_cents" TO "total";--> statement-breakpoint
ALTER TABLE "orders" RENAME CONSTRAINT "orders_total_cents_non_negative" TO "orders_total_non_negative";--> statement-breakpoint
ALTER TABLE "order_items" RENAME COLUMN "unit_price_cents" TO "unit_price";--> statement-breakpoint
ALTER TABLE "order_items" RENAME CONSTRAINT "order_items_unit_price_cents_non_negative" TO "order_items_unit_price_non_negative";--> statement-breakpoint
ALTER TABLE "payments" RENAME COLUMN "amount_cents" TO "amount";--> statement-breakpoint
ALTER TABLE "payments" RENAME CONSTRAINT "payments_amount_cents_positive" TO "payments_amount_positive";--> statement-breakpoint
ALTER TABLE "products" ALTER COLUMN "currency" SET DEFAULT 'idr';--> statement-breakpoint
ALTER TABLE "orders" ALTER COLUMN "currency" SET DEFAULT 'idr';--> statement-breakpoint
ALTER TABLE "payments" ALTER COLUMN "currency" SET DEFAULT 'idr';--> statement-breakpoint
UPDATE "products" SET "currency" = 'idr' WHERE "currency" = 'usd';--> statement-breakpoint
UPDATE "orders" SET "currency" = 'idr' WHERE "currency" = 'usd';--> statement-breakpoint
UPDATE "payments" SET "currency" = 'idr' WHERE "currency" = 'usd';
