import { z } from "zod";

const envSchema = z.object({
  DATABASE_URL: z.url({ protocol: /^postgres(ql)?$/ }),
  JWT_SECRET: z.string().min(32),
  XENDIT_SECRET_KEY: z.string().min(1).optional(),
  XENDIT_CALLBACK_TOKEN: z.string().min(1).optional(),
  XENDIT_API_URL: z.url().default("https://api.xendit.co"),
  XENDIT_SUCCESS_REDIRECT_URL: z.url().optional(),
  XENDIT_FAILURE_REDIRECT_URL: z.url().optional(),
  ORDER_PENDING_TTL_MINUTES: z.coerce.number().int().min(1).default(1440),
});

const parsed = envSchema.safeParse(process.env);

if (!parsed.success) {
  console.error(z.prettifyError(parsed.error));
  process.exit(1);
}

export const env = parsed.data;
