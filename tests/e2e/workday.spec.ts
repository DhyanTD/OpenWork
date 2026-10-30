import { expect, test } from "@playwright/test";
import { randomUUID } from "node:crypto";
import type { Reply, Request } from "../../src/contracts";
test("a workday keeps plans, interruptions, actual records and reports separate", async ({
  page,
}, testInfo) => {
  await page.goto("/");
  await page
    .getByRole("button", { name: "Save working hours", exact: true })
    .click();
  await page.getByRole("button", { name: "Explore an example day" }).click();
  await expect(
    page.getByRole("button", {
      name: "Start Build the authentication flow",
      exact: true,
    }),
  ).toBeVisible();
  await test.step("desktop panes, command search and presentation preferences", async () => {
    const inspector = page.getByRole("complementary", {
      name: "Task inspector",
      exact: true,
    });
    await page
      .getByRole("complementary", { name: "Workspace navigation" })
      .getByRole("button", { name: "Review the API contracts", exact: true })
      .click();
    await expect(
      inspector.getByRole("heading", {
        name: "Review the API contracts",
        exact: true,
      }),
    ).toBeVisible();
    await expect(
      inspector.getByText("Original due", { exact: true }),
    ).toBeVisible();
    await expect(
      inspector.getByText("Agreed due", { exact: true }),
    ).toBeVisible();
    await page.keyboard.press("Control+k");
    const command = page.getByRole("combobox", {
      name: "Find a command or task",
    });
    await expect(command).toBeFocused();
    await command.fill("authentication");
    await command.press("Enter");
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(
      inspector.getByRole("heading", {
        name: "Build the authentication flow",
        exact: true,
      }),
    ).toBeVisible();
    await page.keyboard.press("Control+b");
    await expect(
      page.getByRole("complementary", { name: "Workspace navigation" }),
    ).toHaveCount(0);
    await page.keyboard.press("Control+b");
    await expect(
      page.getByRole("complementary", { name: "Workspace navigation" }),
    ).toBeVisible();
    await page.keyboard.press("Control+Shift+b");
    await expect(inspector).toHaveCount(0);
    await page.keyboard.press("Control+Shift+b");
    await expect(inspector).toBeVisible();
    const separator = page.getByRole("separator", {
      name: "Resize sidebar",
      exact: true,
    });
    const initial = Number(await separator.getAttribute("aria-valuenow"));
    await separator.focus();
    await separator.press("ArrowRight");
    await expect(separator).toHaveAttribute(
      "aria-valuenow",
      String(initial + 8),
    );
    await page.reload();
    await expect(separator).toHaveAttribute(
      "aria-valuenow",
      String(initial + 8),
    );
    await expect(
      page.getByRole("button", { name: "Minimize window", exact: true }),
    ).toHaveCount(0);
    const timerBefore = await page
      .getByRole("region", { name: "Activity timer" })
      .boundingBox();
    await page.locator(".time-axis > span").last().scrollIntoViewIfNeeded();
    const timerAfter = await page
      .getByRole("region", { name: "Activity timer" })
      .boundingBox();
    expect(timerAfter?.y).toBe(timerBefore?.y);
    expect(
      await page.evaluate(
        () => document.documentElement.scrollHeight <= window.innerHeight,
      ),
    ).toBe(true);
    await page.locator(".time-axis > span").first().scrollIntoViewIfNeeded();
    await page.keyboard.press("Control+Shift+i");
    await expect(page.getByRole("dialog")).toContainText("interruption");
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog")).toHaveCount(0);
  });
  await test.step("capture and resume an interruption through the real Rust store", async () => {
    await page
      .getByRole("button", {
        name: "Start Build the authentication flow",
        exact: true,
      })
      .click();
    await expect(page.locator(".active-bar")).toContainText(
      "Build the authentication flow",
    );
    const inspector = page.getByRole("complementary", {
      name: "Task inspector",
      exact: true,
    });
    const sidebar = page.getByRole("complementary", {
      name: "Workspace navigation",
    });
    await expect(
      inspector.getByRole("button", { name: "Stop task", exact: true }),
    ).toBeVisible();
    await expect(
      sidebar.getByRole("button", {
        name: "Stop Build the authentication flow",
        exact: true,
      }),
    ).toBeVisible();
    await expect(inspector.getByText("Running", { exact: true })).toBeVisible();
    await page
      .getByRole("button", { name: /^Tasks(?: \d+)?$/, exact: true })
      .click();
    const tasks = page.getByRole("region", { name: "Task list" });
    await expect(tasks.getByText("Running", { exact: true })).toBeVisible();
    await tasks
      .getByRole("button", {
        name: "Stop Build the authentication flow in task list",
        exact: true,
      })
      .click();
    await expect(page.locator(".active-bar")).toHaveCount(0);
    await expect(
      inspector.getByText("Not running", { exact: true }),
    ).toBeVisible();
    await expect(
      sidebar.getByRole("button", {
        name: "Start Build the authentication flow",
        exact: true,
      }),
    ).toBeVisible();
    await tasks
      .getByRole("button", {
        name: "Start Build the authentication flow in task list",
        exact: true,
      })
      .click();
    await page.reload();
    await expect(
      sidebar.getByRole("button", {
        name: "Stop Build the authentication flow",
        exact: true,
      }),
    ).toBeVisible();
    await page
      .getByRole("button", { name: /^Tasks(?: \d+)?$/, exact: true })
      .click();
    await expect(
      tasks.getByRole("button", {
        name: "Stop Build the authentication flow in task list",
        exact: true,
      }),
    ).toBeVisible();
    // Switching tasks updates every surface, not just the persistent timer.
    await sidebar
      .getByRole("button", {
        name: "Start Review the API contracts",
        exact: true,
      })
      .click();
    await expect(
      tasks.getByRole("button", {
        name: "Start Build the authentication flow in task list",
        exact: true,
      }),
    ).toBeVisible();
    await expect(
      tasks.getByRole("button", {
        name: "Stop Review the API contracts in task list",
        exact: true,
      }),
    ).toBeVisible();
    await inspector
      .getByRole("button", { name: "Start task", exact: true })
      .click();
    await expect(
      inspector.getByRole("button", { name: "Stop task", exact: true }),
    ).toBeVisible();
    await page.getByRole("button", { name: "Day plan", exact: true }).click();
    await page.getByRole("button", { name: "Interrupt", exact: true }).click();
    await page
      .getByLabel("What needs your attention?")
      .fill("Investigate a client incident");
    await page.getByRole("button", { name: "Start interruption" }).click();
    await expect(page.locator(".active-bar")).toContainText(
      "Investigate a client incident",
    );
    await page.getByRole("button", { name: "Resume previous" }).click();
    await expect(page.locator(".active-bar")).toContainText(
      "Build the authentication flow",
    );
    await page.getByRole("button", { name: "Stop current activity" }).click();
    await expect(page.locator(".active-bar")).toHaveCount(0);
    await page.reload();
    await expect(
      page.getByRole("button", {
        name: "Start Build the authentication flow",
        exact: true,
      }),
    ).toBeVisible();
  });
  await test.step("preview, apply and cancel timeline changes", async () => {
    await page
      .getByRole("button", { name: "Review schedule", exact: true })
      .click();
    await expect(page.getByRole("dialog")).toContainText(
      "Your original commitments stay visible",
    );
    await page
      .getByRole("button", { name: "Apply schedule", exact: true })
      .click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    // A later queued task stays in the future regardless of the time of day.
    const block = page
      .getByRole("button", {
        name: /Prepare deployment notes, planned/,
      })
      .last();
    await block.focus();
    await block.press("ArrowDown");
    await expect(page.getByRole("dialog")).toContainText(
      "Review your revised plan",
    );
    await page.getByRole("button", { name: "Close dialog" }).click();
    const handle = page
      .getByRole("button", {
        name: "Resize Prepare deployment notes",
        exact: true,
      })
      .last();
    await handle.scrollIntoViewIfNeeded();
    const rect = await handle.boundingBox();
    if (!rect) throw new Error("Resize handle missing");
    await page.mouse.move(rect.x + rect.width / 2, rect.y + rect.height / 2);
    await page.mouse.down();
    await page.mouse.move(
      rect.x + rect.width / 2,
      rect.y + rect.height / 2 + 140,
      { steps: 5 },
    );
    await page.mouse.up();
    await expect(page.getByRole("dialog")).toContainText(
      "Extra reservation is a buffer",
    );
    await page.getByRole("button", { name: "Close dialog" }).click();
  });
  await test.step("create a report and preserve its exact text", async () => {
    await page.getByRole("button", { name: "Reports", exact: true }).click();
    const report = page.getByRole("textbox", { name: "Manager report" });
    await expect(report).toHaveValue(/Investigate a client incident/);
    await report.fill(
      (await report.inputValue()) + "\nManager note: priorities reviewed.",
    );
    await page
      .getByRole("button", { name: "Save snapshot", exact: true })
      .click();
    await expect(page.getByRole("status")).toContainText(
      "Report snapshot saved",
    );
    await page.getByRole("button", { name: /Workspace revision/ }).click();
    await expect(report).toHaveValue(/Manager note: priorities reviewed/);
  });
  await test.step("review history, keep integration optional, and back up locally", async () => {
    await page.getByRole("button", { name: "Activity", exact: true }).click();
    await expect(
      page.getByRole("heading", { name: "Change history" }),
    ).toBeVisible();
    await expect(
      page
        .locator(".activity-row")
        .filter({ hasText: "Investigate a client incident" }),
    ).toBeVisible();
    await page
      .getByRole("button", { name: /Investigate a client incident.*estimate/ })
      .click();
    await page
      .getByLabel("Reason", { exact: true })
      .fill("Urgent client support, confirmed afterwards");
    await page.getByLabel("Private requester").fill("Private colleague");
    await page.getByRole("button", { name: "Save", exact: true }).click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await page.getByRole("button", { name: "Reports", exact: true }).click();
    await expect(
      page.getByRole("textbox", { name: "Manager report" }),
    ).toHaveValue(/Investigate a client incident/);
    await expect(
      page.getByRole("textbox", { name: "Manager report" }),
    ).not.toHaveValue(/Private colleague/);
    await page
      .getByRole("button", { name: "Integrations", exact: true })
      .click();
    await expect(
      page.getByRole("heading", { name: "Bring your time to Zoho" }),
    ).toBeVisible();
    await page.getByRole("button", { name: "Export CSV", exact: true }).click();
    await expect(page.getByRole("status")).toContainText("Export saved:");
    await page.getByRole("button", { name: "Settings", exact: true }).click();
    await page
      .getByRole("combobox", { name: "Theme", exact: true })
      .selectOption("light");
    await expect(page.locator("html")).toHaveAttribute(
      "data-appearance",
      "light",
    );
    await page
      .getByRole("combobox", { name: "Theme", exact: true })
      .selectOption("dark");
    await expect(page.locator("html")).toHaveAttribute(
      "data-appearance",
      "dark",
    );
    await page
      .getByRole("button", { name: "Create a consistent backup" })
      .click();
    await expect(page.getByRole("status")).toContainText("Backup saved:");
  });
  await page
    .getByRole("button", { name: "Client services 0", exact: true })
    .click();
  await expect(
    page.getByRole("button", {
      name: "Start Build the authentication flow",
      exact: true,
    }),
  ).toHaveCount(0);
  await page.getByRole("button", { name: "Day plan", exact: true }).click();
  await expect(
    page.getByRole("button", {
      name: "Start Build the authentication flow",
      exact: true,
    }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Dismiss notification" }).click();
  await page.setViewportSize({ width: 1000, height: 700 });
  const inspectorBox = await page
    .getByRole("complementary", { name: "Task inspector", exact: true })
    .boundingBox();
  expect(inspectorBox).not.toBeNull();
  expect(inspectorBox!.x + inspectorBox!.width).toBeLessThanOrEqual(1000);
  await expect(
    page.getByRole("region", { name: "Activity timer" }),
  ).toBeInViewport();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  ).toBe(true);
  const toolbar = await page.locator(".workspace-toolbar").boundingBox();
  expect(toolbar!.height).toBeLessThan(60);
  await page.getByLabel("More actions", { exact: true }).click();
  await page
    .getByRole("button", { name: "Log past work", exact: true })
    .click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.keyboard.press("Escape");
  await page.screenshot({ path: testInfo.outputPath("open-work-compact.png") });
  await page.setViewportSize({ width: 1440, height: 960 });
  await page.screenshot({
    path: testInfo.outputPath("open-work-day.png"),
    fullPage: true,
  });
  await test.step("split reservations remain parts of one task and actual sessions stay distinct", async () => {
    const request = async (body: Request): Promise<Reply> => {
      const response = await page.request.post("/__openwork", { data: body });
      const reply: Reply = await response.json();
      expect(reply.error).toBeNull();
      return reply;
    };
    // Use the next weekday so this case is independent of the current clock.
    const next = new Date();
    do next.setUTCDate(next.getUTCDate() + 1);
    while ([0, 6].includes(next.getUTCDay()));
    const date = next.toISOString().slice(0, 10);
    const state = (await request({ kind: "snapshot", date })).snapshot!;
    const anchor = Number(
      (await request({ kind: "local_instant", value: `${date}T12:30` })).output,
    );
    const preview = (
      await request({
        kind: "preview",
        anchor,
        blocks: [],
        reason: "Lunch split regression",
      })
    ).preview!;
    expect(preview.conflicts).toHaveLength(0);
    const auth = state.state.tasks.find(
      (t) => t.title === "Build the authentication flow",
    )!;
    expect(preview.blocks.filter((b) => b.task_id === auth.id)).toHaveLength(2);
    await request({
      kind: "execute",
      operation: randomUUID(),
      expected: state.state.meta.version,
      action: {
        kind: "apply_plan",
        anchor,
        blocks: preview.blocks,
        reason: "Lunch split regression",
      },
    });
    await page.getByLabel("Timeline date", { exact: true }).fill(date);
    const planned = page.locator(".time-lane.planned");
    const pieces = planned.getByRole("button", {
      name: /Build the authentication flow, planned/,
    });
    await expect(pieces).toHaveCount(2);
    await expect(pieces.nth(0)).toContainText("Part 1 of 2");
    await expect(pieces.nth(1)).toContainText("Part 2 of 2");
    await expect(page.locator(".planned-heading")).toContainText(
      "3 tasks · 4 blocks",
    );
    await expect(page.locator(".actual-heading")).toContainText(
      "0 recorded sessions",
    );
    await expect(page.locator(".timeline-legend")).toContainText(
      "Parts belong to the same task",
    );
    await page.screenshot({
      path: testInfo.outputPath("open-work-split-plan.png"),
    });
    await page.getByRole("button", { name: "Today", exact: true }).click();
    await expect(page.locator(".actual-heading")).not.toContainText(
      "0 recorded sessions",
    );
    await expect(page.locator(".actual-block.focus").first()).toHaveAttribute(
      "aria-label",
      /actual focus/,
    );
    await page
      .getByRole("button", { name: /^Tasks(?: \d+)?$/, exact: true })
      .click();
    await expect(page.locator(".task-table tbody tr")).toHaveCount(3);
  });
  await test.step("an explicit future start appears on that day and stale previews cannot apply", async () => {
    const request = async (body: Request): Promise<Reply> => {
      const response = await page.request.post("/__openwork", { data: body });
      const reply: Reply = await response.json();
      expect(reply.error).toBeNull();
      return reply;
    };
    const next = new Date();
    do next.setUTCDate(next.getUTCDate() + 1);
    while ([0, 6].includes(next.getUTCDay()));
    const date = next.toISOString().slice(0, 10);
    const blank = new Date(`${date}T12:00Z`);
    blank.setUTCDate(blank.getUTCDate() + 1);
    const inspector = page.getByRole("complementary", {
      name: "Task inspector",
      exact: true,
    });
    await page
      .getByRole("complementary", { name: "Workspace navigation" })
      .getByRole("button", { name: "Review the API contracts", exact: true })
      .click();
    await inspector
      .getByRole("button", { name: "Edit task", exact: true })
      .click();
    await page
      .getByLabel("Remaining effort · minutes", { exact: true })
      .fill("30");
    await page.getByLabel(/Due by \(optional\)/).fill(`${date}T11:00`);
    await page
      .getByLabel("Reason for this change", { exact: true })
      .fill("Test a 30-minute reservation separately from its due date");
    await page
      .getByRole("button", { name: "Save revision", exact: true })
      .click();
    await page.getByRole("button", { name: "Day plan", exact: true }).click();
    await page
      .getByLabel("Timeline date", { exact: true })
      .fill(blank.toISOString().slice(0, 10));
    await expect(
      page.getByText("A due date does not reserve a work slot.", {
        exact: true,
      }),
    ).toBeVisible();
    const before = (await request({ kind: "snapshot", date })).snapshot!;
    const openPreview = async () => {
      await inspector
        .getByRole("button", { name: "Schedule task", exact: true })
        .click();
      await page.getByLabel(/Scheduled start ·/).fill(`${date}T11:00`);
      await page
        .getByRole("button", { name: "Preview schedule", exact: true })
        .click();
      await expect(
        page.getByRole("heading", {
          name: "Review your revised plan",
          exact: true,
        }),
      ).toBeVisible();
    };
    await page
      .getByRole("button", { name: "Schedule selected task", exact: true })
      .click();
    await page.getByLabel(/Scheduled start ·/).fill(`${date}T11:00`);
    await page
      .getByRole("button", { name: "Preview schedule", exact: true })
      .click();
    await expect(
      page.getByRole("heading", {
        name: "Review your revised plan",
        exact: true,
      }),
    ).toBeVisible();
    await page
      .getByRole("button", { name: "Close dialog", exact: true })
      .click();
    expect(
      (await request({ kind: "snapshot", date })).snapshot!.state.meta.plan,
    ).toEqual(before.state.meta.plan);
    await openPreview();
    await request({
      kind: "execute",
      operation: randomUUID(),
      expected: before.state.meta.version,
      action: {
        kind: "create_project",
        name: "Concurrent change",
        color: "#648ed6",
      },
    });
    await page
      .getByRole("button", { name: "Apply schedule", exact: true })
      .click();
    await expect(page.getByRole("alert")).toContainText("workspace changed");
    expect(
      (await request({ kind: "snapshot", date })).snapshot!.state.meta.plan,
    ).toEqual(before.state.meta.plan);
    await page
      .getByRole("button", { name: "Close dialog", exact: true })
      .click();
    await openPreview();
    await page
      .getByRole("button", { name: "Apply schedule", exact: true })
      .click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(page.getByLabel("Timeline date", { exact: true })).toHaveValue(
      date,
    );
    const block = page
      .locator(".time-lane.planned")
      .getByRole("button", { name: /Review the API contracts, planned 11:00/ });
    await expect(block).toContainText("11:00–11:30");
    await expect(page.locator(".planned-heading")).toContainText(
      "1 task · 1 block",
    );
    const final = (await request({ kind: "snapshot", date })).snapshot!;
    const task = final.state.tasks.find(
      (t) => t.title === "Review the API contracts",
    )!;
    const start = Number(
      (await request({ kind: "local_instant", value: `${date}T11:00` })).output,
    );
    expect(
      final.forecast.forecasts.find((f) => f.task_id === task.id)?.finish,
    ).toBe(start + 1_800_000);
    expect(task.deadline).toBe(start);
    expect(final.state.segments).toHaveLength(0);
    await page.reload();
    await page.getByLabel("Timeline date", { exact: true }).fill(date);
    await expect(block).toBeVisible();
    await page.screenshot({
      path: testInfo.outputPath("open-work-future-schedule.png"),
    });
  });
});
