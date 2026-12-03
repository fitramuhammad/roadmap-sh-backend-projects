import { Hono } from "hono";
import { zValidator } from "../lib/validator-wrapper";
import { login, loginSchema, signUp, signUpSchema, me } from "../lib/auth";
import { jwt, type JwtVariables } from "hono/jwt";
import { env } from "../config/env";

export const auth = new Hono<{ Variables: JwtVariables }>();

auth.post("/login", zValidator("json", loginSchema), async (c) => {
  const { email, password } = c.req.valid("json");
  const token = await login({ email, password });
  return c.json({ token });
});

auth.post("/signup", zValidator("json", signUpSchema), async (c) => {
  const { email, password, name } = c.req.valid("json");
  const token = await signUp({ email, password, name });
  return c.json({ token }, 201);
});

auth.get("/me", jwt({ secret: env.JWT_SECRET, alg: "HS256" }), async (c) => {
  const payload = c.get("jwtPayload");
  const user = await me(payload.sub);
  return c.json(user);
});
