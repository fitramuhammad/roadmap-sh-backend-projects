import { db } from "../db/index";
import { users } from "../db/schema";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { signJwt } from "./jwt";
import { HTTPException } from "hono/http-exception";

const emailSchema = z.string().trim().toLowerCase().max(254).pipe(z.email());

export const loginSchema = z.object({
  email: emailSchema,
  password: z.string().min(1).max(128),
});

export const signUpSchema = z.object({
  email: emailSchema,
  password: z.string().min(8).max(128),
  name: z.string().min(3).max(30),
});

const meSchema = z.object({
  id: z.number(),
  email: z.email(),
  role: z.string(),
  createdAt: z.date().transform((sec) => new Date(sec).toLocaleDateString()),
});

export const login = async ({ email, password }: LoginInput) => {
  const [user] = await db
    .select({ id: users.id, password_hash: users.passwordHash })
    .from(users)
    .where(eq(users.email, email));

  if (!user) {
    throw new HTTPException(401, { message: "Invalid credentials" });
  }

  const exist = await Bun.password.verify(password, user.password_hash);
  if (!exist) {
    throw new HTTPException(401, { message: "Invalid credentials" });
  }

  return signJwt(user.id);
};

export const signUp = async ({ email, password, name }: SignUpInput) => {
  const passwordHash = await Bun.password.hash(password);
  const [created] = await db
    .insert(users)
    .values({ email, passwordHash, name })
    .onConflictDoNothing({ target: users.email })
    .returning({ id: users.id });

  if (!created) {
    throw new HTTPException(400, { message: "Email already exist." });
  }

  return signJwt(created.id);
};

export const assertAdmin = async (id: string) => {
  const [user] = await db
    .select({ role: users.role })
    .from(users)
    .where(eq(users.id, Number(id)));

  if (!user) {
    throw new HTTPException(401, { message: "Unauthorized" });
  }

  if (user.role !== "admin") {
    throw new HTTPException(403, { message: "Forbidden" });
  }
};

export const me = async (id: string) => {
  const [user] = await db
    .select({
      id: users.id,
      email: users.email,
      role: users.role,
      createdAt: users.createdAt,
    })
    .from(users)
    .where(eq(users.id, Number(id)));

  if (!user) {
    throw new HTTPException(401);
  }

  return meSchema.safeParse(user).data;
};

export type LoginInput = z.infer<typeof loginSchema>;
export type SignUpInput = z.infer<typeof signUpSchema>;
