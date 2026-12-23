import { expect, test } from "bun:test";
import { createApp } from "../src/app";
import { connect, migrateDatabase } from "../src/db";
import { testDatabase } from "./postgres";

test("health and API documentation do not depend on a live database", async () => {
  const db = connect("postgres://127.0.0.1:1/unused");
  try {
    const app = createApp(db);
    const get = (path: string) =>
      app.handle(new Request("http://localhost" + path));
    expect(await (await get("/health")).json()).toEqual({ status: "ok" });
    expect((await get("/ready")).status).toBe(503);
    expect((await get("/openapi/json")).status).toBe(200);
  } finally {
    await db.$client.close();
  }
});

test.skipIf(!process.env.TEST_DATABASE_URL)(
  "migrations can be run twice and the API is ready",
  async () => {
    const db = await testDatabase();
    try {
      await migrateDatabase(db);
      const response = await createApp(db).handle(
        new Request("http://localhost/ready"),
      );
      expect(response.status).toBe(200);
    } finally {
      await db.$client.close();
    }
  },
);
