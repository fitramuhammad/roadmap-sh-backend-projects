import * as z from "zod";
import type { $ZodError } from "zod/v4/core";
import type { ValidationTargets } from "hono";
import { zValidator as zv } from "@hono/zod-validator";

export const validationError = <T>(error: $ZodError<T>) => ({
  error: {
    code: "validation_error",
    message: "Invalid request",
    issues: error.issues.map((issue) => ({
      path: issue.path.map(String).join("."),
      message: issue.message,
    })),
  },
});

export const zValidator = <
  T extends z.ZodType,
  Target extends keyof ValidationTargets,
>(
  target: Target,
  schema: T,
) =>
  zv(target, schema, (result, c) => {
    if (!result.success) {
      return c.json(validationError(result.error), 400);
    }
  });
