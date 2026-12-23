import { createApp } from "./app";
import { connect } from "./db";

const port = Number(process.env.PORT ?? 3045);
if (!Number.isInteger(port) || port < 1 || port > 65535)
  throw new Error("Invalid PORT");
const db = connect();
const app = createApp(db).listen({
  hostname: process.env.HOST ?? "127.0.0.1",
  port,
  maxRequestBodySize: 32 * 1024,
});
console.log("Open Work API listening on port", app.server?.port);

async function stop() {
  await app.stop();
  await db.$client.close();
}
process.once("SIGTERM", stop);
process.once("SIGINT", stop);
