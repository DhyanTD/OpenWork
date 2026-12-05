import { expect, test } from "@playwright/test";
import { once } from "node:events";
import { mkdir } from "node:fs/promises";
import { createServer } from "node:net";
import { join } from "node:path";
import type { Action, Reply, Snapshot } from "../../src/contracts";

const taskId = "12345678901234567890";
const profile = { portal: "7", project: "9", session: "a".repeat(64) };
const date = "2025-04-18";

test("running OZT connects without setup and submits only explicitly reviewed time", async ({
  page,
}) => {
  test.skip(process.platform === "win32", "Local OZT uses Unix sockets");
  const runtime = process.env.OPEN_WORK_TEST_OZT_RUNTIME;
  if (!runtime) throw new Error("Missing private test runtime");
  const directory = join(runtime, "ozt-app");
  await mkdir(directory, { recursive: true, mode: 0o700 });
  const path = join(directory, "fixture.sock");
  let project = profile.project;
  let loseResult = false;
  const submitted: Record<string, string | number | boolean>[] = [];
  const server = createServer((socket) => {
    let line = "";
    socket.setEncoding("utf8");
    socket.on("data", (chunk: string) => {
      line += chunk;
      if (!line.includes("\n")) return;
      const request = JSON.parse(line) as {
        method: string;
        log?: (typeof submitted)[number];
      };
      function respond(payload: object) {
        socket.end(`${JSON.stringify({ version: 1, ...payload })}\n`);
      }
      if (request.method === "profile")
        respond({ profile: { ...profile, project } });
      else if (request.method === "tasks")
        respond({
          tasks: [
            {
              id: taskId,
              name: "Direct OZT ticket",
              key: "OP-T1",
              project: { id: project, name: "Service project" },
            },
          ],
        });
      else if (request.method === "submit" && request.log) {
        submitted.push(request.log);
        if (loseResult) socket.destroy();
        else respond({ zoho_id: "12345678909876543210" });
      } else respond({ error: "invalid" });
    });
  });
  server.listen(path);
  await once(server, "listening");

  async function snapshot(): Promise<Snapshot> {
    const response = await page.request.post("/__openwork", {
      data: { kind: "snapshot", date },
    });
    const reply = (await response.json()) as Reply;
    if (!reply.snapshot) throw new Error(reply.error?.message ?? "No snapshot");
    return reply.snapshot;
  }
  async function execute(action: Action) {
    const state = await snapshot();
    const response = await page.request.post("/__openwork", {
      data: {
        kind: "execute",
        expected: state.state.meta.version,
        operation: crypto.randomUUID(),
        action,
      },
    });
    const reply = (await response.json()) as Reply;
    expect(reply.error).toBeNull();
  }
  try {
    await page.goto("/");
    const onboarding = page.getByRole("button", {
      name: "Save working hours",
      exact: true,
    });
    await expect(
      onboarding
        .or(page.getByRole("button", { name: "New task", exact: true }))
        .first(),
    ).toBeVisible();
    if (await onboarding.isVisible()) {
      await onboarding.click();
      await expect(onboarding).toBeHidden();
    }
    const demo = page.getByRole("button", { name: "Explore an example day" });
    if (await demo.isVisible()) {
      await demo.click();
      await expect(demo).toBeHidden();
    }
    await page
      .getByRole("button", { name: "Integrations", exact: true })
      .click();
    await page.getByRole("button", { name: "Use running OZT" }).click();
    await expect(
      page.getByText("Existing OZT sign-in", { exact: true }),
    ).toBeVisible();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await page.getByRole("button", { name: "Use running OZT" }).click();
    await expect(
      page.getByText("Existing OZT sign-in", { exact: true }),
    ).toHaveCount(1);
    await expect(
      page.getByRole("button", { name: "Use running OZT" }),
    ).toBeEnabled();
    await page.keyboard.press("Control+n");
    const dialog = page.getByRole("dialog");
    await dialog.getByRole("button", { name: "From Zoho" }).click();
    await dialog
      .getByRole("button", { name: /Direct OZT ticket OP-T1/ })
      .click();
    await expect(dialog.getByText("Zoho OP-T1", { exact: true })).toBeVisible();
    await dialog.getByRole("button", { name: "Close dialog" }).click();
    const connection = (await snapshot()).state.connections.find(
      (entry) => entry.local_session === profile.session,
    );
    if (!connection) throw new Error("Missing local connection");
    for (const [hour, title] of [
      [10, "Reviewed service work"],
      [11, "Unconfirmed service work"],
    ] as const) {
      const start = Date.parse(`${date}T${hour}:00:00+05:30`);
      await execute({
        kind: "manual",
        activity: {
          title,
          category: "focus",
          task_id: null,
          project_id: null,
          notes: "",
        },
        start,
        end: start + 15 * 60_000,
        approximate: false,
        replace_overlaps: false,
        reason: "Private service test",
      });
      const segment = (await snapshot()).state.segments.find(
        (segment) => segment.activity.title === title,
      );
      if (!segment) throw new Error("Missing fixture segment");
      if (hour === 11) break;
      await execute({
        kind: "prepare_export",
        connection_id: connection.id,
        segment_ids: [segment.id],
        target: taskId,
        general: false,
        date,
        billing: "Non Billable",
        notes: "Reviewed notes",
      });
    }

    await page.reload();
    await page
      .getByRole("button", { name: "Integrations", exact: true })
      .click();
    const submit = page.getByRole("button", {
      name: "Submit reviewed allocations",
    });
    await expect(submit).toBeEnabled();
    page.on("dialog", (confirmation) => void confirmation.accept());
    project = "10";
    await submit.click();
    await expect(
      page.getByText(/OZT is using a different sign-in or project/),
    ).toBeVisible();
    expect(submitted).toHaveLength(0);
    project = profile.project;
    await submit.click();
    await expect(
      page.getByText("12345678909876543210", { exact: true }),
    ).toBeVisible();
    expect(submitted).toEqual([
      {
        target: taskId,
        general: false,
        date,
        billing: "Non Billable",
        minutes: 15,
        notes: expect.stringMatching(/^Reviewed notes \[WIT:[0-9a-f-]+:r1\]$/),
      },
    ]);
    const unconfirmed = (await snapshot()).state.segments.find(
      (segment) => segment.activity.title === "Unconfirmed service work",
    );
    if (!unconfirmed) throw new Error("Missing uncertainty fixture segment");
    await execute({
      kind: "prepare_export",
      connection_id: connection.id,
      segment_ids: [unconfirmed.id],
      target: taskId,
      general: false,
      date,
      billing: "Non Billable",
      notes: "",
    });
    loseResult = true;
    await page.reload();
    await page
      .getByRole("button", { name: "Integrations", exact: true })
      .click();
    await submit.click();
    await expect(page.getByText("uncertain", { exact: true })).toBeVisible();
    await expect(submit).toBeDisabled();
    expect(submitted).toHaveLength(2);
    await page.getByRole("button", { name: "Disconnect", exact: true }).click();
    await expect(
      page.getByText("Existing OZT sign-in", { exact: true }),
    ).toHaveCount(0);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});
