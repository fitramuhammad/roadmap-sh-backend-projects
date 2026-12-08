import { eq } from "drizzle-orm";
import { db } from "../db";
import { users } from "../db/schema";
import { HTTPException } from "hono/http-exception";
import { MiddlewareHandler } from "hono";
import { type JwtVariables } from "hono/jwt";

export const assertAdmin: MiddlewareHandler<{
  Variables: JwtVariables;
}> = async (c, next) => {
  const { sub } = c.get("jwtPayload");
  const [user] = await db
    .select({ role: users.role })
    .from(users)
    .where(eq(users.id, Number(sub)));

  if (!user) throw new HTTPException(401, { message: "Unauthorized" });
  if (user.role !== "admin")
    throw new HTTPException(403, { message: "Forbidden" });

  await next();
};
