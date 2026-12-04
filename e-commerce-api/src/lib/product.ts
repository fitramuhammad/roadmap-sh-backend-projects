import {
  and,
  asc,
  count,
  desc,
  eq,
  gte,
  ilike,
  lte,
  or,
  sql,
} from "drizzle-orm";
import { HTTPException } from "hono/http-exception";
import { z } from "zod";
import { db } from "../db/index";
import { products } from "../db/schema";

const sortEnum = z.enum(["newest", "price_asc", "price_desc", "name_asc"]);
const inStockEnum = z.enum(["true", "false"]);

export const queryParamsSchema = z
  .object({
    q: z.string().trim().max(100).optional(),
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(20),
    sort: sortEnum.default("newest"),
    minPrice: z.coerce.number().int().min(0).optional(),
    maxPrice: z.coerce.number().int().min(0).optional(),
    inStock: inStockEnum.optional(),
  })
  .refine(
    (value) =>
      value.minPrice === undefined ||
      value.maxPrice === undefined ||
      value.minPrice <= value.maxPrice,
    {
      message: "minPrice must be less than or equal to maxPrice",
      path: ["minPrice"],
    },
  );

export type QueryParams = z.infer<typeof queryParamsSchema>;

const productFields = {
  slug: z
    .string()
    .trim()
    .min(1)
    .max(120)
    .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/),
  name: z.string().trim().min(1).max(200),
  description: z.string().trim().max(2000).optional(),
  imageUrl: z.url().max(2048).optional(),
  price: z.int().positive().max(2_147_483_647),
  currency: z.enum(["idr"]).default("idr"),
  stock: z.int().nonnegative().default(0),
  isActive: z.boolean().default(true),
};

export const createProductSchema = z.object(productFields);
export const addProductsSchema = z.array(createProductSchema).min(1).max(100);

export type CreateProductInput = z.infer<typeof createProductSchema>;
export type AddProductsInput = z.infer<typeof addProductsSchema>;

const escapeLike = (value: string) => value.replace(/[\\%_]/g, "\\$&");

const getOrderBy = (sort: QueryParams["sort"]) => {
  switch (sort) {
    case "price_asc":
      return [asc(products.price), asc(products.id)];
    case "price_desc":
      return [desc(products.price), desc(products.id)];
    case "name_asc":
      return [asc(products.name), asc(products.id)];
    default:
      return [desc(products.createdAt), desc(products.id)];
  }
};

export const getProducts = async (params: QueryParams) => {
  const { q, page, limit, sort, minPrice, maxPrice, inStock } = params;

  const filters = [eq(products.isActive, true)];

  if (q) {
    const pattern = `%${escapeLike(q)}%`;
    const search = or(
      ilike(products.name, pattern),
      ilike(products.description, pattern),
      ilike(products.slug, pattern),
    );

    if (search) {
      filters.push(search);
    }
  }

  if (minPrice !== undefined) {
    filters.push(gte(products.price, minPrice));
  }

  if (maxPrice !== undefined) {
    filters.push(lte(products.price, maxPrice));
  }

  if (inStock === "true") {
    filters.push(sql`${products.stock} > 0`);
  }

  if (inStock === "false") {
    filters.push(eq(products.stock, 0));
  }

  const where = and(...filters);

  const [totalRow] = await db
    .select({ total: count() })
    .from(products)
    .where(where);

  const total = totalRow?.total ?? 0;

  const items = await db
    .select({
      id: products.id,
      slug: products.slug,
      name: products.name,
      description: products.description,
      imageUrl: products.imageUrl,
      price: products.price,
      currency: products.currency,
      stock: products.stock,
    })
    .from(products)
    .where(where)
    .orderBy(...getOrderBy(sort))
    .limit(limit)
    .offset((page - 1) * limit);

  return {
    items,
    pagination: {
      page,
      limit,
      total,
      totalPages: Math.ceil(total / limit),
    },
  };
};

export const addProduct = async (input: CreateProductInput) => {
  const [created] = await db
    .insert(products)
    .values(input)
    .onConflictDoNothing({ target: products.slug })
    .returning();

  if (!created) {
    throw new HTTPException(409, { message: "Product slug already exists" });
  }

  return created;
};

export const addProducts = async (inputs: AddProductsInput) => {
  return db.transaction(async (tx) => {
    const created = await tx
      .insert(products)
      .values(inputs)
      .onConflictDoNothing({ target: products.slug })
      .returning();

    if (created.length !== inputs.length) {
      throw new HTTPException(409, {
        message: "One or more product slugs already exist",
      });
    }

    return created;
  });
};
