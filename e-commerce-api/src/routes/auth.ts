import { Hono } from "hono";
import { zValidator } from "../lib/validator-wrapper";
import { login, loginSchema, signUp, signUpSchema } from "../lib/auth";

export const auth = new Hono();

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
