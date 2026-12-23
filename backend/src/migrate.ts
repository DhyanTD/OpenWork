import { connect, migrateDatabase } from "./db";

const db = connect();
try {
  await migrateDatabase(db);
  console.log("Open Work migrations applied");
} finally {
  await db.$client.close();
}
