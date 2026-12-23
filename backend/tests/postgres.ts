import { connect, migrateDatabase } from "../src/db";

// Only run against the temporary database explicitly selected by the test runner.
export async function testDatabase() {
  const url = new URL(process.env.TEST_DATABASE_URL ?? "about:blank");
  if (url.hostname !== "127.0.0.1" || url.pathname !== "/openwork_test") {
    throw new Error(
      "Run bun run test:postgres to start an isolated test database",
    );
  }
  const db = connect(url.href);
  await migrateDatabase(db);
  return db;
}
