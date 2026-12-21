import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import { spawn } from "node:child_process";
import { createInterface } from "node:readline";
import { resolve } from "node:path";
import type { Reply } from "./src/contracts";

function localDevelopmentBridge(): Plugin {
  return {
    name: "open-work-local-development-only",
    apply: "serve",
    configureServer(server) {
      if (process.env.OPEN_WORK_BROWSER_DEV !== "1") return;
      const root = import.meta.dirname;
      const child = spawn(
        resolve(root, "src-tauri/target/debug/open-work-core"),
        [resolve(root, process.env.OPEN_WORK_DEV_DATA ?? ".dev-data")],
        { stdio: ["pipe", "pipe", "inherit"] },
      );
      const pending: Array<(reply: string) => void> = [];
      createInterface({ input: child.stdout }).on("line", (line) =>
        pending.shift()?.(line),
      );
      child.on("exit", () => {
        for (const done of pending.splice(0))
          done(
            JSON.stringify({
              error: {
                code: "worker_stopped",
                message: "The local development worker stopped",
              },
            } satisfies Partial<Reply>),
          );
      });
      server.httpServer?.once("close", () => child.kill());
      server.middlewares.use("/__openwork", async (request, response) => {
        const origin = request.headers.origin;
        if (
          request.method !== "POST" ||
          (origin &&
            ![
              `http://127.0.0.1:${server.config.server.port}`,
              `http://localhost:${server.config.server.port}`,
            ].includes(origin)) ||
          request.headers["content-type"] !== "application/json"
        ) {
          response.writeHead(403).end();
          return;
        }
        let body = "";
        for await (const chunk of request) {
          body += String(chunk);
          // Four 5 MiB images can occupy nearly 28 MB after base64 encoding.
          if (body.length > 29_000_000) {
            response.writeHead(413).end();
            return;
          }
        }
        const result = await new Promise<string>((done) => {
          pending.push(done);
          child.stdin.write(`${body}\n`);
        });
        response.setHeader("Content-Type", "application/json");
        response.end(result);
      });
    },
  };
}
export default defineConfig({
  plugins: [react(), localDevelopmentBridge()],
  clearScreen: false,
  server: { host: "127.0.0.1", port: 1420, strictPort: true },
});
