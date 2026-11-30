import { sign } from "hono/jwt";
import { env } from "../config/env";

export const signJwt = (id: number) => {
  const iat = Math.floor(Date.now() / 1000);

  return sign(
    {
      iat,
      exp: iat + 60 * 60 * 24,
      sub: String(id),
    },
    env.JWT_SECRET,
  );
};
