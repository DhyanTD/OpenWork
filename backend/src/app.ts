import { Elysia } from "elysia";
import { openapi } from "@elysia/openapi";
import type { Database } from "./db";
import { users } from "./schema";

export function createApp(db: Database) {
  return new Elysia()
    .use(
      openapi({
        documentation: { info: { title: "Open Work API", version: "1.0.0" } },
      }),
    )
    .onError(({ code, status }) => {
      // Framework validation errors can include the actual login request body.
      if (code === "VALIDATION" || code === "PARSE")
        return status(400, { error: "invalid_request" });
      if (code === "NOT_FOUND") return status(404, { error: "not_found" });
      console.error("Open Work request failed", code);
      return status(500, { error: "internal_error" });
    })
    .get("/health", () => ({ status: "ok" }))
    .get("/ready", async ({ status }) => {
      try {
        await db.select({ id: users.id }).from(users).limit(1);
        return { status: "ready" };
      } catch {
        return status(503, { error: "database_unavailable" });
      }
    });
}
