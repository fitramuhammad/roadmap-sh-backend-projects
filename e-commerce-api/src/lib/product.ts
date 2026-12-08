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
  type SQL,
} from "drizzle-orm";
import { HTTPException } from "hono/http-exception";
import { z } from "zod";
import { db } from "../db/index";
import { products } from "../db/schema";

const sortEnum = z.enum(["newest", "price_asc", "price_desc", "name_asc"]);
const inStockEnum = z.enum(["true", "false"]);

const queryFields = {
  q: z.string().trim().max(100).optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  sort: sortEnum.default("newest"),
  minPrice: z.coerce.number().int().min(0).optional(),
  maxPrice: z.coerce.number().int().min(0).optional(),
  inStock: inStockEnum.optional(),
};

const checkPriceRange = (value: {
  minPrice?: number;
  maxPrice?: number;
}) =>
  value.minPrice === undefined ||
  value.maxPrice === undefined ||
  value.minPrice <= value.maxPrice;

const priceRangeIssue = {
  message: "minPrice must be less than or equal to maxPrice",
  path: ["minPrice"],
};

export const queryParamsSchema = z
  .object(queryFields)
  .refine(checkPriceRange, priceRangeIssue);

export const adminQueryParamsSchema = z
  .object({
    ...queryFields,
    isActive: z.enum(["true", "false"]).optional(),
  })
  .refine(checkPriceRange, priceRangeIssue);

export type QueryParams = z.infer<typeof queryParamsSchema>;
export type AdminQueryParams = z.infer<typeof adminQueryParamsSchema>;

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

export const updateProductSchema = z
  .object({
    name: z.string().trim().min(1).max(200).optional(),
    description: z.string().trim().max(2000).nullable().optional(),
    imageUrl: z.url().max(2048).nullable().optional(),
    price: z.int().positive().max(2_147_483_647).optional(),
    currency: z.enum(["idr"]).optional(),
    stock: z.int().nonnegative().optional(),
    isActive: z.boolean().optional(),
  })
  .refine((value) => Object.keys(value).length > 0, {
    message: "At least one field must be provided",
  });

export const productIdParamSchema = z.object({
  productId: z.coerce.number().int().positive(),
});

export const productSlugParamSchema = z.object({
  slug: z.string().trim().min(1).max(120),
});

export type CreateProductInput = z.infer<typeof createProductSchema>;
export type AddProductsInput = z.infer<typeof addProductsSchema>;
export type UpdateProductInput = z.infer<typeof updateProductSchema>;
export type ProductIdParam = z.infer<typeof productIdParamSchema>;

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

type ProductListParams = QueryParams & { isActive?: "true" | "false" };

export const getProducts = async (
  params: ProductListParams,
  options: { activeOnly?: boolean } = {},
) => {
  const { q, page, limit, sort, minPrice, maxPrice, inStock, isActive } = params;
  const { activeOnly = true } = options;

  const filters: SQL[] = [];

  if (activeOnly) {
    filters.push(eq(products.isActive, true));
  } else if (isActive !== undefined) {
    filters.push(eq(products.isActive, isActive === "true"));
  }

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
      isActive: products.isActive,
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

export const getProductBySlug = async (slug: string) => {
  const [product] = await db
    .select({
      id: products.id,
      slug: products.slug,
      name: products.name,
      description: products.description,
      imageUrl: products.imageUrl,
      price: products.price,
      currency: products.currency,
      stock: products.stock,
      isActive: products.isActive,
    })
    .from(products)
    .where(and(eq(products.slug, slug), eq(products.isActive, true)));

  if (!product) {
    throw new HTTPException(404, { message: "Product not found" });
  }

  return product;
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

export const getAdminProducts = async (params: AdminQueryParams) => {
  return getProducts(params, { activeOnly: false });
};

export const updateProduct = async (
  productId: number,
  input: UpdateProductInput,
) => {
  const [updated] = await db
    .update(products)
    .set({ ...input, updatedAt: new Date() })
    .where(eq(products.id, productId))
    .returning();

  if (!updated) {
    throw new HTTPException(404, { message: "Product not found" });
  }

  return updated;
};

export const deactivateProduct = async (productId: number) => {
  const [updated] = await db
    .update(products)
    .set({ isActive: false, updatedAt: new Date() })
    .where(eq(products.id, productId))
    .returning({ id: products.id });

  if (!updated) {
    throw new HTTPException(404, { message: "Product not found" });
  }
};
