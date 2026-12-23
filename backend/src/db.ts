import { SQL } from "bun";
import { drizzle } from "drizzle-orm/bun-sql";
import { migrate } from "drizzle-orm/bun-sql/migrator";
import { join } from "node:path";

export function connect(url = process.env.DATABASE_URL) {
  if (!url || !/^postgres(ql)?:\/\//.test(url)) {
    throw new Error("Configure a PostgreSQL DATABASE_URL");
  }
  const client = new SQL(url, {
    max: 10,
    connectionTimeout: 5,
    idleTimeout: 30,
  });
  return drizzle({ client });
}

export type Database = ReturnType<typeof connect>;

export function migrateDatabase(db: Database) {
  return migrate(db, { migrationsFolder: join(import.meta.dir, "../drizzle") });
}
