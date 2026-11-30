import { Hono } from "hono";
import { auth } from "./routes/auth";
import { HTTPException } from "hono/http-exception";
import { prettyJSON } from "hono/pretty-json";

const app = new Hono();

app.use(prettyJSON());
app.route("/auth", auth);

app.onError((err, c) => {
  if (err instanceof HTTPException) {
    return c.json(
      {
        error: {
          code: "http_error",
          message: err.message,
        },
      },
      err.status,
    );
  }

  console.error(err);

  return c.json(
    {
      error: {
        code: "internal_error",
        message: "Internal server error",
      },
    },
    500,
  );
});

export default app;
