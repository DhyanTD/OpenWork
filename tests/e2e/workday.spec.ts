import { expect, test, type Locator, type Page } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import type { Reply, Request, Preview, Task } from "../../src/contracts";
import { clock, localDate, localInput } from "../../src/api";

async function chooseTime(scope: Page | Locator, label: string, value: string) {
  const [hour, minute] = value.split(":");
  await scope.getByRole("button", { name: label, exact: true }).click();
  const picker = scope.getByRole("group", {
    name: `Choose ${label}`,
    exact: true,
  });
  await picker
    .getByRole("listbox", { name: "Hour", exact: true })
    .selectOption(hour);
  if (hour !== "24")
    await picker
      .getByRole("listbox", { name: "Minute", exact: true })
      .selectOption(minute);
  await picker.getByRole("button", { name: "Set time", exact: true }).click();
}

function taskDateTime(scope: Page | Locator, field: "Start" | "End" | "Due") {
  const date = scope.getByLabel(`${field} date`, { exact: true });
  const time = scope.getByLabel(`${field} time`, { exact: true });
  return {
    date,
    time,
    async fill(value: string) {
      const [day, clock] = value.split("T");
      await date.fill(day);
      await chooseTime(scope, `${field} time`, clock);
    },
    async expectValue(value: string) {
      const [day, clock] = value.split("T");
      await expect(date).toHaveValue(day);
      await expect(time).toHaveText(clock);
    },
  };
}

async function applyReviewedSchedule(page: Page) {
  const keep = page.getByRole("checkbox", {
    name: "Keep current deadlines; skip these auto-starts",
    exact: true,
  });
  if (await keep.isVisible()) await keep.check();
  await page.getByRole("button", { name: "Apply", exact: true }).click();
}
async function selectBreakPreset(page: Page, name: string) {
  await page.getByLabel("Break", { exact: true }).click();
  await page.getByRole("button", { name, exact: true }).click();
}
async function expectLatestRecordedSession(page: Page, title: string) {
  const actual = page.locator(".time-lane.actual");
  const card = actual.locator(".editable-record").filter({ hasText: title });
  const group = actual.getByRole("button", { name: /^\d+ sessions/ }).last();
  await expect(card.or(group).last()).toBeVisible();
  if (await card.isVisible()) return;
  await group.click();
  await expect(
    page
      .getByRole("group", { name: /^Recorded sessions at/ })
      .getByText(title, { exact: true }),
  ).toBeVisible();
  await page.keyboard.press("Escape");
}
async function searchSidebar(page: Page, query: string) {
  await page.getByLabel("Find a task", { exact: true }).fill(query);
}

async function openHistoryProject(
  page: Page,
  name: string,
  scope: "settled" | "unsettled",
) {
  const sidebar = page.getByRole("complementary", {
    name: "Workspace navigation",
    exact: true,
  });
  const history = sidebar.getByRole("button", {
    name: scope === "settled" ? "Settled" : "Unsettled",
    exact: true,
  });
  if ((await history.getAttribute("aria-expanded")) !== "true")
    await history.click();
  const region = sidebar.getByRole("region", {
    name: `${scope === "settled" ? "Settled " : "Unsettled "}${name} project`,
    exact: true,
  });
  const toggle = region.getByRole("button", {
    name: `${name} project`,
    exact: true,
  });
  if ((await toggle.getAttribute("aria-expanded")) !== "true")
    await toggle.click();
}
test("a workday keeps plans, interruptions, actual records and reports separate", async ({
  page,
}, testInfo) => {
  await page.goto("/");
  const finishWork = page.getByRole("button", {
    name: "Finish work",
    exact: true,
  });
  const originalFinish = await finishWork.innerText();
  await finishWork.press("ArrowDown");
  const finishPicker = page.getByRole("group", {
    name: "Choose Finish work",
    exact: true,
  });
  await finishPicker
    .getByRole("listbox", { name: "Hour", exact: true })
    .selectOption("24");
  await expect(
    finishPicker.getByRole("listbox", { name: "Minute", exact: true }),
  ).toBeDisabled();
  await page.keyboard.press("Escape");
  await expect(finishPicker).toBeHidden();
  await expect(finishWork).toHaveText(originalFinish);
  await page
    .getByRole("button", { name: "Save working hours", exact: true })
    .click();
  await page.getByRole("button", { name: "Explore an example day" }).click();
  await searchSidebar(page, "authentication");
  const navigation = page.getByRole("complementary", {
    name: "Workspace navigation",
  });
  await expect(
    navigation.getByRole("button", {
      name: "Start Build the authentication flow",
      exact: true,
    }),
  ).toBeVisible();
  await test.step("the sidebar follows the reviewed date and keeps older unfinished work unsettled", async () => {
    const sidebar = page.getByRole("complementary", {
      name: "Workspace navigation",
      exact: true,
    });
    await searchSidebar(page, "");
    await expect(
      sidebar.getByRole("button", { name: "Show Platform tasks" }),
    ).toContainText("3");
    await page.getByRole("button", { name: "Next day", exact: true }).click();
    const settled = sidebar.getByRole("region", {
      name: "Unsettled tasks",
      exact: true,
    });
    await expect(
      settled.getByRole("button", { name: "Unsettled", exact: true }),
    ).toHaveAttribute("aria-expanded", "false");
    await openHistoryProject(page, "Platform", "unsettled");
    await expect(settled).toContainText("Build the authentication flow");
    await page
      .getByRole("button", { name: "Previous day", exact: true })
      .click();
    await expect(
      sidebar.getByRole("button", { name: "Show Platform tasks" }),
    ).toContainText("3");
  });
  await test.step("desktop panes, command search and presentation preferences", async () => {
    const inspector = page.getByRole("complementary", {
      name: "Task inspector",
      exact: true,
    });
    await searchSidebar(page, "API contracts");
    await navigation
      .getByRole("button", { name: "Review the API contracts", exact: true })
      .click();
    await searchSidebar(page, "");
    await expect(
      inspector.getByRole("heading", {
        name: "Review the API contracts",
        exact: true,
      }),
    ).toBeVisible();
    await inspector.getByText("Details", { exact: true }).click();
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
    const taskName = page.getByRole("textbox", {
      name: "Task name",
      exact: true,
    });
    await page.keyboard.press("Control+n");
    await expect(taskName).toBeFocused();
    await taskName.fill("Keep this draft");
    await page.keyboard.press("Control+n");
    await expect(taskName).toHaveValue("Keep this draft");
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await page.keyboard.press("Control+k");
    await command.fill("new task");
    await expect(page.getByRole("option", { name: /New task/ })).toContainText(
      "Ctrl N",
    );
    await page.keyboard.press("Control+n");
    await expect(command).toHaveCount(0);
    await expect(taskName).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog")).toHaveCount(0);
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
    await expect(page.locator(".time-axis > span")).toHaveCount(25);
    await expect(page.locator(".time-axis > span").first()).toHaveText("00:00");
    await expect(page.locator(".time-axis > span").last()).toHaveText("24:00");
    await page.locator(".time-axis > span").last().scrollIntoViewIfNeeded();
    await page.screenshot({
      path: testInfo.outputPath("open-work-full-day-end.png"),
    });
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
    await page.screenshot({
      path: testInfo.outputPath("open-work-full-day-start.png"),
    });
    await page.keyboard.press("Control+Shift+i");
    await expect(page.getByRole("dialog")).toContainText("interruption");
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog")).toHaveCount(0);
  });
  await test.step("capture and resume an interruption through the real Rust store", async () => {
    await searchSidebar(page, "authentication");
    await navigation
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
    await searchSidebar(page, "");
    await sidebar
      .getByRole("button", { name: "Show Client services tasks", exact: true })
      .click();
    await expect(page.locator(".time-lane.actual")).not.toContainText(
      "Build the authentication flow",
    );
    await expect(page.locator(".active-bar")).toContainText(
      "Build the authentication flow",
    );
    await page
      .getByRole("button", { name: "Remove Client services filter" })
      .click();
    await expect(page.locator(".time-lane.actual")).toContainText(
      "Build the authentication flow",
    );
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
    await searchSidebar(page, "authentication");
    await expect(
      sidebar.getByRole("button", {
        name: "Resume Build the authentication flow",
        exact: true,
      }),
    ).toBeVisible();
    await tasks
      .getByRole("button", {
        name: "Resume Build the authentication flow in task list",
        exact: true,
      })
      .click();
    await page.reload();
    await searchSidebar(page, "authentication");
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
    await searchSidebar(page, "the");
    await sidebar
      .getByRole("button", {
        name: "Start Review the API contracts",
        exact: true,
      })
      .click();
    await expect(
      tasks.getByRole("button", {
        name: "Resume Build the authentication flow in task list",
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
      .getByRole("button", { name: "Resume task", exact: true })
      .click();
    await expect(
      inspector.getByRole("button", { name: "Stop task", exact: true }),
    ).toBeVisible();
    await searchSidebar(page, "");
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
    await searchSidebar(page, "authentication");
    await expect(
      navigation.getByRole("button", {
        name: "Resume Build the authentication flow",
        exact: true,
      }),
    ).toBeVisible();
    await searchSidebar(page, "");
  });
  await test.step("preview, apply and cancel timeline changes", async () => {
    await page
      .getByRole("button", { name: "Review schedule", exact: true })
      .click();
    await expect(
      page
        .getByRole("dialog")
        .getByRole("heading", { name: "Review changes", exact: true }),
    ).toBeVisible();
    const reviewDate = await page
      .getByLabel("Timeline date", { exact: true })
      .inputValue();
    const commitments = async () => {
      const reply: Reply = await (
        await page.request.post("/__openwork", {
          data: { kind: "snapshot", date: reviewDate } satisfies Request,
        })
      ).json();
      return reply.snapshot!.state.tasks.map((task) => ({
        id: task.id,
        original: task.original_deadline,
        agreed: task.deadline,
      }));
    };
    const beforeCommitments = await commitments();
    await applyReviewedSchedule(page);
    await expect(page.getByRole("dialog")).toHaveCount(0);
    expect(await commitments()).toEqual(beforeCommitments);
    // Follow the reservation when the current time pushes it into another day.
    const response = await page.request.post("/__openwork", {
      data: {
        kind: "snapshot",
        date: await page
          .getByLabel("Timeline date", { exact: true })
          .inputValue(),
      },
    });
    const plannedState: Reply = await response.json();
    const deployment = plannedState.snapshot!.state.tasks.find(
      (t) => t.title === "Prepare deployment notes",
    )!;
    const reservation = plannedState
      .snapshot!.state.meta.plan.filter((b) => b.task_id === deployment.id)
      .at(-1)!;
    const reservationDate = new Intl.DateTimeFormat("en-CA", {
      timeZone: "Asia/Kolkata",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(reservation.start);
    await page
      .getByLabel("Timeline date", { exact: true })
      .fill(reservationDate);
    const block = page
      .getByRole("button", {
        name: /Prepare deployment notes, planned/,
      })
      .last();
    await block.focus();
    await block.press("ArrowDown");
    await expect(page.getByRole("dialog")).toContainText("Review changes");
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
      "Remaining effort for Prepare deployment notes",
    );
    const effortChoice = page.getByRole("checkbox", {
      name: "Update remaining effort to match planned work",
      exact: true,
    });
    await effortChoice.click();
    await expect(effortChoice).not.toBeChecked();
    await expect(effortChoice).toBeEnabled();
    await expect(page.getByRole("dialog")).toContainText(
      "Extra reservation is a buffer",
    );
    await page.getByRole("button", { name: "Close dialog" }).click();
  });
  await test.step("create a report and preserve its exact text", async () => {
    await page.getByRole("button", { name: "Today", exact: true }).click();
    await page.getByRole("button", { name: "Reports", exact: true }).click();
    const report = page.getByRole("textbox", { name: "Manager report" });
    await expect(report).toHaveValue(/Investigate a client incident/);
    const exportExcel = page.getByRole("button", { name: "Export Excel" });
    async function checkExcelExport(
      name = /^open-work-report-\d{4}-\d{2}-\d{2}\.xlsx$/,
    ) {
      const pending = page.waitForEvent("download");
      await exportExcel.click();
      const file = await pending;
      expect(file.suggestedFilename()).toMatch(name);
      expect((await readFile(await file.path())).subarray(0, 4)).toEqual(
        Buffer.from([0x50, 0x4b, 0x03, 0x04]),
      );
      return file;
    }
    await checkExcelExport();
    await report.fill("Manager note: priorities reviewed.");
    await expect(
      page.getByText("Excel exports the text shown here."),
    ).toBeVisible();
    await checkExcelExport();
    await page
      .getByRole("button", { name: "Save snapshot", exact: true })
      .click();
    await expect(page.getByRole("status")).toContainText(
      "Report snapshot saved",
    );
    await page.getByRole("button", { name: /Workspace revision/ }).click();
    await expect(report).toHaveValue(/Manager note: priorities reviewed/);
    await checkExcelExport();
    const markdown = page.waitForEvent("download");
    await page.getByRole("button", { name: "Export Markdown" }).click();
    const file = await markdown;
    expect(file.suggestedFilename()).toMatch(
      /^open-work-report-\d{4}-\d{2}-\d{2}\.md$/,
    );
    expect(await readFile(await file.path(), "utf8")).toBe(
      "Manager note: priorities reviewed.",
    );
    await page
      .getByRole("button", { name: "Current report", exact: true })
      .click();
    await expect(report).toHaveValue(/Investigate a client incident/);
    const project = page.getByRole("combobox", {
      name: "Project",
      exact: true,
    });
    await project.selectOption({ label: "Platform" });
    await expect(report).toHaveValue(/Work report.*Platform/);
    await expect(report).toHaveValue(/Build the authentication flow/);
    await expect(report).not.toHaveValue(/Investigate a client incident/);
    const scoped = await checkExcelExport(
      /^open-work-report-\d{4}-\d{2}-\d{2}-platform\.xlsx$/,
    );
    await scoped.saveAs(testInfo.outputPath("platform-report.xlsx"));
    await report.fill("Platform-only update.");
    await page
      .getByRole("button", { name: "Save snapshot", exact: true })
      .click();
    await expect(page.getByRole("status")).toContainText(
      "Report snapshot saved",
    );
    await navigation
      .getByRole("button", { name: "Show Client services tasks", exact: true })
      .click();
    await expect(project.locator("option:checked")).toHaveText(
      "Client services",
    );
    await expect(report).toHaveValue(/Work report.*Client services/);
    await expect(report).not.toHaveValue(
      /Build the authentication flow|Platform-only update/,
    );
    await expect(
      page.getByRole("button", { name: /Workspace revision/ }),
    ).toHaveCount(0);
    await project.selectOption({ label: "Platform" });
    await page.getByRole("button", { name: /Workspace revision/ }).click();
    const projectMarkdown = page.waitForEvent("download");
    await page.getByRole("button", { name: "Export Markdown" }).click();
    const savedProjectFile = await projectMarkdown;
    expect(savedProjectFile.suggestedFilename()).toMatch(
      /^open-work-report-\d{4}-\d{2}-\d{2}-platform\.md$/,
    );
    expect(await readFile(await savedProjectFile.path(), "utf8")).toBe(
      "Platform-only update.",
    );
    await project.selectOption({ label: "All projects" });
    await expect(report).toHaveValue(/Investigate a client incident/);
  });
  await test.step("review history, keep integration optional, and back up locally", async () => {
    await page.getByRole("button", { name: "Activity", exact: true }).click();
    await navigation
      .getByRole("button", { name: "Show Platform tasks", exact: true })
      .click();
    await expect(
      page
        .locator(".activity-row")
        .filter({ hasText: "Build the authentication flow" })
        .first(),
    ).toBeVisible();
    await expect(
      page
        .locator(".activity-row")
        .filter({ hasText: "Investigate a client incident" }),
    ).toHaveCount(0);
    await page.getByRole("button", { name: "Remove Platform filter" }).click();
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
      page.getByRole("heading", {
        name: /^(Bring your time to Zoho|Zoho Projects)$/,
      }),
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
    .getByRole("button", { name: "Show Client services tasks", exact: true })
    .click();
  await searchSidebar(page, "authentication");
  await expect(
    navigation.getByRole("button", {
      name: "Resume Build the authentication flow",
      exact: true,
    }),
  ).toHaveCount(0);
  await page.getByRole("button", { name: "Day plan", exact: true }).click();
  await expect(
    page.getByRole("region", { name: "Tasks by day" }),
  ).toBeVisible();
  await page
    .getByRole("button", { name: "Remove Client services filter" })
    .click();
  await expect(
    navigation.getByRole("button", {
      name: "Resume Build the authentication flow",
      exact: true,
    }),
  ).toBeVisible();
  await searchSidebar(page, "");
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
  const toolbar = await page.locator(".day-calendar-heading").boundingBox();
  expect(toolbar!.height).toBeLessThan(60);
  await page.getByLabel("More actions", { exact: true }).click();
  await page
    .getByRole("button", { name: "Log past work", exact: true })
    .click();
  const record = page.getByRole("dialog");
  const endTime = taskDateTime(record, "End").time;
  const endPicker = record.getByRole("group", {
    name: "Choose End time",
    exact: true,
  });
  await endTime.click();
  const hour = endPicker.getByRole("listbox", { name: "Hour", exact: true });
  const minute = endPicker.getByRole("listbox", {
    name: "Minute",
    exact: true,
  });
  await expect(hour.getByRole("option")).toHaveCount(24);
  await expect(minute.getByRole("option")).toHaveCount(60);
  await hour.selectOption("07");
  await hour.press("ArrowDown");
  await expect(hour).toHaveValue("08");
  await minute.selectOption("00");
  const scrollBefore = await minute.evaluate((options) => options.scrollTop);
  await minute.hover();
  await page.mouse.wheel(0, 150);
  await expect
    .poll(() => minute.evaluate((options) => options.scrollTop))
    .toBeGreaterThan(scrollBefore);
  await minute.selectOption("47");
  await expect(endPicker).toBeInViewport({ ratio: 1 });
  await page.screenshot({
    path: testInfo.outputPath("open-work-time-picker.png"),
  });
  await minute.press("Enter");
  await expect(endTime).toHaveText("08:47");
  await expect(endTime).toBeFocused();
  await endTime.click();
  await hour.selectOption("09");
  await page.keyboard.press("Escape");
  await expect(endPicker).toBeHidden();
  await expect(record).toBeVisible();
  await expect(endTime).toHaveText("08:47");
  await page.keyboard.press("Escape");
  await page.screenshot({ path: testInfo.outputPath("open-work-compact.png") });
  await page.getByLabel("More actions", { exact: true }).click();
  await page.getByRole("button", { name: "Fixed event", exact: true }).click();
  const event = page.getByRole("dialog");
  await chooseTime(event, "Start time", "15:11");
  await chooseTime(event, "End time", "15:42");
  await expect(taskDateTime(event, "Start").time).toHaveText("15:11");
  await expect(taskDateTime(event, "End").time).toHaveText("15:42");
  await page.keyboard.press("Escape");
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
    const currentDate = await page
      .getByLabel("Timeline date", { exact: true })
      .inputValue();
    const calendar = (await request({ kind: "snapshot", date: currentDate }))
      .snapshot!.state.meta.calendar;
    const next = new Date(
      `${localDate(Date.now(), calendar.timezone)}T12:00:00Z`,
    );
    do next.setUTCDate(next.getUTCDate() + 1);
    while ([0, 6].includes(next.getUTCDay()));
    const date = next.toISOString().slice(0, 10);
    let state = (await request({ kind: "snapshot", date })).snapshot!;
    const lunchStart = Number(
      (await request({ kind: "local_instant", value: `${date}T13:00` })).output,
    );
    const breakEdit = {
      kind: "break" as const,
      entry: {
        id: `break-${randomUUID()}`,
        title: "Lunch",
        break_type: "lunch",
        preferred_start: lunchStart,
        start: lunchStart,
        end: lunchStart + 3600000,
        mode: "at_time",
        archived: false,
      },
    };
    const lunch = (await request({ kind: "preview_timeline", edit: breakEdit }))
      .preview!;
    await request({
      kind: "execute",
      operation: randomUUID(),
      expected: lunch.version,
      action: {
        kind: "apply_timeline",
        edit: breakEdit,
        anchor: lunch.anchor,
        extend_deadlines: [],
        reason: "Explicit lunch split fixture",
      },
    });
    state = (await request({ kind: "snapshot", date })).snapshot!;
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
    await expect(planned.locator(".plan-block")).toHaveCount(4);
    await expect(page.locator(".time-lane.actual .actual-block")).toHaveCount(
      0,
    );
    await page.screenshot({
      path: testInfo.outputPath("open-work-split-plan.png"),
    });
    await page.getByRole("button", { name: "Today", exact: true }).click();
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
    next.setUTCDate(next.getUTCDate() + 14);
    do next.setUTCDate(next.getUTCDate() + 1);
    while ([0, 6].includes(next.getUTCDay()));
    const date = next.toISOString().slice(0, 10);
    const blank = new Date(`${date}T12:00Z`);
    blank.setUTCDate(blank.getUTCDate() + 1);
    const inspector = page.getByRole("complementary", {
      name: "Task inspector",
      exact: true,
    });
    await searchSidebar(page, "API contracts");
    await navigation
      .getByRole("button", { name: "Review the API contracts", exact: true })
      .click();
    await searchSidebar(page, "");
    // Domain commitments remain independent of reservations. The task editor
    // now deliberately links its two draft fields, so seed this conflict via Rust.
    const seed = (await request({ kind: "snapshot", date })).snapshot!;
    const seededTask = seed.state.tasks.find(
      (t) => t.title === "Review the API contracts",
    )!;
    await request({
      kind: "execute",
      operation: randomUUID(),
      expected: seed.state.meta.version,
      action: {
        kind: "edit_task",
        id: seededTask.id,
        title: seededTask.title,
        estimate_seconds: 1800,
        low_seconds: null,
        high_seconds: null,
        deadline: Number(
          (await request({ kind: "local_instant", value: `${date}T11:00` }))
            .output,
        ),
        status: seededTask.status,
        reason: "Test a reservation separately from its due date",
      },
    });
    await page.reload();
    await page.getByRole("button", { name: "Day plan", exact: true }).click();
    await page
      .getByLabel("Timeline date", { exact: true })
      .fill(blank.toISOString().slice(0, 10));
    await expect(
      page.getByText("No planned work", {
        exact: true,
      }),
    ).toBeVisible();
    const before = (await request({ kind: "snapshot", date })).snapshot!;
    const openPreview = async () => {
      await inspector
        .getByRole("button", { name: "Schedule task", exact: true })
        .click();
      await taskDateTime(page, "Start").fill(`${date}T11:00`);
      await page
        .getByRole("button", { name: "Preview schedule", exact: true })
        .click();
      await expect(
        page.getByRole("heading", {
          name: "Review changes",
          exact: true,
        }),
      ).toBeVisible();
    };
    await page
      .getByRole("button", { name: "Schedule selected task", exact: true })
      .click();
    await taskDateTime(page, "Start").fill(`${date}T11:00`);
    await page
      .getByRole("button", { name: "Preview schedule", exact: true })
      .click();
    await expect(
      page.getByRole("heading", {
        name: "Review changes",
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
    await applyReviewedSchedule(page);
    await expect(page.getByRole("alert")).toContainText("workspace changed");
    expect(
      (await request({ kind: "snapshot", date })).snapshot!.state.meta.plan,
    ).toEqual(before.state.meta.plan);
    await page
      .getByRole("button", { name: "Close dialog", exact: true })
      .click();
    await openPreview();
    await applyReviewedSchedule(page);
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(page.getByLabel("Timeline date", { exact: true })).toHaveValue(
      date,
    );
    const block = page
      .locator(".time-lane.planned")
      .getByRole("button", { name: /Review the API contracts, planned 11:00/ });
    await expect(block).toContainText("11:00–11:30");
    await expect(page.locator(".time-lane.planned .plan-block")).toHaveCount(1);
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

test("break chips and task duration changes are reviewed before saving", async ({
  page,
}, testInfo) => {
  await page.goto("/");
  const request = async (body: Request): Promise<Reply> => {
    const response = await page.request.post("/__openwork", { data: body });
    const reply: Reply = await response.json();
    expect(reply.error).toBeNull();
    return reply;
  };
  const next = new Date();
  next.setUTCDate(next.getUTCDate() + 7);
  while ([0, 6].includes(next.getUTCDay()))
    next.setUTCDate(next.getUTCDate() + 1);
  const date = next.toISOString().slice(0, 10);
  const start = Number(
    (await request({ kind: "local_instant", value: `${date}T11:00` })).output,
  );
  const get = async () => (await request({ kind: "snapshot", date })).snapshot!;
  const execute = async (
    action: Extract<Request, { kind: "execute" }>["action"],
  ) => {
    const state = await get();
    return request({
      kind: "execute",
      operation: randomUUID(),
      expected: state.state.meta.version,
      action,
    });
  };
  await execute({
    kind: "create_project",
    name: "Break review fixture",
    color: "#648ed6",
  });
  const project = (await get()).state.projects.find(
    (p) => p.name === "Break review fixture",
  )!;
  await execute({
    kind: "create_task",
    project_id: project.id,
    title: "Continuous work",
    estimate_seconds: 3600,
    deadline: start + 3600000,
    priority: "high",
  });
  const task = (await get()).state.tasks.find(
    (t) => t.title === "Continuous work",
  )!;
  const scheduled = (
    await request({ kind: "schedule_task", task_id: task.id, start })
  ).preview!;
  await execute({
    kind: "apply_timeline",
    anchor: scheduled.anchor,
    edit: scheduled.edit!,
    extend_deadlines: [],
    reason: "Break fixture start",
  });
  await page.reload();
  await page.getByLabel("Timeline date", { exact: true }).fill(date);
  const before = await get();
  await selectBreakPreset(page, "Coffee 20m");
  await expect(
    page.getByLabel("Duration · minutes", { exact: true }),
  ).toHaveValue("20");
  await page.getByLabel("Duration · minutes", { exact: true }).fill("30");
  await taskDateTime(page, "Start").fill(`${date}T11:30`);
  await page
    .getByRole("button", { name: "Preview break", exact: true })
    .click();
  await expect(page.locator(".review-break")).toContainText("12:00–12:30");
  await expect(
    page.getByRole("dialog").getByRole("checkbox", { name: /^Extend / }),
  ).toHaveCount(0);
  await page.getByRole("button", { name: "Close dialog", exact: true }).click();
  expect((await get()).state.breaks).toEqual(before.state.breaks);
  await selectBreakPreset(page, "Coffee 20m");
  await page.getByLabel("Duration · minutes", { exact: true }).fill("30");
  await taskDateTime(page, "Start").fill(`${date}T11:30`);
  await page
    .getByRole("button", { name: "Preview break", exact: true })
    .click();
  await applyReviewedSchedule(page);
  const chip = page.locator(".break-chip.coffee");
  await expect(chip).toContainText("30m");
  await expect(chip).toHaveAttribute("title", /12:00–12:30/);
  await expect(
    page
      .locator(".time-lane.planned")
      .getByRole("button", { name: /Continuous work, planned/ }),
  ).toHaveCount(1);
  await chip.dblclick();
  await page
    .getByLabel("Keep break time; move remaining work later", { exact: true })
    .check();
  await page
    .getByRole("button", { name: "Preview break", exact: true })
    .click();
  const extend = page.getByRole("checkbox", { name: /Extend Continuous work/ });
  await expect(extend).not.toBeChecked();
  await expect(page.locator(".review-break")).toContainText("11:30–12:00");
  await applyReviewedSchedule(page);
  let state = await get();
  expect(state.state.tasks.find((t) => t.id === task.id)!.deadline).toBe(
    start + 3600000,
  );
  expect(
    state.forecast.forecasts.find((f) => f.task_id === task.id)!.finish,
  ).toBe(start + 5400000);
  await chip.dblclick();
  await page.getByLabel("Duration · minutes", { exact: true }).fill("40");
  await page
    .getByRole("button", { name: "Preview break", exact: true })
    .click();
  await extend.check();
  await applyReviewedSchedule(page);
  state = await get();
  expect(state.state.tasks.find((t) => t.id === task.id)!.deadline).toBe(
    start + 6000000,
  );
  expect(
    state.state.tasks.find((t) => t.id === task.id)!.original_deadline,
  ).toBe(start + 3600000);
  await chip.focus();
  await chip.press("ArrowDown");
  await expect(page.getByRole("dialog")).toContainText("11:35–12:15");
  await page.getByRole("button", { name: "Close dialog", exact: true }).click();
  await chip.dblclick();
  await page.getByRole("button", { name: "Remove break", exact: true }).click();
  await expect(page.getByRole("dialog")).toContainText("Remove planned break");
  await applyReviewedSchedule(page);
  await expect(chip).toHaveCount(0);
  const block = page
    .locator(".time-lane.planned")
    .getByRole("button", { name: /Continuous work, planned/ })
    .first();
  await block.dblclick();
  await page
    .getByLabel("Reserved duration · minutes", { exact: true })
    .fill("45");
  await page
    .getByLabel("Update remaining effort to match planned work", {
      exact: true,
    })
    .check();
  await page
    .getByRole("button", { name: "Review change", exact: true })
    .click();
  await expect(page.getByRole("dialog")).toContainText(
    "Remaining effort for Continuous work: 45m",
  );
  await applyReviewedSchedule(page);
  state = await get();
  expect(
    state.state.tasks.find((t) => t.id === task.id)!.estimate_seconds,
  ).toBe(2700);
  expect(state.state.segments).toEqual(before.state.segments);
  await block.dblclick();
  await page
    .getByLabel("Reserved duration · minutes", { exact: true })
    .fill("30");
  await page
    .getByLabel("Update remaining effort to match planned work", {
      exact: true,
    })
    .check();
  await page
    .getByRole("button", { name: "Review change", exact: true })
    .click();
  await expect(page.getByRole("dialog")).toContainText(
    "Remaining effort for Continuous work: 30m",
  );
  await applyReviewedSchedule(page);
  expect(
    (await get()).state.tasks.find((t) => t.id === task.id)!.estimate_seconds,
  ).toBe(1800);
  await selectBreakPreset(page, "Lunch 40m");
  await expect(
    page.getByLabel("Duration · minutes", { exact: true }),
  ).toHaveValue("40");
  await taskDateTime(page, "Start").fill(`${date}T13:00`);
  await page
    .getByRole("button", { name: "Preview break", exact: true })
    .click();
  await applyReviewedSchedule(page);
  const lunch = page.locator(".break-chip.lunch");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(lunch).toContainText("40m");
  const handle = lunch.getByRole("button", {
    name: "Resize Lunch break",
    exact: true,
  });
  await handle.scrollIntoViewIfNeeded();
  const rect = await handle.boundingBox();
  expect(rect).not.toBeNull();
  await page.mouse.move(rect!.x + rect!.width / 2, rect!.y + rect!.height / 2);
  await page.mouse.down();
  await page.mouse.move(
    rect!.x + rect!.width / 2,
    rect!.y + rect!.height / 2 + 35,
    { steps: 5 },
  );
  await page.mouse.up();
  await expect(page.locator(".review-break")).toContainText("1h 10m");
  await applyReviewedSchedule(page);
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(lunch).toHaveAttribute("title", /13:00–14:10/);
  await lunch.scrollIntoViewIfNeeded();
  const lunchRect = await lunch.boundingBox();
  expect(lunchRect).not.toBeNull();
  await page.mouse.move(lunchRect!.x + lunchRect!.width / 2, lunchRect!.y + 10);
  await page.mouse.down();
  await page.mouse.move(
    lunchRect!.x + lunchRect!.width / 2,
    lunchRect!.y + 45,
    { steps: 5 },
  );
  await page.mouse.up();
  await expect(page.locator(".review-break")).toContainText("13:30–14:40");
  await applyReviewedSchedule(page);
  await page.screenshot({ path: testInfo.outputPath("open-work-breaks.png") });
  await page.setViewportSize({ width: 1000, height: 700 });
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  ).toBe(true);
  await expect(lunch).toBeVisible();
  await page.screenshot({
    path: testInfo.outputPath("open-work-breaks-compact.png"),
  });
});

test("started task and break ends resize with a live lower bound", async ({
  page,
}, testInfo) => {
  await page.goto("/");
  const request = async (body: Request): Promise<Reply> => {
    const response = await page.request.post("/__openwork", { data: body });
    const reply: Reply = await response.json();
    expect(reply.error).toBeNull();
    return reply;
  };
  // Keep synthetic live gestures near midday on any machine clock/day.
  let offset = 12 - new Date().getUTCHours();
  if (offset > 12) offset -= 24;
  const zone =
    offset === 0
      ? "UTC"
      : `Etc/GMT${offset > 0 ? "-" : "+"}${Math.abs(offset)}`;
  const date = new Intl.DateTimeFormat("en-CA", {
    timeZone: zone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
  const get = async () => (await request({ kind: "snapshot", date })).snapshot!;
  const execute = async (
    action: Extract<Request, { kind: "execute" }>["action"],
  ) =>
    request({
      kind: "execute",
      operation: randomUUID(),
      expected: (await get()).state.meta.version,
      action,
    });
  const calendar = (await get()).state.meta.calendar;
  await execute({
    kind: "save_calendar",
    calendar: {
      ...calendar,
      timezone: zone,
      workdays: [1, 2, 3, 4, 5, 6, 7],
      start_minute: 0,
      end_minute: 1440,
      holidays: [],
    },
  });
  const project = (await get()).state.projects[0];
  await execute({
    kind: "create_task",
    project_id: project.id,
    title: "Live resize work",
    estimate_seconds: 3600,
    deadline: null,
    priority: "high",
  });
  const task = (await get()).state.tasks.find(
    (t) => t.title === "Live resize work",
  )!;
  const start = Date.now() + 1800;
  const scheduled = (
    await request({ kind: "schedule_task", task_id: task.id, start })
  ).preview!;
  await execute({
    kind: "apply_timeline",
    edit: scheduled.edit!,
    extend_deadlines: [],
    anchor: scheduled.anchor,
    reason: "Live gesture fixture",
  });
  await expect.poll(() => Date.now()).toBeGreaterThan(start);
  await execute({
    kind: "start",
    activity: {
      task_id: task.id,
      project_id: project.id,
      title: task.title,
      category: "focus",
      notes: "",
    },
  });
  await page.reload();
  await page.getByLabel("Timeline date", { exact: true }).fill(date);
  const block = page
    .locator(".time-lane.planned")
    .getByRole("button", { name: /Live resize work, planned/ })
    .first();
  const dragEnd = async (
    handle: ReturnType<typeof page.getByRole>,
    pixels: number,
  ): Promise<Preview> => {
    await handle.scrollIntoViewIfNeeded();
    const rect = await handle.boundingBox();
    expect(rect).not.toBeNull();
    const reply = page.waitForResponse(
      (response) =>
        response.url().endsWith("/__openwork") &&
        response.request().postDataJSON()?.kind === "preview_timeline",
    );
    await page.mouse.move(
      rect!.x + rect!.width / 2,
      rect!.y + rect!.height / 2,
    );
    await page.mouse.down();
    await page.mouse.move(
      rect!.x + rect!.width / 2,
      rect!.y + rect!.height / 2 + pixels,
      { steps: 6 },
    );
    await page.mouse.up();
    const result: Reply = await (await reply).json();
    expect(result.error).toBeNull();
    await expect(
      page.getByRole("heading", {
        name: "Review changes",
        exact: true,
      }),
    ).toBeVisible();
    return result.preview!;
  };
  const apply = async () => {
    await applyReviewedSchedule(page);
    await expect(page.getByRole("dialog")).toHaveCount(0);
  };
  const actualTask = (await get()).state.segments;
  const checkContinuations = async () => {
    const blocks = (await get()).state.meta.plan
      .filter((b) => b.task_id === task.id)
      .sort((a, b) => a.start - b.start);
    expect(blocks.every((b) => b.end > b.start)).toBe(true);
    // Other accepted work can require a real gap, but adjoining pieces of this
    // unsplit task must be one card.
    expect(
      blocks.every(
        (b, index) => index === 0 || blocks[index - 1].end < b.start,
      ),
    ).toBe(true);
  };
  const grow = await dragEnd(
    block.getByRole("button", { name: "Resize Live resize work", exact: true }),
    35,
  );
  expect(grow.edit!.kind).toBe("task_time");
  if (grow.edit!.kind === "task_time")
    expect(grow.edit!.block.end).toBe(start + 5_400_000);
  await apply();
  await checkContinuations();
  const shrink = await dragEnd(
    block.getByRole("button", { name: "Resize Live resize work", exact: true }),
    -200,
  );
  if (shrink.edit!.kind !== "task_time")
    throw new Error("Expected task resize");
  expect(shrink.edit!.block.end).toBeGreaterThanOrEqual(shrink.anchor);
  expect(shrink.edit!.block.end).toBeLessThanOrEqual(shrink.anchor + 60_000);
  expect(shrink.edit!.block.start).toBe(shrink.edit!.original.start);
  await apply();
  await checkContinuations();
  expect((await get()).state.segments).toEqual(actualTask);

  const liveHandle = page
    .locator(".actual-block.recording")
    .getByRole("button", {
      name: "Adjust planned end for Live resize work",
      exact: true,
    });
  const liveEnd = await dragEnd(liveHandle, 35);
  if (liveEnd.edit?.kind !== "task_time")
    throw new Error("Live handle should adjust the plan");
  expect(liveEnd.edit.block.end).toBe(liveEnd.edit.original.end + 30 * 60_000);
  await apply();
  await checkContinuations();
  expect((await get()).state.segments).toEqual(actualTask);
  const liveShorter = await dragEnd(liveHandle, -100);
  if (liveShorter.edit?.kind !== "task_time")
    throw new Error("Expected a planned end");
  expect(liveShorter.edit.block.end).toBeGreaterThanOrEqual(liveShorter.anchor);
  await apply();
  expect((await get()).state.segments).toEqual(actualTask);

  const pauseStart = Date.now() + 1800;
  const entry = {
    id: `break-${randomUUID()}`,
    title: "Live coffee",
    break_type: "coffee",
    preferred_start: pauseStart,
    start: pauseStart,
    end: pauseStart + 1_200_000,
    mode: "at_time",
    archived: false,
  };
  const edit = { kind: "break" as const, entry };
  const proposed = (await request({ kind: "preview_timeline", edit })).preview!;
  await execute({
    kind: "apply_timeline",
    edit,
    anchor: proposed.anchor,
    extend_deadlines: [],
    reason: "Live break fixture",
  });
  await expect.poll(() => Date.now()).toBeGreaterThan(pauseStart);
  await execute({
    kind: "start",
    activity: {
      task_id: null,
      project_id: null,
      title: "Live coffee",
      category: "break",
      notes: "",
    },
  });
  await page.reload();
  await page.getByLabel("Timeline date", { exact: true }).fill(date);
  const chip = page
    .locator(".break-chip")
    .getByRole("button", { name: "Resize Live coffee break", exact: true });
  const actualBreak = (await get()).state.segments;
  const longer = await dragEnd(chip, 35);
  expect(longer.breaks.find((b) => b.id === entry.id)!.end).toBe(
    entry.end + 1_800_000,
  );
  await apply();
  const accepted = (await get()).state.breaks.find((b) => b.id === entry.id)!;
  expect(accepted.start).toBe(pauseStart);
  const shorter = await dragEnd(chip, -200);
  const resized = shorter.breaks.find((b) => b.id === entry.id)!;
  expect(resized.start).toBe(pauseStart);
  expect(resized.end).toBeGreaterThanOrEqual(shorter.anchor);
  expect(resized.end).toBeLessThanOrEqual(shorter.anchor + 60_000);
  await page.getByRole("button", { name: "Close dialog", exact: true }).click();
  expect((await get()).state.breaks.find((b) => b.id === entry.id)).toEqual(
    accepted,
  );
  await dragEnd(chip, -200);
  await apply();
  expect((await get()).state.segments).toEqual(actualBreak);
  await page.reload();
  await page.getByLabel("Timeline date", { exact: true }).fill(date);
  await chip.scrollIntoViewIfNeeded();
  await page.screenshot({
    path: testInfo.outputPath("open-work-live-resize.png"),
  });
  await chip.locator("..").dblclick();
  await expect(taskDateTime(page, "Start").time).toBeDisabled();
  await page
    .getByRole("button", { name: "Preview break", exact: true })
    .click();
  await expect(
    page.getByRole("heading", {
      name: "Review changes",
      exact: true,
    }),
  ).toBeVisible();
  await page.keyboard.press("Escape");
  await chip.locator("..").press("Shift+ArrowDown");
  await expect(
    page.getByRole("heading", {
      name: "Review changes",
      exact: true,
    }),
  ).toBeVisible();
  await page.keyboard.press("Escape");
  expect((await get()).state.segments).toEqual(actualBreak);
});

test("planned handles and recorded duration corrections work directly on the timeline", async ({
  page,
}, testInfo) => {
  const { project } = await boardFixture(page, "Timeline correction fixture");
  const request = async (body: Request): Promise<Reply> => {
    const response = await page.request.post("/__openwork", { data: body });
    const reply: Reply = await response.json();
    expect(reply.error).toBeNull();
    return reply;
  };
  const past = new Date();
  past.setUTCDate(past.getUTCDate() - 7);
  const date = past.toISOString().slice(0, 10);
  const future = new Date();
  future.setUTCDate(future.getUTCDate() + 3);
  const scheduledDate = future.toISOString().slice(0, 10);
  const get = async () => (await request({ kind: "snapshot", date })).snapshot!;
  const execute = async (
    action: Extract<Request, { kind: "execute" }>["action"],
  ) =>
    request({
      kind: "execute",
      operation: randomUUID(),
      expected: (await get()).state.meta.version,
      action,
    });
  await execute({
    kind: "create_task",
    project_id: project.id,
    title: "Timeline correction work",
    estimate_seconds: 1800,
    deadline: null,
    priority: "normal",
  });
  const task = (await get()).state.tasks.find(
    (t) => t.title === "Timeline correction work",
  )!;
  const start =
    Number(
      (await request({ kind: "local_instant", value: `${date}T09:00` })).output,
    ) + 12_345;
  const reserveAt = Number(
    (await request({ kind: "local_instant", value: `${scheduledDate}T11:00` }))
      .output,
  );
  const proposal = (
    await request({ kind: "schedule_task", task_id: task.id, start: reserveAt })
  ).preview!;
  await execute({
    kind: "apply_timeline",
    edit: proposal.edit!,
    extend_deadlines: [],
    anchor: proposal.anchor,
    reason: "Visible short task handle fixture",
  });
  const record = async (from: number, to: number, title: string) =>
    execute({
      kind: "manual",
      activity: {
        task_id: task.id,
        project_id: project.id,
        title,
        category: "focus",
        notes: "",
      },
      start: from,
      end: to,
      approximate: false,
      replace_overlaps: false,
      reason: "Synthetic recorded interval",
    });
  await record(start, start + 1_800_000, task.title);
  await record(
    start + 3_600_000,
    start + 5_400_000,
    "Neighbouring recorded work",
  );
  await page.goto("/");
  await page.getByLabel("Timeline date", { exact: true }).fill(scheduledDate);
  const planned = page
    .locator(".time-lane.planned")
    .getByRole("button", { name: /Timeline correction work, planned/ })
    .first();
  const plannedHandle = planned.getByRole("button", {
    name: "Resize Timeline correction work",
    exact: true,
  });
  await plannedHandle.scrollIntoViewIfNeeded();
  await expect(plannedHandle).toBeVisible();
  expect((await plannedHandle.boundingBox())!.width).toBeGreaterThanOrEqual(30);
  await planned.press("Shift+ArrowDown");
  await expect(
    page.getByRole("heading", {
      name: "Review changes",
      exact: true,
    }),
  ).toBeVisible();
  await page.keyboard.press("Escape");
  await page.getByLabel("Timeline date", { exact: true }).fill(date);
  const actual = page
    .locator(".time-lane.actual")
    .getByRole("button", { name: /^Timeline correction work, actual focus/ });
  const handle = actual.getByRole("button", {
    name: "Resize actual Timeline correction work",
    exact: true,
  });
  const drag = async (
    target: ReturnType<typeof page.getByRole>,
    pixels: number,
    body = false,
  ) => {
    await target.scrollIntoViewIfNeeded();
    const rect = await target.boundingBox();
    expect(rect).not.toBeNull();
    const x = rect!.x + rect!.width / 2;
    const y = body ? rect!.y + 6 : rect!.y + rect!.height / 2;
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x, y + pixels, { steps: 5 });
    await page.mouse.up();
    await expect(
      page.getByRole("heading", { name: "Correct recorded work", exact: true }),
    ).toBeVisible();
  };
  const save = async (reason: string) => {
    await page.getByLabel("Reason", { exact: true }).fill(reason);
    await page
      .getByRole("button", { name: "Save correction", exact: true })
      .click();
  };
  const current = async () =>
    (await get()).state.segments.find((s) => s.activity.title === task.title)!;
  const original = await current();
  const planBefore = (await get()).state.meta.plan;
  await drag(handle, 17.5);
  await expect(page.locator(".actual-correction-review")).toContainText("30m");
  await expect(page.locator(".actual-correction-review")).toContainText("45m");
  await page.keyboard.press("Escape");
  expect(await current()).toEqual(original);
  await drag(handle, 17.5);
  await save("Reviewed extension from the timeline");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  const extended = await current();
  expect(extended.start).toBe(start);
  expect(extended.end).toBe(start + 2_700_000);
  expect(extended.supersedes).toBe(original.id);
  expect((await get()).state.meta.plan).toEqual(planBefore);
  await drag(handle, -17.5);
  await save("Reviewed contraction from the timeline");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  const contracted = await current();
  expect(contracted.start).toBe(start);
  expect(contracted.end).toBe(start + 1_800_000);
  expect(contracted.supersedes).toBe(extended.id);
  await drag(actual, 17.5, true);
  await save("Moved recorded work by fifteen minutes");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  const moved = await current();
  expect(moved.start).toBe(start + 900_000);
  expect(moved.end).toBe(start + 2_700_000);
  await drag(handle, 35);
  await save("Overlapping correction must fail");
  await expect(page.getByRole("alert")).toContainText("overlaps recorded work");
  expect(await current()).toEqual(moved);
  await page.keyboard.press("Escape");
  await actual.press("Shift+ArrowDown");
  await expect(
    page.getByRole("heading", { name: "Correct recorded work", exact: true }),
  ).toBeVisible();
  await execute({
    kind: "create_project",
    name: "Concurrent correction fixture",
    color: "#648ed6",
  });
  await save("Stale correction must fail");
  await expect(page.getByRole("alert")).toContainText("workspace changed");
  expect(await current()).toEqual(moved);
  await page.keyboard.press("Escape");
  await page.reload();
  await page.getByLabel("Timeline date", { exact: true }).fill(date);
  await handle.scrollIntoViewIfNeeded();
  await page.screenshot({
    path: testInfo.outputPath("open-work-actual-handles.png"),
  });
  await page.getByRole("button", { name: "Week", exact: true }).click();
  await expect(page.locator(".week-day .time-axis")).toHaveCount(7);
  for (const axis of await page.locator(".week-day .time-axis").all()) {
    await expect(axis.locator("span")).toHaveCount(25);
    await expect(axis.locator("span").first()).toHaveText("00:00");
    await expect(axis.locator("span").last()).toHaveText("24:00");
  }
  await expect(
    page.getByRole("button", {
      name: "Resize actual Timeline correction work",
      exact: true,
    }),
  ).toBeVisible();
});

test("auto-stop task type stops at its agreed deadline and can switch back to manual", async ({
  page,
}, testInfo) => {
  await page.goto("/");
  const date = new Date().toISOString().slice(0, 10);
  const request = async (body: Request): Promise<Reply> => {
    const response = await page.request.post("/__openwork", { data: body });
    const reply: Reply = await response.json();
    expect(reply.error).toBeNull();
    return reply;
  };
  const get = async () => (await request({ kind: "snapshot", date })).snapshot!;
  const execute = async (
    action: Extract<Request, { kind: "execute" }>["action"],
  ) =>
    request({
      kind: "execute",
      operation: randomUUID(),
      expected: (await get()).state.meta.version,
      action,
    });
  await page
    .locator(".window-chrome")
    .getByRole("button", { name: "New task", exact: true })
    .click();
  await page
    .getByLabel("Task name", { exact: true })
    .fill("Deadline-controlled work");
  await page
    .getByLabel("Remaining effort · minutes", { exact: true })
    .fill("1");
  await page.getByLabel("Task type", { exact: true }).selectOption("deadline");
  await expect(
    page.getByLabel("Auto-start timer", { exact: true }),
  ).toBeChecked();
  const dueInput = taskDateTime(page, "Due");
  await expect(dueInput.date).toHaveAttribute("required", "");
  await expect(
    page.getByRole("group", { name: "Due by (required)", exact: true }),
  ).toBeVisible();
  const future = new Date(Date.now() + 2 * 86_400_000)
    .toISOString()
    .slice(0, 10);
  await taskDateTime(page, "Start").fill(`${future}T11:59`);
  await dueInput.fill(`${future}T12:00`);
  await page.screenshot({
    path: testInfo.outputPath("open-work-auto-stop-type.png"),
  });
  await page.getByRole("button", { name: "Create task", exact: true }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  const task = (await get()).state.tasks.find(
    (t) => t.title === "Deadline-controlled work",
  )!;
  expect(task.timer_mode).toBe("deadline");
  const due = Date.now() + 3500;
  await execute({
    kind: "edit_task",
    id: task.id,
    title: task.title,
    estimate_seconds: 60,
    low_seconds: null,
    high_seconds: null,
    deadline: due,
    status: "open",
    reason: "Short real-time deadline fixture",
  });
  await page.reload();
  const sidebar = page.getByRole("complementary", {
    name: "Workspace navigation",
    exact: true,
  });
  await sidebar
    .getByLabel("Find a task", { exact: true })
    .fill("Deadline-controlled work");
  await sidebar
    .getByRole("button", { name: "Deadline-controlled work", exact: true })
    .click();
  await expect(
    page.getByRole("complementary", { name: "Task inspector", exact: true }),
  ).toContainText("Auto-stop at deadline");
  await sidebar
    .getByRole("button", {
      name: "Start Deadline-controlled work",
      exact: true,
    })
    .click();
  await expect(
    page.getByRole("region", { name: "Activity timer", exact: true }),
  ).toContainText(/Stops \d{2}:\d{2}/);
  await expect
    .poll(async () => (await get()).active, { timeout: 8000 })
    .toBeNull();
  await expect(page.locator(".active-bar")).toHaveCount(0);
  const stopped = await get();
  const segment = stopped.state.segments.find(
    (s) => s.activity.task_id === task.id,
  )!;
  expect(segment.end).toBe(due);
  expect(stopped.state.tasks.find((t) => t.id === task.id)!.status).toBe(
    "open",
  );
  expect(
    stopped.state.audit.filter((a) => a.kind === "task_auto_stopped"),
  ).toHaveLength(1);
  await page.reload();
  await sidebar
    .getByLabel("Find a task", { exact: true })
    .fill("Deadline-controlled work");
  await sidebar
    .getByRole("button", { name: "Deadline-controlled work", exact: true })
    .click();
  await sidebar
    .getByRole("button", {
      name: "Resume Deadline-controlled work",
      exact: true,
    })
    .click();
  await expect(page.getByRole("status")).toContainText(
    "auto-stop deadline has passed",
  );
  await page
    .getByRole("complementary", { name: "Task inspector", exact: true })
    .getByRole("button", { name: "Edit task", exact: true })
    .click();
  await page.getByLabel("Task type", { exact: true }).selectOption("manual");
  await page
    .getByLabel("Reason for this change", { exact: true })
    .fill("Allow manual overtime after review");
  await page
    .getByRole("button", { name: "Save revision", exact: true })
    .click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  expect(
    (await get()).state.tasks.find((t) => t.id === task.id)!.timer_mode,
  ).toBe("manual");
  await sidebar
    .getByRole("button", {
      name: "Resume Deadline-controlled work",
      exact: true,
    })
    .click();
  await expect(page.locator(".active-bar")).toContainText(
    "Deadline-controlled work",
  );
  await sidebar
    .getByRole("button", { name: "Stop Deadline-controlled work", exact: true })
    .click();
  await expect(page.locator(".active-bar")).toHaveCount(0);
});

test("the sidebar keeps project filters flat and history collapsible", async ({
  page,
}, testInfo) => {
  await page.emulateMedia({ colorScheme: "dark" });
  const date = localDate(Date.now(), "UTC");
  const next = localDate(Date.now() + 86_400_000, "UTC");
  const request = async (body: Request): Promise<Reply> => {
    const response = await page.request.post("/__openwork", { data: body });
    const reply: Reply = await response.json();
    expect(reply.error).toBeNull();
    return reply;
  };
  const get = async () => (await request({ kind: "snapshot", date })).snapshot!;
  const execute = async (
    action: Extract<Request, { kind: "execute" }>["action"],
  ) =>
    request({
      kind: "execute",
      operation: randomUUID(),
      expected: (await get()).state.meta.version,
      action,
    });
  await execute({ kind: "stop" });
  await execute({
    kind: "save_calendar",
    calendar: {
      ...(await get()).state.meta.calendar,
      accepted: true,
      timezone: "UTC",
      workdays: [1, 2, 3, 4, 5, 6, 7],
      start_minute: 0,
      end_minute: 1440,
      break_start: 0,
      break_end: 0,
      holidays: [],
    },
  });
  for (const name of ["Sidebar controls", "Sidebar secondary"])
    await execute({ kind: "create_project", name, color: "#648ed6" });
  const primary = (await get()).state.projects.find(
    (p) => p.name === "Sidebar controls",
  )!;
  const secondary = (await get()).state.projects.find(
    (p) => p.name === "Sidebar secondary",
  )!;
  const create = async (
    title: string,
    project_id = primary.id,
    day?: string,
  ) => {
    const start = day
      ? Number(
          (await request({ kind: "local_instant", value: `${day}T23:00` }))
            .output,
        )
      : null;
    await execute({
      kind: "create_task",
      project_id,
      title,
      estimate_seconds: 600,
      deadline: null,
      planned_start: start ?? undefined,
      priority: "normal",
      auto_start: false,
    });
    return (await get()).state.tasks.find((t) => t.title === title)!;
  };
  const scheduled = await create("Sidebar planned work", primary.id, date);
  await create("Sidebar future work", primary.id, next);
  const backlog = await create("Sidebar backlog");
  await create("Sidebar second project work", secondary.id, next);
  const finished = await create("Sidebar finished work", primary.id, next);
  const finishedBacklog = await create("Sidebar finished backlog");
  for (const task of [finished, finishedBacklog])
    await execute({
      kind: "update_task",
      id: task.id,
      status: "done",
      reason: "Completed sidebar fixture",
    });
  const before = (await get()).state;
  await page.addInitScript((id) => {
    const key = "open-work.ui.sidebar.open-project";
    if (!localStorage.getItem(key))
      localStorage.setItem(key, JSON.stringify(`active.${id}`));
  }, primary.id);
  await page.goto("/");
  await page.getByLabel("Timeline date", { exact: true }).fill(date);
  const sidebar = page.getByRole("complementary", {
    name: "Workspace navigation",
    exact: true,
  });
  const active = sidebar.getByRole("region", {
    name: "Sidebar controls project",
    exact: true,
  });
  const other = sidebar.getByRole("region", {
    name: "Sidebar secondary project",
    exact: true,
  });
  const settledRoot = sidebar.getByRole("region", {
    name: "Settled tasks",
    exact: true,
  });
  const settled = sidebar.getByRole("region", {
    name: "Settled Sidebar controls project",
    exact: true,
  });
  const projects = sidebar.locator(".project-tree");
  await expect(active.getByRole("button")).toHaveCount(2);
  await expect(other.getByRole("button")).toHaveCount(2);
  await expect(active.locator("small")).toHaveText("3");
  await expect(other.locator("small")).toHaveText("1");
  await expect(projects.locator("[aria-controls], [data-task-id]")).toHaveCount(
    0,
  );
  const settledToggle = settledRoot.getByRole("button", {
    name: "Settled",
    exact: true,
  });
  const expanded = () =>
    sidebar.locator(
      '.project-disclosure > .sidebar-disclosure-header button[aria-expanded="true"]',
    );
  await expect(settledToggle).toHaveAttribute("aria-expanded", "false");
  await expect(expanded()).toHaveCount(0);
  await test.step("project filters stay on the current view and follow navigation", async () => {
    const list = page.getByRole("region", { name: "Task list", exact: true });
    const primaryButton = active.getByRole("button", {
      name: "Show Sidebar controls tasks",
    });
    const secondaryButton = other.getByRole("button", {
      name: "Show Sidebar secondary tasks",
    });
    const remove = (name: string) =>
      page.getByRole("button", { name: `Remove ${name} filter`, exact: true });
    const search = sidebar.getByLabel("Find a task", { exact: true });

    const board = page.getByRole("region", { name: "Tasks by day" });
    const todayButton = sidebar.getByRole("button", {
      name: "Day plan",
      exact: true,
    });
    const tasksButton = sidebar.getByRole("button", {
      name: "Tasks",
      exact: true,
    });
    const timelineDate = page.getByLabel("Timeline date", { exact: true });
    await expect(board.getByText("Sidebar second project work")).toBeVisible();
    await active.getByText(primary.name, { exact: true }).click();
    await expect(primaryButton).toHaveAttribute("aria-pressed", "true");
    await expect(expanded()).toHaveCount(0);
    await expect(remove(primary.name)).toHaveText(primary.name);
    await expect(todayButton).toHaveAttribute("aria-current", "page");
    await expect(timelineDate).toHaveValue(date);
    await expect(list).toHaveCount(0);
    await expect(board.getByText("Sidebar future work")).toBeVisible();
    await expect(board.getByText(backlog.title)).toBeVisible();
    await expect(board.getByText("Sidebar second project work")).toHaveCount(0);
    await page.screenshot({
      path: testInfo.outputPath("day-project-filter.png"),
      animations: "disabled",
    });

    await timelineDate.fill(next);
    const plans = page.locator(".time-lane.planned");
    await expect(plans).toContainText("Sidebar future work");
    await expect(plans).not.toContainText("Sidebar second project work");
    await secondaryButton.click();
    await expect(timelineDate).toHaveValue(next);
    await expect(board.getByText(backlog.title)).toHaveCount(0);
    await expect(plans).toContainText("Sidebar second project work");
    await expect(plans).not.toContainText("Sidebar future work");
    await page.getByRole("button", { name: "Week", exact: true }).click();
    await expect(page.locator(".week-grid")).toContainText(
      "Sidebar second project work",
    );
    await expect(page.locator(".week-grid")).not.toContainText(
      "Sidebar future work",
    );
    await primaryButton.click();
    await expect(page.locator(".week-grid")).toContainText(
      "Sidebar future work",
    );
    await expect(page.locator(".week-grid")).not.toContainText(
      "Sidebar second project work",
    );
    await page.getByRole("button", { name: "Day", exact: true }).click();
    await timelineDate.fill(date);
    await tasksButton.click();
    await expect(tasksButton).toHaveAttribute("aria-current", "page");
    await expect(remove(primary.name)).toBeVisible();
    await expect(list.locator("tbody tr")).toHaveCount(5);
    await expect(list.getByText(backlog.title)).toBeVisible();
    await expect(list.getByText(finished.title)).toBeVisible();
    await expect(list.getByText("Sidebar second project work")).toHaveCount(0);
    await page.screenshot({ path: testInfo.outputPath("project-filter.png") });

    await search.fill("Sidebar");
    await secondaryButton.press("Enter");
    await expect(primaryButton).toHaveAttribute("aria-pressed", "false");
    await expect(remove(primary.name)).toHaveCount(0);
    await expect(list.locator("tbody tr")).toHaveCount(1);
    await expect(list.getByText("Sidebar second project work")).toBeVisible();
    await expect(expanded()).toHaveCount(0);
    await todayButton.click();
    await expect(remove(secondary.name)).toBeVisible();
    await expect(board.getByText("Sidebar second project work")).toBeVisible();
    await expect(board.getByText("Sidebar future work")).toHaveCount(0);
    await board.getByRole("button", { name: "Add task for Tomorrow" }).click();
    await expect(
      page.getByRole("dialog").getByLabel("Project", { exact: true }),
    ).toHaveValue(secondary.id);
    await page.keyboard.press("Escape");
    await page.setViewportSize({ width: 1000, height: 700 });
    await page.getByRole("button", { name: "Switch to light mode" }).click();
    await expect(remove(secondary.name)).toBeInViewport();
    await page.screenshot({
      animations: "disabled",
      path: testInfo.outputPath("day-project-filter-light.png"),
    });
    await page.setViewportSize({ width: 480, height: 700 });
    await page.getByRole("button", { name: "Show timeline" }).click();
    await expect(remove(secondary.name)).toBeInViewport();
    await remove(secondary.name).click();
    await page.getByRole("button", { name: "Show tasks" }).click();
    await expect(board.getByText("Sidebar future work")).toBeVisible();
    await page.setViewportSize({ width: 1000, height: 700 });
    await secondaryButton.click();
    await tasksButton.click();
    await page.screenshot({
      animations: "disabled",
      path: testInfo.outputPath("project-filter-light.png"),
    });
    await page.getByRole("button", { name: "Switch to dark mode" }).click();
    await page.setViewportSize({ width: 1440, height: 1000 });
    await search.fill(backlog.title);
    await expect(list.getByText("No matching tasks")).toBeVisible();
    await remove(secondary.name).click();
    await expect(search).toHaveValue(backlog.title);
    await expect(list.getByText(backlog.title)).toBeVisible();
    await search.fill("");
    await primaryButton.click();
    await primaryButton.click();
    await expect(remove(primary.name)).toHaveCount(0);
    await expect(list.getByText("Sidebar second project work")).toBeVisible();
    await sidebar
      .getByRole("button", { name: "Day plan", exact: true })
      .click();
  });
  await test.step("project menus and task search do not expand projects", async () => {
    const menu = active.getByRole("button", {
      name: "Project actions for Sidebar controls",
    });
    await menu.press("ArrowDown");
    await expect(
      page.getByRole("menuitem", { name: "Edit project & working hours" }),
    ).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(menu).toBeFocused();
    await searchSidebar(page, backlog.title);
    const results = sidebar.getByRole("region", { name: "Matching tasks" });
    await expect(
      results.getByRole("button", { name: backlog.title, exact: true }),
    ).toBeVisible();
    await expect(
      projects.locator("[aria-controls], [data-task-id]"),
    ).toHaveCount(0);
    await searchSidebar(page, "");
    await expect(results).toHaveCount(0);
    await page.reload();
    await page.getByLabel("Timeline date", { exact: true }).fill(date);
    await expect(active.getByRole("button")).toHaveCount(2);
  });
  await settledToggle.click();
  const settledProject = settled.getByRole("button", {
    name: "Sidebar controls project",
    exact: true,
  });
  await expect(settledProject).toHaveAttribute("aria-expanded", "false");
  await settledProject.click();
  await expect(expanded()).toHaveCount(1);
  await expect(
    settled.getByRole("button", { name: finished.title, exact: true }),
  ).toBeVisible();
  await settled
    .getByRole("button", { name: "Unscheduled", exact: true })
    .click();
  await settled
    .getByRole("button", { name: finishedBacklog.title, exact: true })
    .click();
  await expect(
    page
      .getByRole("complementary", { name: "Task inspector", exact: true })
      .getByRole("heading", { name: finishedBacklog.title, exact: true }),
  ).toBeVisible();
  await settledToggle.click();
  await page.reload();
  await expect(settledToggle).toHaveAttribute("aria-expanded", "false");
  await settledToggle.click();
  await expect(settledProject).toHaveAttribute("aria-expanded", "true");
  await settledToggle.click();
  await page.getByLabel("Timeline date", { exact: true }).fill(next);
  const unsettledRoot = sidebar.getByRole("region", {
    name: "Unsettled tasks",
    exact: true,
  });
  const unsettledToggle = unsettledRoot.getByRole("button", {
    name: "Unsettled",
    exact: true,
  });
  const unsettled = sidebar.getByRole("region", {
    name: "Unsettled Sidebar controls project",
    exact: true,
  });
  await expect(unsettledToggle).toHaveAttribute("aria-expanded", "false");
  await unsettledToggle.click();
  await unsettled
    .getByRole("button", { name: "Sidebar controls project", exact: true })
    .click();
  await expect(
    unsettled.getByRole("button", { name: scheduled.title, exact: true }),
  ).toBeVisible();
  await expect(unsettled.getByRole("heading").first()).toContainText(
    new Intl.DateTimeFormat("en-US", {
      month: "short",
      timeZone: "UTC",
    }).format(new Date(`${date}T12:00:00Z`)),
  );
  await expect(
    unsettled.getByRole("button", { name: "Unscheduled", exact: true }),
  ).toHaveAttribute("aria-expanded", "false");
  await unsettledToggle.click();
  await settledToggle.click();
  await settledProject.click();
  await settledToggle.click();
  const search = sidebar.getByLabel("Find a task", { exact: true });
  await search.fill(backlog.title);
  await expect(unsettledToggle).toHaveAttribute("aria-expanded", "true");
  await expect(
    unsettled.getByRole("button", { name: backlog.title, exact: true }),
  ).toBeVisible();
  await expect(expanded()).toHaveCount(1);
  await search.fill("");
  await expect(unsettledToggle).toHaveAttribute("aria-expanded", "false");
  await expect(settledToggle).toHaveAttribute("aria-expanded", "false");
  await settledToggle.click();
  await expect(settledProject).toHaveAttribute("aria-expanded", "true");
  await settledToggle.click();
  await expect(active.locator("small")).toHaveText("1");
  await expect(projects.locator("[aria-controls], [data-task-id]")).toHaveCount(
    0,
  );
  await page.screenshot({
    path: testInfo.outputPath("open-work-sidebar-bottom.png"),
  });
  await page.setViewportSize({ width: 1000, height: 700 });
  const historyBox = (await sidebar.locator(".sidebar-history").boundingBox())!;
  const toolsBox = (await sidebar
    .getByRole("navigation", { name: "Workspace tools" })
    .boundingBox())!;
  const sideBox = (await sidebar.boundingBox())!;
  expect(historyBox.y).toBeGreaterThan(sideBox.y + sideBox.height * 0.6);
  expect(historyBox.y + historyBox.height).toBeLessThanOrEqual(toolsBox.y);
  expect(toolsBox.y - historyBox.y - historyBox.height).toBeLessThanOrEqual(12);
  await page.screenshot({
    path: testInfo.outputPath("open-work-sidebar-bottom-compact.png"),
  });
  await unsettledToggle.click();
  await unsettled
    .getByRole("button", { name: "Sidebar controls project", exact: true })
    .click();
  await unsettled
    .getByRole("button", { name: "Unscheduled", exact: true })
    .click();
  await expect(
    unsettled.getByRole("button", { name: backlog.title, exact: true }),
  ).toBeVisible();
  await unsettled
    .getByRole("button", { name: backlog.title, exact: true })
    .scrollIntoViewIfNeeded();
  await expect(settledToggle).toBeInViewport();
  expect(
    (await sidebar.locator(".project-tree").boundingBox())!.height,
  ).toBeGreaterThanOrEqual(56);
  await expect(
    sidebar.getByRole("button", { name: "Settings", exact: true }),
  ).toBeInViewport();
  await expect(expanded()).toHaveCount(1);
  await page.screenshot({
    path: testInfo.outputPath("open-work-sidebar-bottom-expanded.png"),
  });
  await test.step("project filters apply before the first 100 results", async () => {
    // Simulate a long backlog without writing extra tasks to the workday fixture.
    await page.route("**/__openwork", async (route) => {
      if (route.request().postDataJSON().kind !== "snapshot")
        return route.continue();
      const response = await route.fetch();
      const reply: Reply = await response.json();
      reply.snapshot!.state.tasks.unshift(
        ...Array.from({ length: 100 }, (_, i) => ({
          ...backlog,
          id: `extra-${i}`,
          title: `Extra work ${i}`,
        })),
      );
      await route.fulfill({ response, json: reply });
    });
    await page.reload();
    const list = page.getByRole("region", { name: "Task list", exact: true });
    await active.getByText(primary.name, { exact: true }).click();
    await sidebar.getByRole("button", { name: "Tasks", exact: true }).click();
    await expect(list.locator("tbody tr")).toHaveCount(100);
    await list.getByRole("button", { name: "Show more · 5 remaining" }).click();
    await expect(list.locator("tbody tr")).toHaveCount(105);
    await expect(list.getByText(backlog.title)).toBeVisible();
    await search.fill("work");
    await other.getByText(secondary.name, { exact: true }).click();
    await expect(list.locator("tbody tr")).toHaveCount(1);
    await expect(list.getByText("Sidebar second project work")).toBeVisible();
  });
  const after = (await get()).state;
  expect(after.meta.version).toBe(before.meta.version);
  expect(after.tasks).toEqual(before.tasks);
  expect(after.meta.plan).toEqual(before.meta.plan);
  expect(after.segments).toEqual(before.segments);
  expect(after.audit).toEqual(before.audit);
});

test("new tasks reserve their start automatically and sidebar menus preserve work history", async ({
  page,
}, testInfo) => {
  await page.goto("/");
  const request = async (body: Request): Promise<Reply> => {
    const response = await page.request.post("/__openwork", { data: body });
    const reply: Reply = await response.json();
    expect(reply.error).toBeNull();
    return reply;
  };
  let date = new Date().toISOString().slice(0, 10);
  const get = async () => (await request({ kind: "snapshot", date })).snapshot!;
  const execute = async (
    action: Extract<Request, { kind: "execute" }>["action"],
  ) =>
    request({
      kind: "execute",
      operation: randomUUID(),
      expected: (await get()).state.meta.version,
      action,
    });
  await execute({ kind: "stop" });
  await execute({
    kind: "save_calendar",
    calendar: {
      ...(await get()).state.meta.calendar,
      timezone: "UTC",
      start_minute: 0,
      end_minute: 1440,
      break_start: 0,
      break_end: 0,
      workdays: [1, 2, 3, 4, 5, 6, 7],
      holidays: [],
    },
  });
  await execute({
    kind: "create_project",
    name: "Daily planning",
    color: "#648ed6",
  });
  let snapshot = await get();
  const project = snapshot.state.projects.find(
    (p) => p.name === "Daily planning",
  )!;
  date = localDate(snapshot.now, "UTC");
  const chosenStart = Math.ceil((snapshot.now + 600_000) / 60_000) * 60_000;
  const beforeSegments = snapshot.state.segments;
  await page.reload();
  await page.getByLabel("Timeline date", { exact: true }).fill(date);
  const create = async (title: string) => {
    await page
      .locator(".window-chrome")
      .getByRole("button", { name: "New task", exact: true })
      .click();
    await page.getByLabel("Task name", { exact: true }).fill(title);
    await page.getByLabel("Project", { exact: true }).selectOption(project.id);
    await page
      .getByLabel("Remaining effort · minutes", { exact: true })
      .fill("10");
    await expect(
      page.getByLabel("Schedule automatically", { exact: true }),
    ).toBeChecked();
    await taskDateTime(page, "Start").fill(localInput(chosenStart, "UTC"));
    await taskDateTime(page, "Due").fill(
      localInput(chosenStart + 600_000, "UTC"),
    );
    await page
      .getByRole("button", { name: "Create task", exact: true })
      .click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    return (await get()).state.tasks.find((t) => t.title === title)!;
  };
  const task = await create("Today's automatic reservation");
  const first = (await get()).state.meta.plan.find(
    (b) => b.task_id === task.id,
  )!;
  expect(first.start).toBeGreaterThanOrEqual(chosenStart);
  await create("Today's second reservation");
  snapshot = await get();
  expect(snapshot.active).toBeNull();
  expect(snapshot.state.segments).toEqual(beforeSegments);
  expect(snapshot.state.meta.plan.find((b) => b.task_id === task.id)).toEqual(
    first,
  );
  const sidebar = page.getByRole("complementary", {
    name: "Workspace navigation",
    exact: true,
  });
  await sidebar.getByLabel("Find a task", { exact: true }).fill("Today's");
  const actionsButton = sidebar.getByRole("button", {
    name: `Task actions for ${task.title}`,
    exact: true,
  });
  await actionsButton.press("ArrowDown");
  const menu = page.getByRole("menu", {
    name: `Actions for ${task.title}`,
    exact: true,
  });
  await expect(
    menu.getByRole("menuitem", { name: "Edit task…", exact: true }),
  ).toBeFocused();
  await menu.press("Escape");
  await expect(actionsButton).toBeFocused();
  await actionsButton.click();
  await menu.getByRole("menuitemradio", { name: "High", exact: true }).click();
  await expect
    .poll(
      async () =>
        (await get()).state.tasks.find((t) => t.id === task.id)!.priority,
    )
    .toBe("high");
  await actionsButton.click();
  await menu
    .getByRole("menuitemradio", { name: "In progress", exact: true })
    .click();
  await expect
    .poll(
      async () =>
        (await get()).state.tasks.find((t) => t.id === task.id)!.status,
    )
    .toBe("in_progress");
  expect((await get()).active).toBeNull();
  await page
    .locator(".time-lane.planned")
    .getByRole("button", { name: /^Today's automatic reservation, planned/ })
    .scrollIntoViewIfNeeded();
  await actionsButton.click();
  await page.screenshot({
    path: testInfo.outputPath("open-work-task-menu.png"),
  });
  await page.setViewportSize({ width: 1000, height: 700 });
  await actionsButton.click(); // Resizing dismisses a positioned menu.
  await expect(menu).toBeVisible();
  await page.screenshot({
    path: testInfo.outputPath("open-work-task-menu-compact.png"),
  });
  await menu.press("Escape");
  await page.setViewportSize({ width: 1440, height: 1000 });
  await sidebar
    .getByRole("button", { name: `Start ${task.title}`, exact: true })
    .click();
  await expect(
    sidebar.getByRole("button", { name: `Stop ${task.title}`, exact: true }),
  ).toBeVisible();
  await actionsButton.click();
  await menu
    .getByRole("menuitem", { name: "Settle task", exact: true })
    .click();
  await expect
    .poll(
      async () =>
        (await get()).state.tasks.find((t) => t.id === task.id)!.status,
    )
    .toBe("done");
  snapshot = await get();
  expect(snapshot.active).toBeNull();
  expect(
    snapshot.state.tasks.find((t) => t.id === task.id)!.settled_at,
  ).not.toBeNull();
  const records = snapshot.state.segments.filter(
    (s) => s.activity.task_id === task.id,
  );
  expect(records).toHaveLength(1);
  expect(records[0].end).not.toBeNull();
  const settled = sidebar.getByRole("region", {
    name: "Settled tasks",
    exact: true,
  });
  await openHistoryProject(page, project.name, "settled");
  await expect(
    settled.getByRole("button", { name: task.title, exact: true }),
  ).toBeVisible();
  const tomorrow = localDate(chosenStart + 86_400_000, "UTC");
  await page.getByLabel("Timeline date", { exact: true }).fill(tomorrow);
  const unsettled = sidebar.getByRole("region", {
    name: "Unsettled tasks",
    exact: true,
  });
  await openHistoryProject(page, project.name, "unsettled");
  await expect(
    unsettled.getByRole("button", {
      name: "Today's second reservation",
      exact: true,
    }),
  ).toBeVisible();
  await expect(unsettled.getByRole("heading", { level: 3 })).toContainText(
    new Intl.DateTimeFormat("en-US", {
      month: "short",
      timeZone: "UTC",
    }).format(chosenStart),
  );
  await openHistoryProject(page, project.name, "settled");
  await actionsButton.click();
  await menu
    .getByRole("menuitem", { name: "Delete task…", exact: true })
    .click();
  await page.getByRole("button", { name: "Close dialog", exact: true }).click();
  expect(
    (await get()).state.tasks.find((t) => t.id === task.id)!.deleted_at,
  ).toBeNull();
  await actionsButton.click();
  await menu
    .getByRole("menuitem", { name: "Delete task…", exact: true })
    .click();
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Delete task", exact: true })
    .click();
  await expect(actionsButton).toHaveCount(0);
  snapshot = await get();
  expect(
    snapshot.state.tasks.find((t) => t.id === task.id)!.deleted_at,
  ).not.toBeNull();
  expect(
    snapshot.state.segments.filter((s) => s.activity.task_id === task.id),
  ).toEqual(records);
  await page.screenshot({
    path: testInfo.outputPath("open-work-unsettled.png"),
  });
});

test("new-task defaults auto-start tracking and retain an explicit manual choice", async ({
  page,
}, testInfo) => {
  await page.goto("/");
  let date = localDate(Date.now(), "UTC");
  const request = async (body: Request): Promise<Reply> => {
    const response = await page.request.post("/__openwork", { data: body });
    const reply: Reply = await response.json();
    expect(reply.error).toBeNull();
    return reply;
  };
  const get = async () => (await request({ kind: "snapshot", date })).snapshot!;
  const execute = async (
    action: Extract<Request, { kind: "execute" }>["action"],
  ) =>
    request({
      kind: "execute",
      operation: randomUUID(),
      expected: (await get()).state.meta.version,
      action,
    });
  await execute({ kind: "stop" });
  // Clear reservations in this private test workspace, never the native profile.
  for (const task of (await get()).state.tasks.filter(
    (t) => !t.deleted_at && t.status !== "done",
  )) {
    await execute({
      kind: "update_task",
      id: task.id,
      status: "done",
      reason: "Close earlier browser fixture",
    });
  }
  for (const event of (await get()).state.events.filter((e) => !e.archived)) {
    await execute({
      kind: "save_event",
      ...event,
      archived: true,
      reason: "Release fixture event",
    });
  }
  for (const entry of (await get()).state.breaks.filter((b) => !b.archived)) {
    const edit = {
      kind: "break",
      entry: { ...entry, archived: true },
    } as const;
    const preview = (await request({ kind: "preview_timeline", edit }))
      .preview!;
    await execute({
      kind: "apply_timeline",
      edit,
      anchor: preview.anchor,
      extend_deadlines: [],
      reason: "Release fixture break",
    });
  }
  await execute({
    kind: "save_calendar",
    calendar: {
      ...(await get()).state.meta.calendar,
      timezone: "UTC",
      workdays: [1, 2, 3, 4, 5, 6, 7],
      start_minute: 0,
      end_minute: 1440,
      break_start: 0,
      break_end: 0,
      holidays: [],
    },
  });
  if (!(await get()).state.projects.length)
    await execute({
      kind: "create_project",
      name: "Auto-start fixture",
      color: "#648ed6",
    });
  await page.reload();
  await page.getByLabel("Timeline date", { exact: true }).fill(date);
  await page
    .locator(".window-chrome")
    .getByRole("button", { name: "New task", exact: true })
    .click();
  const dialog = page.getByRole("dialog");
  await expect(
    dialog.getByLabel("Schedule automatically", { exact: true }),
  ).toBeChecked();
  await expect(
    dialog.getByLabel("Auto-start timer", { exact: true }),
  ).toBeChecked();
  await expect(dialog.getByLabel("Task type", { exact: true })).toHaveValue(
    "planned",
  );
  await expect(taskDateTime(dialog, "Due").date).not.toHaveAttribute(
    "required",
    "",
  );
  await dialog
    .getByLabel("Task name", { exact: true })
    .fill("Automatic start from the task form");
  const description =
    "Check GST totals against the invoice ledger.\nRecord any mismatches.";
  await dialog
    .getByRole("textbox", { name: "Description", exact: true })
    .fill(description);
  const at = (await get()).now;
  date = localDate(at, "UTC");
  await taskDateTime(dialog, "Start").fill(localInput(at, "UTC"));
  await taskDateTime(dialog, "Due").fill(localInput(at + 600_000, "UTC"));
  await page.screenshot({
    path: testInfo.outputPath("open-work-auto-start-defaults.png"),
  });
  await dialog
    .getByRole("button", { name: "Create task", exact: true })
    .click();
  await expect(dialog).toHaveCount(0);
  const task = (await get()).state.tasks.find(
    (t) => t.title === "Automatic start from the task form",
  )!;
  expect(task.auto_start).toBe(true);
  expect(task.description).toBe(description);
  expect(task.timer_mode).toBe("planned");
  await expect
    .poll(async () => (await get()).active?.activity.task_id)
    .toBe(task.id);
  const started = (await get()).active!;
  expect(started.start).toBeGreaterThanOrEqual(task.created_at);
  const sidebar = page.getByRole("complementary", {
    name: "Workspace navigation",
    exact: true,
  });
  await sidebar.getByLabel("Find a task", { exact: true }).fill(task.title);
  await sidebar
    .getByRole("button", { name: `Stop ${task.title}`, exact: true })
    .click();
  await expect.poll(async () => (await get()).active).toBeNull();
  const stopped = (await get()).state.segments.filter(
    (s) => s.activity.task_id === task.id,
  );
  expect(stopped).toHaveLength(1);
  await page.reload();
  expect((await get()).active).toBeNull();
  await sidebar.getByLabel("Find a task", { exact: true }).fill(task.title);
  await sidebar.getByRole("button", { name: task.title, exact: true }).click();
  const inspector = page.getByRole("complementary", {
    name: "Task inspector",
    exact: true,
  });
  await expect(inspector).toContainText(description);
  await inspector
    .getByRole("button", { name: "Edit task", exact: true })
    .click();
  await expect(
    dialog.getByRole("textbox", { name: "Description", exact: true }),
  ).toHaveValue(description);
  const revisedDescription = "Checked totals. Review GST rounding next.";
  await dialog
    .getByRole("textbox", { name: "Description", exact: true })
    .fill(revisedDescription);
  await dialog.getByLabel("Auto-start timer", { exact: true }).uncheck();
  await dialog.getByLabel("Task type", { exact: true }).selectOption("manual");
  await dialog
    .getByLabel("Reason for this change", { exact: true })
    .fill("Use manual tracking for this task");
  await dialog
    .getByRole("button", { name: "Save revision", exact: true })
    .click();
  await expect(dialog).toHaveCount(0);
  expect(
    (await get()).state.tasks.find((t) => t.id === task.id)!.auto_start,
  ).toBe(false);
  expect(
    (await get()).state.tasks.find((t) => t.id === task.id)!.timer_mode,
  ).toBe("manual");
  expect(
    (await get()).state.segments.filter((s) => s.activity.task_id === task.id),
  ).toEqual(stopped);
  await expect(inspector).toContainText(revisedDescription);
  await inspector
    .getByRole("button", { name: "Edit task", exact: true })
    .click();
  await dialog
    .getByRole("textbox", { name: "Description", exact: true })
    .fill("");
  await dialog
    .getByLabel("Reason for this change", { exact: true })
    .fill("Clear the description");
  await dialog
    .getByRole("button", { name: "Save revision", exact: true })
    .click();
  await expect(dialog).toHaveCount(0);
  await expect(inspector).not.toContainText(revisedDescription);
  expect(
    (await get()).state.tasks.find((t) => t.id === task.id)!.description,
  ).toBe("");
  await page
    .locator(".window-chrome")
    .getByRole("button", { name: "New task", exact: true })
    .click();
  await expect(dialog.getByLabel("Task type", { exact: true })).toHaveValue(
    "planned",
  );
  await expect(
    dialog.getByLabel("Auto-start timer", { exact: true }),
  ).toBeChecked();
  await dialog.getByLabel("Schedule automatically", { exact: true }).uncheck();
  await expect(
    dialog.getByLabel("Auto-start timer", { exact: true }),
  ).toBeDisabled();
  await expect(
    dialog.getByLabel("Auto-start timer", { exact: true }),
  ).not.toBeChecked();
  await dialog
    .getByRole("button", { name: "Close dialog", exact: true })
    .click();
});

test("task due time and remaining effort stay linked without rewriting history before save", async ({
  page,
}, testInfo) => {
  await page.goto("/");
  const date = localDate(Date.now() + 3 * 86_400_000, "Asia/Kolkata");
  const tomorrow = localDate(Date.now() + 4 * 86_400_000, "Asia/Kolkata");
  const request = async (body: Request): Promise<Reply> => {
    const response = await page.request.post("/__openwork", { data: body });
    const reply: Reply = await response.json();
    expect(reply.error).toBeNull();
    return reply;
  };
  const get = async () => (await request({ kind: "snapshot", date })).snapshot!;
  const execute = async (
    action: Extract<Request, { kind: "execute" }>["action"],
  ) =>
    request({
      kind: "execute",
      operation: randomUUID(),
      expected: (await get()).state.meta.version,
      action,
    });
  await execute({ kind: "stop" });
  await execute({
    kind: "save_calendar",
    calendar: {
      ...(await get()).state.meta.calendar,
      accepted: true,
      timezone: "Asia/Kolkata",
      start_minute: 0,
      end_minute: 1440,
      workdays: [1, 2, 3, 4, 5, 6, 7],
      break_start: 0,
      break_end: 0,
      holidays: [],
    },
  });
  await execute({
    kind: "create_project",
    name: "Task timing fixture",
    color: "#648ed6",
  });
  const project = (await get()).state.projects.find(
    (p) => p.name === "Task timing fixture",
  )!;
  await page.reload();
  await page.getByLabel("Timeline date", { exact: true }).fill(date);
  await page
    .locator(".window-chrome")
    .getByRole("button", { name: "New task", exact: true })
    .click();
  const dialog = page.getByRole("dialog");
  const start = taskDateTime(dialog, "Start");
  const minutes = dialog.getByLabel("Remaining effort · minutes", {
    exact: true,
  });
  const deadline = taskDateTime(dialog, "Due");
  const save = dialog.getByRole("button", { name: "Create task", exact: true });
  await deadline.expectValue(`${date}T01:00`);
  const warn = dialog.getByRole("checkbox", { name: "Warn if overdue" });
  await expect(warn).not.toBeChecked();
  await dialog
    .getByLabel("Task name", { exact: true })
    .fill("Linked task timing");
  await dialog.getByLabel("Project", { exact: true }).selectOption(project.id);
  await start.fill(`${date}T17:20`);
  await minutes.fill("60");
  await deadline.expectValue(`${date}T18:20`);
  await deadline.fill(`${date}T18:00`);
  await expect(minutes).toHaveValue("40");
  await start.fill(`${date}T23:40`);
  await deadline.expectValue(`${tomorrow}T00:20`);
  await deadline.fill(`${tomorrow}T00:40`);
  await expect(minutes).toHaveValue("60");
  await start.fill(`${date}T11:00`);
  await deadline.expectValue(`${date}T12:00`);
  const before = await get();
  await deadline.fill(`${date}T10:59`);
  await expect(dialog.getByRole("alert")).toContainText(
    "Due by must be at or after",
  );
  await expect(save).toBeDisabled();
  expect((await get()).state).toEqual(before.state);
  await deadline.fill(`${date}T12:00`);
  await expect(dialog.getByRole("alert")).toHaveCount(0);
  await minutes.fill("");
  await expect(save).toBeDisabled();
  await minutes.fill("30");
  await deadline.expectValue(`${date}T11:30`);

  // Delay an older response until after the latest edit has already completed.
  let releaseOld!: () => void;
  let sawOld!: () => void;
  let deliveredOld!: () => void;
  const oldGate = new Promise<void>((resolve) => {
    releaseOld = resolve;
  });
  const intercepted = new Promise<void>((resolve) => {
    sawOld = resolve;
  });
  const delivered = new Promise<void>((resolve) => {
    deliveredOld = resolve;
  });
  await page.route("**/__openwork", async (route) => {
    const body = route.request().postDataJSON() as Request;
    if (
      body.kind === "task_timing" &&
      body.change.kind === "effort" &&
      body.change.seconds === 2700
    ) {
      const response = await route.fetch();
      sawOld();
      await oldGate;
      await route.fulfill({ response });
      deliveredOld();
    } else await route.continue();
  });
  try {
    await minutes.fill("45");
    await intercepted;
    await expect(save).toBeDisabled();
    await minutes.fill("30");
    await expect(save).toBeEnabled();
    releaseOld();
    await delivered;
    await deadline.expectValue(`${date}T11:30`);
  } finally {
    releaseOld();
  }
  await page.unroute("**/__openwork");
  const dueBox = (await deadline.date.boundingBox())!;
  const effortBox = (await minutes.boundingBox())!;
  expect(Math.abs(dueBox.y - effortBox.y)).toBeLessThan(2);
  expect(dueBox.x + dueBox.width).toBeLessThan(effortBox.x);
  await page.screenshot({
    path: testInfo.outputPath("open-work-linked-task-timing.png"),
  });
  await save.click();
  await expect(dialog).toHaveCount(0);
  let snapshot = await get();
  const task = snapshot.state.tasks.find(
    (t) => t.title === "Linked task timing",
  )!;
  const firstDue = Number(
    (await request({ kind: "local_instant", value: `${date}T11:30` })).output,
  );
  expect(task.estimate_seconds).toBe(1800);
  expect(task.deadline).toBe(firstDue);
  expect(task.warn_if_overdue).toBe(false);
  expect(task.original_deadline).toBe(firstDue);
  const originalSegments = snapshot.state.segments;
  const sidebar = page.getByRole("complementary", {
    name: "Workspace navigation",
    exact: true,
  });
  const inspector = page.getByRole("complementary", {
    name: "Task inspector",
    exact: true,
  });
  await sidebar.getByLabel("Find a task", { exact: true }).fill(task.title);
  await sidebar.getByRole("button", { name: task.title, exact: true }).click();
  await inspector
    .getByRole("button", { name: "Edit task", exact: true })
    .click();
  await deadline.expectValue(`${date}T11:30`);
  await expect(minutes).toHaveValue("30");
  await deadline.fill(`${date}T11:45`);
  await expect(warn).toBeChecked();
  await expect(minutes).toHaveValue("45");
  await dialog
    .getByLabel("Reason for this change", { exact: true })
    .fill("Increase the reviewed task window");
  await dialog
    .getByRole("button", { name: "Save revision", exact: true })
    .click();
  await expect(dialog).toHaveCount(0);
  snapshot = await get();
  const revised = snapshot.state.tasks.find((t) => t.id === task.id)!;
  expect(revised.estimate_seconds).toBe(2700);
  expect(revised.original_seconds).toBe(1800);
  expect(revised.original_deadline).toBe(firstDue);
  expect(revised.deadline).toBe(firstDue + 900_000);
  expect(revised.warn_if_overdue).toBe(true);
  expect(snapshot.state.segments).toEqual(originalSegments);
  expect(
    snapshot.state.audit.some(
      (a) =>
        a.kind === "task_revision" &&
        a.reason === "Increase the reviewed task window",
    ),
  ).toBe(true);
  await inspector
    .getByRole("button", { name: "Edit task", exact: true })
    .click();
  await expect(warn).toBeChecked();
  await minutes.fill("90");
  await deadline.expectValue(`${date}T12:30`);
  await expect(warn).not.toBeChecked();
  await page.setViewportSize({ width: 1000, height: 700 });
  await page.screenshot({
    path: testInfo.outputPath("open-work-linked-task-timing-minimum.png"),
  });
  await dialog
    .getByRole("button", { name: "Close dialog", exact: true })
    .click();
  expect((await get()).state).toEqual(snapshot.state);
  await inspector
    .getByRole("button", { name: "Edit task", exact: true })
    .click();
  await expect(minutes).toHaveValue("45");
  await deadline.expectValue(`${date}T11:45`);
  await dialog.getByLabel("Task type", { exact: true }).selectOption("manual");
  await dialog.getByRole("button", { name: "Clear due time" }).click();
  await expect(deadline.date).toHaveValue("");
  await expect(deadline.time).toHaveText("Choose time");
  await expect(minutes).toHaveValue("45");
  await dialog
    .getByLabel("Reason for this change", { exact: true })
    .fill("Keep this task without a deadline");
  await dialog
    .getByRole("button", { name: "Save revision", exact: true })
    .click();
  await expect(dialog).toHaveCount(0);
  const manual = (await get()).state.tasks.find((t) => t.id === task.id)!;
  expect(manual.deadline).toBeNull();
  expect(manual.warn_if_overdue).toBe(false);
  expect(manual.original_deadline).toBe(firstDue);
  expect(manual.estimate_seconds).toBe(2700);
});

test("repeated expansion and rescheduling keep continuous work in one card and preserve deliberate splits", async ({
  page,
}, testInfo) => {
  await page.goto("/");
  const date = localDate(Date.now() + 5 * 86_400_000, "UTC");
  const request = async (body: Request): Promise<Reply> => {
    const response = await page.request.post("/__openwork", { data: body });
    const reply: Reply = await response.json();
    expect(reply.error).toBeNull();
    return reply;
  };
  const get = async () => (await request({ kind: "snapshot", date })).snapshot!;
  const execute = async (
    action: Extract<Request, { kind: "execute" }>["action"],
  ) =>
    request({
      kind: "execute",
      operation: randomUUID(),
      expected: (await get()).state.meta.version,
      action,
    });
  await execute({ kind: "stop" });
  await execute({
    kind: "save_calendar",
    calendar: {
      ...(await get()).state.meta.calendar,
      accepted: true,
      timezone: "UTC",
      workdays: [1, 2, 3, 4, 5, 6, 7],
      start_minute: 0,
      end_minute: 1440,
      break_start: 0,
      break_end: 0,
      holidays: [],
    },
  });
  await execute({
    kind: "create_project",
    name: "Continuous cards",
    color: "#648ed6",
  });
  const project = (await get()).state.projects.find(
    (p) => p.name === "Continuous cards",
  )!;
  const start = Number(
    (await request({ kind: "local_instant", value: `${date}T10:00` })).output,
  );
  for (const [title, minutes, offset] of [
    ["Expand without fragments", 30, 0],
    ["Reflow without fragments", 60, 60],
  ] as const) {
    await execute({
      kind: "create_task",
      project_id: project.id,
      title,
      estimate_seconds: minutes * 60,
      deadline: null,
      priority: "normal",
      planned_start: start + offset * 60_000,
    });
  }
  const tasks = (await get()).state.tasks;
  const first = tasks.find((t) => t.title === "Expand without fragments")!;
  const second = tasks.find((t) => t.title === "Reflow without fragments")!;
  // Increasing effort leaves an underallocated reservation in this private
  // fixture; resizing another task must not turn its remainder into extra cards.
  await execute({
    kind: "edit_task",
    id: second.id,
    title: second.title,
    estimate_seconds: 5400,
    low_seconds: null,
    high_seconds: null,
    deadline: null,
    status: "open",
    reason: "Additional remaining scope",
  });
  await page.reload();
  await page.getByLabel("Timeline date", { exact: true }).fill(date);
  const sidebar = page.getByRole("complementary", {
    name: "Workspace navigation",
    exact: true,
  });
  await sidebar
    .getByLabel("Find a task", { exact: true })
    .fill("without fragments");
  const firstCard = page
    .locator(".time-lane.planned")
    .getByRole("button", { name: /^Expand without fragments, planned/ });
  const secondCards = page
    .locator(".time-lane.planned")
    .getByRole("button", { name: /^Reflow without fragments, planned/ });
  const apply = async () => {
    await applyReviewedSchedule(page);
    await expect(page.getByRole("dialog")).toHaveCount(0);
  };
  for (const pixels of [17.5, 17.5]) {
    const beforeHeight = (await firstCard.boundingBox())!.height;
    const handle = firstCard.getByRole("button", {
      name: "Resize Expand without fragments",
      exact: true,
    });
    await handle.scrollIntoViewIfNeeded();
    const rect = (await handle.boundingBox())!;
    await page.mouse.move(rect.x + rect.width / 2, rect.y + rect.height / 2);
    await page.mouse.down();
    await page.mouse.move(
      rect.x + rect.width / 2,
      rect.y + rect.height / 2 + pixels,
      { steps: 6 },
    );
    await expect
      .poll(async () => (await firstCard.boundingBox())!.height)
      .toBeGreaterThan(beforeHeight + 10);
    const draggedHeight = (await firstCard.boundingBox())!.height;
    await page.mouse.up();
    await expect(page.getByRole("dialog")).toContainText(
      "Result: 1 planned block.",
    );
    await expect(firstCard).toHaveClass(/proposal-block/);
    expect((await firstCard.boundingBox())!.height).toBeCloseTo(
      draggedHeight,
      0,
    );
    await apply();
    expect((await firstCard.boundingBox())!.height).toBeCloseTo(
      draggedHeight,
      0,
    );
    await expect(firstCard).toHaveCount(1);
    await expect(secondCards).toHaveCount(1);
    expect(
      (await get()).state.meta.plan.filter((b) => b.task_id === second.id),
    ).toHaveLength(1);
  }
  const before = await get();
  await sidebar
    .getByRole("button", { name: second.title, exact: true })
    .click();
  const inspector = page.getByRole("complementary", {
    name: "Task inspector",
    exact: true,
  });
  await inspector
    .getByRole("button", { name: "Schedule task", exact: true })
    .click();
  await taskDateTime(page, "Start").fill(`${date}T13:00`);
  await page
    .getByRole("button", { name: "Preview schedule", exact: true })
    .click();
  await expect(
    page.getByRole("heading", {
      name: "Review changes",
      exact: true,
    }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Close dialog", exact: true }).click();
  expect((await get()).state.meta.plan).toEqual(before.state.meta.plan);
  await inspector
    .getByRole("button", { name: "Schedule task", exact: true })
    .click();
  await taskDateTime(page, "Start").fill(`${date}T13:00`);
  await page
    .getByRole("button", { name: "Preview schedule", exact: true })
    .click();
  await apply();
  await expect(secondCards).toHaveCount(1);
  await expect(secondCards).toContainText("13:00–14:30");
  await page.screenshot({
    path: testInfo.outputPath("open-work-continuous-reschedule.png"),
  });
  await secondCards.press("Enter");
  await page.getByLabel("Split into two blocks", { exact: true }).check();
  await page
    .getByRole("button", { name: "Review change", exact: true })
    .click();
  await expect(page.getByRole("dialog")).toContainText(
    "Result: 2 planned blocks.",
  );
  await apply();
  await expect(secondCards).toHaveCount(2);
  await page
    .getByRole("button", { name: "Review schedule", exact: true })
    .click();
  await apply();
  await expect(firstCard).toHaveCount(1);
  await expect(secondCards).toHaveCount(2);
  await page.reload();
  await page.getByLabel("Timeline date", { exact: true }).fill(date);
  await expect(secondCards).toHaveCount(2);
  const after = await get();
  expect(after.state.segments).toEqual(before.state.segments);
  expect(
    after.state.tasks.find((t) => t.id === first.id)!.estimate_seconds,
  ).toBe(3600);
  expect(
    after.state.tasks.find((t) => t.id === second.id)!.original_seconds,
  ).toBe(3600);
  // A genuinely short reservation is labelled honestly, not as zero minutes.
  await execute({
    kind: "create_task",
    project_id: project.id,
    title: "Short reservation",
    estimate_seconds: 15,
    deadline: null,
    priority: "normal",
    planned_start: start + 6 * 3_600_000,
  });
  await page.reload();
  await page.getByLabel("Timeline date", { exact: true }).fill(date);
  await expect(
    page
      .locator(".time-lane.planned")
      .getByRole("button", { name: /^Short reservation, planned/ }),
  ).toContainText("<1m");
});

test("a live task visibly grows from its planned finish through drag review apply and reload", async ({
  page,
}, testInfo) => {
  await page.goto("/");
  const date = localDate(Date.now(), "UTC");
  const request = async (body: Request): Promise<Reply> => {
    const response = await page.request.post("/__openwork", { data: body });
    const reply: Reply = await response.json();
    expect(reply.error).toBeNull();
    return reply;
  };
  const get = async () => (await request({ kind: "snapshot", date })).snapshot!;
  const execute = async (
    action: Extract<Request, { kind: "execute" }>["action"],
  ) =>
    request({
      kind: "execute",
      operation: randomUUID(),
      expected: (await get()).state.meta.version,
      action,
    });
  await execute({ kind: "stop" });
  for (const task of (await get()).state.tasks.filter(
    (t) => !t.deleted_at && t.status !== "done",
  ))
    await execute({
      kind: "update_task",
      id: task.id,
      status: "done",
      reason: "Close earlier private browser fixture",
    });
  await execute({
    kind: "save_calendar",
    calendar: {
      ...(await get()).state.meta.calendar,
      accepted: true,
      timezone: "UTC",
      workdays: [1, 2, 3, 4, 5, 6, 7],
      start_minute: 0,
      end_minute: 1440,
      break_start: 0,
      break_end: 0,
      holidays: [],
    },
  });
  await execute({
    kind: "create_project",
    name: "Visible task resizing",
    color: "#648ed6",
  });
  const project = (await get()).state.projects.find(
    (p) => p.name === "Visible task resizing",
  )!;
  const start = Date.now() + 1800;
  await execute({
    kind: "create_task",
    project_id: project.id,
    title: "Visible live extension",
    estimate_seconds: 7200,
    deadline: null,
    priority: "normal",
    planned_start: start,
  });
  const task = (await get()).state.tasks.find(
    (t) => t.title === "Visible live extension",
  )!;
  await expect.poll(() => Date.now()).toBeGreaterThan(start);
  await execute({
    kind: "start",
    activity: {
      task_id: task.id,
      project_id: project.id,
      title: task.title,
      category: "focus",
      notes: "",
    },
  });
  await page.reload();
  await page.getByLabel("Timeline date", { exact: true }).fill(date);
  const planned = page
    .locator(".time-lane.planned")
    .getByRole("button", { name: /^Visible live extension, planned/ });
  const actual = page
    .locator(".actual-block.recording")
    .filter({ hasText: task.title });
  const handle = actual.getByRole("button", {
    name: `Adjust planned end for ${task.title}`,
    exact: true,
  });
  const original = (await get()).state.meta.plan.find(
    (b) => b.task_id === task.id,
  )!;
  const actualRecords = (await get()).state.segments;
  const initialHeight = (await planned.boundingBox())!.height;
  const drag = async () => {
    await handle.scrollIntoViewIfNeeded();
    const rect = (await handle.boundingBox())!;
    await page.mouse.move(rect.x + rect.width / 2, rect.y + rect.height / 2);
    await page.mouse.down();
    await page.mouse.move(
      rect.x + rect.width / 2,
      rect.y + rect.height / 2 + 35,
      { steps: 6 },
    );
    await expect
      .poll(async () => (await planned.boundingBox())!.height)
      .toBeGreaterThan(initialHeight + 33);
    expect((await actual.boundingBox())!.height).toBeLessThan(45);
    await page.screenshot({
      path: testInfo.outputPath("open-work-visible-resize-drag.png"),
    });
    await page.mouse.up();
    await expect(
      page.getByRole("heading", {
        name: "Review changes",
        exact: true,
      }),
    ).toBeVisible();
    await expect(planned).toHaveClass(/proposal-block/);
    const review = page.getByRole("dialog");
    await expect(taskDateTime(review, "Start").time).toBeDisabled();
    await expect(taskDateTime(review, "End").time).toBeEnabled();
    expect((await planned.boundingBox())!.height).toBeCloseTo(
      initialHeight + 35,
      0,
    );
    const untouched = (await get()).state.meta.plan.find(
      (b) => b.task_id === task.id,
    )!;
    expect(untouched).toEqual(original);
  };
  await drag();
  await page.getByRole("button", { name: "Close dialog", exact: true }).click();
  expect((await planned.boundingBox())!.height).toBeCloseTo(initialHeight, 0);
  await expect(planned).not.toHaveClass(/proposal-block/);
  await drag();
  await applyReviewedSchedule(page);
  await expect(page.getByRole("dialog")).toHaveCount(0);
  expect((await planned.boundingBox())!.height).toBeCloseTo(
    initialHeight + 35,
    0,
  );
  const applied = (await get()).state.meta.plan.find(
    (b) => b.task_id === task.id,
  )!;
  expect(applied.start).toBe(original.start);
  expect(applied.end).toBe(original.end + 1_800_000);
  expect((await get()).state.segments).toEqual(actualRecords);
  await page.reload();
  await page.getByLabel("Timeline date", { exact: true }).fill(date);
  expect((await planned.boundingBox())!.height).toBeCloseTo(
    initialHeight + 35,
    0,
  );
  await planned.scrollIntoViewIfNeeded();
  await page.screenshot({
    path: testInfo.outputPath("open-work-visible-resize-applied.png"),
  });

  const running = (await get()).state.tasks.find((t) => t.id === task.id)!;
  await execute({
    kind: "edit_task",
    id: running.id,
    title: running.title,
    status: running.status,
    deadline: running.deadline,
    timer_mode: "planned",
    estimate_seconds: running.estimate_seconds,
    low_seconds: running.low_seconds,
    high_seconds: running.high_seconds,
    reason: "Use planned stop for live card sizing",
  });
  const timed = await get();
  // Advance the display only. The backend still owns recorded time.
  await page.clock.setFixedTime(new Date(timed.active!.start + 300_000));
  await page.reload();
  await page.getByLabel("Timeline date", { exact: true }).fill(date);
  const matchingCards = async () => {
    await expect(actual).toBeVisible();
    const [blue, green] = await Promise.all([
      planned.boundingBox(),
      actual.boundingBox(),
    ]);
    expect(green!.height).toBeCloseTo(blue!.height, 0);
    expect(green!.y).toBeCloseTo(blue!.y, 0);
  };
  await matchingCards();
  await expect(actual.locator(".block-time")).toContainText("· 5m");
  await expect(actual.locator(".recording-label")).toContainText(
    `stops ${clock(applied.end, "UTC")}`,
  );
  const remaining = actual.locator(".actual-remaining");
  await expect(remaining).toBeVisible();
  expect(
    (await remaining.boundingBox())!.y - (await actual.boundingBox())!.y,
  ).toBeCloseTo((5 / 60) * 70, 0);
  await page.emulateMedia({ colorScheme: "dark" });
  await page.screenshot({
    path: testInfo.outputPath("open-work-live-card-matching-height.png"),
  });

  await planned.press("Shift+ArrowDown");
  await expect(planned).toHaveClass(/proposal-block/);
  await matchingCards();
  await expect(actual.locator(".recording-label")).toContainText("preview");
  await page.getByRole("button", { name: "Close dialog", exact: true }).click();
  await matchingCards();
  await page.getByRole("button", { name: "Week", exact: true }).click();
  await matchingCards();
  expect((await get()).state.segments).toEqual(timed.state.segments);

  await execute({ kind: "stop" });
  const stopped = await get();
  expect(stopped.active).toBeNull();
  expect(
    stopped.state.segments.find((s) => s.id === timed.active!.id)!.end,
  ).toBeLessThan(applied.end);
  await page.reload();
  await expectLatestRecordedSession(page, task.title);
  await expect(page.locator(".time-lane.actual .actual-remaining")).toHaveCount(
    0,
  );
});

test("a missed deadline freezes gap displays and offers bounded review without inventing work", async ({
  page,
}, testInfo) => {
  await page.emulateMedia({ colorScheme: "dark" });
  await page.goto("/");
  const request = async (body: Request): Promise<Reply> => {
    const response = await page.request.post("/__openwork", { data: body });
    const reply: Reply = await response.json();
    expect(reply.error).toBeNull();
    return reply;
  };
  const date = localDate(Date.now(), "UTC");
  const get = async () => (await request({ kind: "snapshot", date })).snapshot!;
  const execute = async (
    action: Extract<Request, { kind: "execute" }>["action"],
  ) =>
    request({
      kind: "execute",
      operation: randomUUID(),
      expected: (await get()).state.meta.version,
      action,
    });
  await execute({ kind: "stop" });
  await execute({
    kind: "save_calendar",
    calendar: {
      ...(await get()).state.meta.calendar,
      accepted: true,
      timezone: "UTC",
      workdays: [1, 2, 3, 4, 5, 6, 7],
      start_minute: 0,
      end_minute: 1440,
      break_start: 0,
      break_end: 0,
      holidays: [],
    },
  });
  await execute({
    kind: "create_project",
    name: "Timer gap fixture",
    color: "#648ed6",
  });
  const project = (await get()).state.projects.find(
    (p) => p.name === "Timer gap fixture",
  )!;
  const due = Date.now() + 8_000;
  await execute({
    kind: "create_task",
    project_id: project.id,
    title: "Review bounded timer gap",
    estimate_seconds: 600,
    deadline: due,
    priority: "normal",
    timer_mode: "deadline",
    auto_start: true,
    planned_start: due - 7_000,
  });
  const task = (await get()).state.tasks.find(
    (t) => t.title === "Review bounded timer gap",
  )!;
  await execute({
    kind: "start",
    activity: {
      task_id: task.id,
      project_id: project.id,
      title: task.title,
      category: "focus",
      notes: "",
    },
  });
  const backup = (await request({ kind: "backup" })).artifact!;
  // Restore a private active-timer backup to exercise the real restart-gap
  // contract, without a testing endpoint or access to native workspace data.
  await request({ kind: "restore", path: backup });
  const unresolved = await get();
  const heartbeat = unresolved.state.meta.heartbeat;
  const session = unresolved.active!;
  await page.reload();
  const banner = page.getByRole("alert");
  await expect(banner).toHaveAttribute("data-highlighted", "true");
  await expect(banner).toContainText(
    `Confirmed through ${clock(heartbeat, "UTC")}`,
  );
  await page.getByLabel("Timeline date", { exact: true }).fill(date);
  await expect(page.getByRole("alert")).toContainText(
    "Timer paused · review a gap",
  );
  const actual = page.locator(".actual-block").filter({ hasText: task.title });
  await actual.scrollIntoViewIfNeeded();
  await expect(actual).toHaveClass(/paused-record/);
  await expect(actual).not.toHaveClass(/recording/);
  await expect(actual).toContainText("Paused · gap review");
  await expect(actual.getByRole("button")).toBeDisabled();
  await expect(banner).toHaveAttribute("data-highlighted", "false");
  await expect(banner).toHaveCSS("border-width", "1px");
  await expect(banner).toHaveCSS("border-radius", "12px");
  await expect(banner).toHaveCSS("box-shadow", "none");
  await banner.locator("strong").click();
  await expect(banner).toHaveAttribute("data-highlighted", "false");
  // Press a disabled control, which does not dispatch a normal click.
  const timer = page.getByRole("region", { name: "Activity timer" });
  const stop = timer.getByRole("button", { name: "Stop current activity" });
  await expect(stop).toBeDisabled();
  await stop.click({ force: true });
  await expect(banner).toHaveAttribute("data-highlighted", "true");
  await expect(banner).not.toHaveCSS("box-shadow", /none|inset/);
  const bounds = (await banner.boundingBox())!;
  await page.screenshot({
    path: testInfo.outputPath("gap-highlight-dark.png"),
    clip: {
      x: bounds.x - 12,
      y: bounds.y - 12,
      width: bounds.width + 24,
      height: bounds.height + 24,
    },
  });
  await expect(banner).toHaveAttribute("data-highlighted", "false");
  await actual.dblclick();
  await expect(banner).toHaveAttribute("data-highlighted", "true");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  const frozen = await timer.getByLabel("Elapsed activity time").innerText();
  await expect.poll(() => Date.now(), { timeout: 12_000 }).toBeGreaterThan(due);
  await page.reload();
  await page.clock.setFixedTime(new Date(due + 3_600_000));
  await page.getByLabel("Timeline date", { exact: true }).fill(date);
  await expect(page.getByRole("alert")).toContainText(
    "Deadline reached · review the timer gap",
  );
  await expect(banner).toContainText(task.title);
  await expect(banner).toContainText(`deadline at ${clock(due, "UTC")}`);
  await expect(
    page.getByRole("button", { name: "Leave gap & resume now", exact: true }),
  ).toBeDisabled();
  await expect(actual).toContainText(
    `${clock(session.start, "UTC")}–${clock(heartbeat, "UTC")}`,
  );
  await expect(actual).toContainText("Deadline reached · gap review");
  await expect(timer.getByLabel("Elapsed activity time")).toHaveText(frozen);
  await expect(timer).toContainText("Deadline reached · gap review");
  await expect(page.getByRole("alert")).toContainText("review the timer gap");
  await page.emulateMedia({ colorScheme: "light", reducedMotion: "reduce" });
  await expect(banner).toHaveAttribute("data-highlighted", "false");
  await actual.press("Enter");
  await expect(banner).toHaveAttribute("data-highlighted", "true");
  await expect(banner).toHaveCSS("transition-duration", "0s");
  await expect(banner).not.toHaveCSS("box-shadow", /none|inset/);
  await expect(banner).toHaveCSS("border-width", "1px");
  await page.screenshot({
    path: testInfo.outputPath("gap-highlight-light.png"),
  });
  await page.setViewportSize({ width: 1000, height: 700 });
  const actions = banner.getByRole("button");
  await expect(actions).toHaveCount(3);
  for (const action of await actions.all())
    await expect(action).toBeInViewport({ ratio: 1 });
  await banner.screenshot({ path: testInfo.outputPath("gap-compact.png") });
  await page.setViewportSize({ width: 1440, height: 1000 });
  expect((await get()).active?.id).toBe(session.id);
  await searchSidebar(page, task.title);
  await page
    .getByRole("complementary", { name: "Workspace navigation" })
    .getByRole("button", { name: task.title, exact: true })
    .click();
  const inspector = page.getByRole("complementary", {
    name: "Task inspector",
    exact: true,
  });
  await expect(inspector).toContainText("Deadline reached · gap review");
  await expect(inspector).toContainText("Started · gap review");
  expect(
    (await get()).state.segments.find((s) => s.id === session.id)?.end,
  ).toBeNull();
  await actual.scrollIntoViewIfNeeded();
  await page.screenshot({
    path: testInfo.outputPath("open-work-deadline-gap-review.png"),
  });
  await page
    .getByRole("button", { name: "Discard gap & stop", exact: true })
    .click();
  await expect(page.getByRole("alert")).toHaveCount(0);
  const discarded = await get();
  expect(discarded.active).toBeNull();
  expect(discarded.state.segments.find((s) => s.id === session.id)?.end).toBe(
    heartbeat,
  );
  await request({ kind: "restore", path: backup });
  await page.reload();
  await page
    .getByRole("button", { name: "I worked until the deadline", exact: true })
    .click();
  await expect(page.getByRole("alert")).toHaveCount(0);
  const confirmed = await get();
  expect(confirmed.active).toBeNull();
  expect(confirmed.state.segments.find((s) => s.id === session.id)?.end).toBe(
    due,
  );
  expect(confirmed.state.tasks.find((t) => t.id === task.id)?.status).toBe(
    "open",
  );
  expect(
    confirmed.state.audit.filter((a) => a.kind === "task_auto_stopped"),
  ).toHaveLength(
    unresolved.state.audit.filter((a) => a.kind === "task_auto_stopped")
      .length + 1,
  );
});

test("opening today reveals the current hour without pulling away from manual scrolling", async ({
  page,
}, testInfo) => {
  const date = localDate(Date.now(), "Asia/Kolkata");
  const response = await page.request.post("/__openwork", {
    data: { kind: "snapshot", date } satisfies Request,
  });
  const initial: Reply = await response.json();
  expect(initial.error).toBeNull();
  const calendar = initial.snapshot!.state.meta.calendar;
  const saved = await page.request.post("/__openwork", {
    data: {
      kind: "execute",
      operation: randomUUID(),
      expected: initial.snapshot!.state.meta.version,
      action: {
        kind: "save_calendar",
        calendar: { ...calendar, accepted: true, timezone: "Asia/Kolkata" },
      },
    } satisfies Request,
  });
  expect(((await saved.json()) as Reply).error).toBeNull();
  await page.clock.install({ time: new Date(`${date}T22:30:00+05:30`) });
  await page.goto("/");
  const content = page.locator(".workspace-content");
  const marker = page.locator(".now-line");
  const visibleNow = async () => {
    await expect(marker).toContainText("22:30");
    await expect(marker).toBeInViewport();
    const bounds = (await content.boundingBox())!;
    const line = (await marker.boundingBox())!;
    expect(line.y).toBeGreaterThan(bounds.y + 80);
    expect(line.y).toBeLessThan(bounds.y + bounds.height - 5);
  };
  await visibleNow();
  await page.reload();
  await visibleNow();
  await page.screenshot({
    path: testInfo.outputPath("open-work-open-at-current-hour.png"),
  });
  await content.evaluate((element) => {
    element.scrollTop = 0;
  });
  const heartbeat = page.waitForResponse(
    (response) =>
      response.url().endsWith("/__openwork") &&
      response.request().postDataJSON()?.kind === "heartbeat",
  );
  const refresh = page.waitForResponse(
    (response) =>
      response.url().endsWith("/__openwork") &&
      response.request().postDataJSON()?.kind === "snapshot",
  );
  await page.clock.fastForward(16_000);
  await Promise.all([heartbeat, refresh]);
  expect(await content.evaluate((element) => element.scrollTop)).toBe(0);
  await page.getByRole("button", { name: "Today", exact: true }).click();
  await visibleNow();
  await page.getByRole("button", { name: "Week", exact: true }).click();
  await visibleNow();
  await page.getByRole("button", { name: "Day", exact: true }).click();
  await visibleNow();
  await page.clock.setSystemTime(new Date(`${date}T00:15:00+05:30`));
  await page.reload();
  await expect(marker).toContainText("00:15");
  await expect(marker).toBeInViewport();
  await expect(page.locator(".time-axis > span")).toHaveCount(25);
});

test("project hours review late work and projects archive and restore with history", async ({
  page,
}, testInfo) => {
  await page.emulateMedia({ colorScheme: "dark" });
  const request = async (body: Request): Promise<Reply> => {
    const response = await page.request.post("/__openwork", { data: body });
    const reply: Reply = await response.json();
    expect(reply.error).toBeNull();
    return reply;
  };
  const next = new Date();
  next.setUTCDate(next.getUTCDate() + 65);
  const date = next.toISOString().slice(0, 10);
  const get = async () => (await request({ kind: "snapshot", date })).snapshot!;
  const execute = async (
    action: Extract<Request, { kind: "execute" }>["action"],
  ) =>
    request({
      kind: "execute",
      operation: randomUUID(),
      expected: (await get()).state.meta.version,
      action,
    });
  const initial = await get();
  await execute({
    kind: "save_calendar",
    calendar: { ...initial.state.meta.calendar, accepted: true },
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Add project", exact: true }).click();
  let dialog = page.getByRole("dialog");
  await dialog
    .getByLabel("Project name", { exact: true })
    .fill("Evening fixture");
  await dialog
    .getByLabel("Working hours", { exact: true })
    .selectOption("custom");
  await chooseTime(dialog, "Work period starts", "09:00");
  await chooseTime(dialog, "Work period ends", "17:00");
  for (const day of [
    "Monday",
    "Tuesday",
    "Wednesday",
    "Thursday",
    "Friday",
    "Saturday",
    "Sunday",
  ])
    await dialog.getByLabel(day, { exact: true }).check();
  await dialog
    .getByRole("button", { name: "Review project changes", exact: true })
    .click();
  expect(
    (await get()).state.projects.some((p) => p.name === "Evening fixture"),
  ).toBe(false);
  await dialog
    .getByRole("button", { name: "Apply project changes", exact: true })
    .click();
  await expect(dialog).toHaveCount(0);
  const project = (await get()).state.projects.find(
    (p) => p.name === "Evening fixture",
  )!;
  expect(project.hours?.end_minute).toBe(1020);
  const start = Number(
    (await request({ kind: "local_instant", value: `${date}T22:40` })).output,
  );
  await execute({
    kind: "create_task",
    project_id: project.id,
    title: "Late evening fixture",
    estimate_seconds: 180,
    deadline: start + 180000,
    planned_start: start,
    auto_start: true,
    timer_mode: "deadline",
    priority: "normal",
  });
  const before = await get();
  const task = before.state.tasks.find((t) => t.project_id === project.id)!;
  expect(
    before.state.meta.plan.find((b) => b.task_id === task.id)!.start,
  ).toBeGreaterThan(start);
  await page.reload();
  await page.getByLabel("Timeline date", { exact: true }).fill(date);
  const sidebar = page.getByRole("complementary", {
    name: "Workspace navigation",
  });
  const projectMenu = () =>
    sidebar
      .getByRole("button", {
        name: "Project actions for Evening fixture",
        exact: true,
      })
      .first();
  await projectMenu().focus();
  await projectMenu().press("ArrowDown");
  await expect(
    page.getByRole("menuitem", { name: "Edit project & working hours" }),
  ).toBeFocused();
  await page.keyboard.press("Enter");
  dialog = page.getByRole("dialog");
  await dialog
    .getByLabel("Working hours", { exact: true })
    .selectOption("all_day");
  await expect(
    dialog.getByLabel("Rebuild this project's future schedule"),
  ).toBeChecked();
  await dialog
    .getByRole("button", { name: "Review project changes", exact: true })
    .click();
  await expect(
    dialog.locator("tbody tr").filter({ hasText: "Late evening fixture" }),
  ).toContainText(`${date} 22:43`);
  expect((await get()).state.meta.plan).toEqual(before.state.meta.plan);
  await dialog.getByRole("button", { name: "Close dialog" }).click();
  expect((await get()).state.projects.find((p) => p.id === project.id)).toEqual(
    project,
  );
  await projectMenu().click();
  await page
    .getByRole("menuitem", { name: "Edit project & working hours" })
    .click();
  await dialog
    .getByLabel("Working hours", { exact: true })
    .selectOption("all_day");
  await dialog
    .getByRole("button", { name: "Review project changes", exact: true })
    .click();
  await page.screenshot({
    path: testInfo.outputPath("open-work-project-hours-review.png"),
  });
  await dialog
    .getByRole("button", { name: "Apply project changes", exact: true })
    .click();
  await expect(dialog).toHaveCount(0);
  const applied = await get();
  expect(
    applied.state.meta.plan.find((b) => b.task_id === task.id)!.start,
  ).toBe(start);
  expect(applied.state.tasks.find((t) => t.id === task.id)?.auto_start_at).toBe(
    start,
  );
  expect(applied.state.tasks.find((t) => t.id === task.id)?.deadline).toBe(
    task.deadline,
  );
  expect(applied.state.meta.baseline_project_calendars).toEqual(
    before.state.meta.baseline_project_calendars,
  );
  expect(applied.state.segments).toEqual(before.state.segments);
  await page.reload();
  await page.getByLabel("Timeline date", { exact: true }).fill(date);
  await searchSidebar(page, "Late evening fixture");
  await sidebar
    .getByRole("button", { name: "Late evening fixture", exact: true })
    .click();
  const inspector = page.getByRole("complementary", {
    name: "Task inspector",
    exact: true,
  });
  await inspector.getByText("Details", { exact: true }).click();
  await expect(inspector).toContainText("Every day · 00:00–24:00");
  await inspector
    .getByRole("button", { name: "Edit project hours", exact: true })
    .click();
  await dialog
    .getByLabel("Project name", { exact: true })
    .fill("Evening renamed");
  await dialog.getByLabel("Project color", { exact: true }).fill("#8044bb");
  await dialog
    .getByLabel("Working hours", { exact: true })
    .selectOption("custom");
  await chooseTime(dialog, "Work period starts", "22:00");
  await chooseTime(dialog, "Work period ends", "02:00");
  await expect(dialog).toContainText("continues into the next day");
  await dialog.getByLabel("Rebuild this project's future schedule").uncheck();
  await dialog
    .getByRole("button", { name: "Review project changes", exact: true })
    .click();
  await dialog
    .getByRole("button", { name: "Apply project changes", exact: true })
    .click();
  await expect(dialog).toHaveCount(0);
  await page
    .getByRole("button", { name: "Manage projects", exact: true })
    .click();
  await expect(dialog).toContainText("22:00–02:00 next day");
  await dialog
    .getByRole("button", { name: "Archive Evening renamed", exact: true })
    .click();
  await expect(dialog).toContainText("1 tasks");
  await dialog
    .getByRole("button", { name: "Review project changes", exact: true })
    .click();
  await dialog
    .getByRole("button", { name: "Apply project changes", exact: true })
    .click();
  await expect(dialog).toHaveCount(0);
  const archived = await get();
  expect(
    archived.state.projects.find((p) => p.id === project.id)?.archived,
  ).toBe(true);
  expect(
    archived.state.tasks.find((t) => t.id === task.id)?.auto_start_at,
  ).toBeNull();
  expect(archived.state.meta.plan.some((b) => b.task_id === task.id)).toBe(
    false,
  );
  expect(archived.state.segments).toEqual(before.state.segments);
  await expect(
    sidebar.getByRole("button", { name: "Late evening fixture", exact: true }),
  ).toHaveCount(0);
  await page.reload();
  await page
    .getByRole("button", { name: "Manage projects", exact: true })
    .click();
  await page.setViewportSize({ width: 1000, height: 700 });
  await dialog
    .getByRole("heading", { name: "Archived projects", exact: true })
    .scrollIntoViewIfNeeded();
  await expect(
    dialog.getByRole("button", {
      name: "Restore Evening renamed",
      exact: true,
    }),
  ).toBeVisible();
  await page.screenshot({
    path: testInfo.outputPath("open-work-project-archive.png"),
  });
  await dialog
    .getByRole("button", { name: "Restore Evening renamed", exact: true })
    .click();
  await dialog
    .getByRole("button", { name: "Review project changes", exact: true })
    .click();
  await dialog
    .getByRole("button", { name: "Apply project changes", exact: true })
    .click();
  await expect(dialog).toHaveCount(0);
  const restored = await get();
  expect(
    restored.state.projects.find((p) => p.id === project.id)?.archived,
  ).toBe(false);
  expect(
    restored.state.tasks.find((t) => t.id === task.id)?.auto_start_at,
  ).toBeNull();
  expect(restored.active).toEqual(archived.active);
  expect(
    restored.state.tasks.find((t) => t.id === task.id)?.original_deadline,
  ).toBe(task.original_deadline);
});

test("a skipped auto-start explains its cutoff and can be repaired with an explicit reviewed deadline", async ({
  page,
}, testInfo) => {
  await page.emulateMedia({ colorScheme: "dark" });
  const date = localDate(Date.now(), "UTC");
  const request = async (body: Request): Promise<Reply> => {
    const reply: Reply = await (
      await page.request.post("/__openwork", { data: body })
    ).json();
    expect(reply.error).toBeNull();
    return reply;
  };
  const get = async () => (await request({ kind: "snapshot", date })).snapshot!;
  const execute = async (
    action: Extract<Request, { kind: "execute" }>["action"],
  ) =>
    request({
      kind: "execute",
      operation: randomUUID(),
      expected: (await get()).state.meta.version,
      action,
    });
  await execute({ kind: "stop" });
  for (const old of (await get()).state.tasks.filter(
    (t) =>
      t.deleted_at == null && t.status !== "done" && t.status !== "blocked",
  ))
    await execute({
      kind: "update_task",
      id: old.id,
      status: "blocked",
      reason: "Isolate the synthetic deadline repair fixture",
    });
  await execute({
    kind: "save_calendar",
    calendar: {
      ...(await get()).state.meta.calendar,
      accepted: true,
      timezone: "UTC",
      workdays: [1, 2, 3, 4, 5, 6, 7],
      start_minute: 0,
      end_minute: 1440,
      break_start: 0,
      break_end: 0,
      holidays: [],
    },
  });
  await execute({
    kind: "create_project",
    name: "Deadline repair project",
    color: "#648ed6",
  });
  const project = (await get()).state.projects.find(
    (p) => p.name === "Deadline repair project",
  )!;
  const base = Date.now();
  const due = base + 12_000;
  await execute({
    kind: "create_task",
    project_id: project.id,
    title: "Deadline repair fixture",
    estimate_seconds: 120,
    deadline: due,
    planned_start: base + 8_000,
    timer_mode: "deadline",
    auto_start: true,
    priority: "normal",
  });
  const task = (await get()).state.tasks.find(
    (t) => t.title === "Deadline repair fixture",
  )!;
  const move = async (start: number) => {
    const original = (await get()).state.meta.plan.find(
      (b) => b.task_id === task.id,
    )!;
    const edit = {
      kind: "task_time" as const,
      original,
      block: { ...original, start, end: start + 120_000 },
      revise_estimate: false,
      split: false,
    };
    const review = (await request({ kind: "preview_timeline", edit })).preview!;
    expect(
      review.deadline_options.find((o) => o.task_id === task.id)
        ?.blocks_auto_start,
    ).toBe(true);
    await execute({
      kind: "apply_timeline",
      edit,
      anchor: review.anchor,
      extend_deadlines: [],
      reason: "Fixture keeps original due time after moving work",
    });
  };
  await move(base + 120_000);
  await move(base + 18_000);
  await page.goto("/");
  await page.getByLabel("Timeline date", { exact: true }).fill(date);
  const sidebar = page.getByRole("complementary", {
    name: "Workspace navigation",
    exact: true,
  });
  await sidebar.getByLabel("Find a task", { exact: true }).fill(task.title);
  await sidebar.getByRole("button", { name: task.title, exact: true }).click();
  const inspector = page.getByRole("complementary", {
    name: "Task inspector",
    exact: true,
  });
  await expect(inspector).toContainText("Blocked by deadline");
  const planned = page
    .locator(".time-lane.planned")
    .getByRole("button", { name: /Deadline repair fixture, planned/ });
  await planned.scrollIntoViewIfNeeded();
  await planned.press("Shift+ArrowDown");
  const dialog = page.getByRole("dialog");
  const apply = dialog.getByRole("button", {
    name: "Apply",
    exact: true,
  });
  const effortChoice = dialog.getByRole("checkbox", {
    name: "Update remaining effort to match planned work",
    exact: true,
  });
  await effortChoice.click();
  await expect(effortChoice).not.toBeChecked();
  await expect(effortChoice).toBeEnabled();
  await expect(dialog).toContainText("Auto-start blocked");
  await expect(apply).toBeDisabled();
  await expect(
    dialog.getByRole("checkbox", { name: /^Extend Deadline repair fixture/ }),
  ).not.toBeChecked();
  await dialog
    .getByRole("checkbox", {
      name: "Keep current deadlines; skip these auto-starts",
      exact: true,
    })
    .check();
  await apply.click();
  await expect(dialog).toHaveCount(0);
  await expect
    .poll(
      async () =>
        (await get()).state.tasks.find((t) => t.id === task.id)?.auto_start_at,
      { timeout: 25_000 },
    )
    .toBeNull();
  await page.reload();
  await page.getByLabel("Timeline date", { exact: true }).fill(date);
  await sidebar.getByLabel("Find a task", { exact: true }).fill(task.title);
  await sidebar.getByRole("button", { name: task.title, exact: true }).click();
  await expect(inspector).toContainText("Skipped · deadline passed");
  await expect(inspector).toContainText(
    "Auto-start skipped because the task deadline has passed",
  );
  const skipped = await get();
  expect(skipped.state.tasks.find((t) => t.id === task.id)?.deadline).toBe(due);
  expect(
    skipped.state.segments.filter((s) => s.activity.task_id === task.id),
  ).toHaveLength(0);
  await page.screenshot({
    path: testInfo.outputPath("open-work-auto-start-skipped.png"),
  });
  const future = localInput(
    Math.ceil((Date.now() + 120_000) / 60_000) * 60_000,
    "UTC",
  );
  await inspector
    .getByRole("button", { name: "Schedule task", exact: true })
    .click();
  await taskDateTime(dialog, "Start").fill(future);
  await dialog
    .getByRole("button", { name: "Preview schedule", exact: true })
    .click();
  await expect(apply).toBeDisabled();
  await dialog
    .getByRole("checkbox", { name: /^Extend Deadline repair fixture/ })
    .check();
  await expect(apply).toBeEnabled();
  await page.screenshot({
    path: testInfo.outputPath("open-work-auto-start-deadline-review.png"),
  });
  await dialog
    .getByRole("button", { name: "Close dialog", exact: true })
    .click();
  expect((await get()).state.tasks.find((t) => t.id === task.id)).toEqual(
    skipped.state.tasks.find((t) => t.id === task.id),
  );
  await inspector
    .getByRole("button", { name: "Schedule task", exact: true })
    .click();
  await taskDateTime(dialog, "Start").fill(future);
  await dialog
    .getByRole("button", { name: "Preview schedule", exact: true })
    .click();
  await dialog
    .getByRole("checkbox", { name: /^Extend Deadline repair fixture/ })
    .check();
  await apply.click();
  await expect(dialog).toHaveCount(0);
  const repaired = await get();
  const next = repaired.state.tasks.find((t) => t.id === task.id)!;
  const start = Number(
    (await request({ kind: "local_instant", value: future })).output,
  );
  expect(next.auto_start_at).toBe(start);
  expect(next.deadline).toBe(start + 120_000);
  expect(next.original_deadline).toBe(due);
  expect(repaired.state.meta.baseline_blocks).toEqual(
    skipped.state.meta.baseline_blocks,
  );
  expect(
    repaired.state.segments.filter((s) => s.activity.task_id === task.id),
  ).toHaveLength(0);
  await page.reload();
  await sidebar.getByLabel("Find a task", { exact: true }).fill(task.title);
  await sidebar.getByRole("button", { name: task.title, exact: true }).click();
  await expect(inspector).not.toContainText("Skipped · deadline passed");
  expect(
    (await get()).state.tasks.find((t) => t.id === task.id)?.auto_start_at,
  ).toBe(start);
});

test("deleted tasks stay out of planned lanes after creation, readjustment and reload", async ({
  page,
}, testInfo) => {
  await page.emulateMedia({ colorScheme: "dark" });
  const date = localDate(Date.now(), "UTC");
  const request = async (body: Request): Promise<Reply> => {
    const reply: Reply = await (
      await page.request.post("/__openwork", { data: body })
    ).json();
    expect(reply.error).toBeNull();
    return reply;
  };
  const get = async () => (await request({ kind: "snapshot", date })).snapshot!;
  const execute = async (
    action: Extract<Request, { kind: "execute" }>["action"],
  ) =>
    request({
      kind: "execute",
      operation: randomUUID(),
      expected: (await get()).state.meta.version,
      action,
    });
  await execute({ kind: "stop" });
  for (const old of (await get()).state.tasks.filter(
    (t) =>
      t.deleted_at == null && t.status !== "done" && t.status !== "blocked",
  ))
    await execute({
      kind: "update_task",
      id: old.id,
      status: "blocked",
      reason: "Isolate the synthetic deleted-task fixture",
    });
  await execute({
    kind: "save_calendar",
    calendar: {
      ...(await get()).state.meta.calendar,
      accepted: true,
      timezone: "UTC",
      start_minute: 0,
      end_minute: 1440,
      workdays: [1, 2, 3, 4, 5, 6, 7],
      holidays: [],
      break_start: 0,
      break_end: 0,
    },
  });
  await execute({
    kind: "create_project",
    name: "Deletion regression",
    color: "#648ed6",
  });
  const project = (await get()).state.projects.find(
    (p) => p.name === "Deletion regression",
  )!;
  await page.goto("/");
  await page.getByLabel("Timeline date", { exact: true }).fill(date);
  const sidebar = page.getByRole("complementary", {
    name: "Workspace navigation",
    exact: true,
  });
  const planned = page.locator(".time-lane.planned");
  const title = "Removed reservation fixture";
  const create = async (name: string, start: number) => {
    await page
      .locator(".window-chrome")
      .getByRole("button", { name: "New task", exact: true })
      .click();
    await page.getByLabel("Task name", { exact: true }).fill(name);
    await page.getByLabel("Project", { exact: true }).selectOption(project.id);
    await page.getByLabel("Task type", { exact: true }).selectOption("manual");
    await page.getByLabel("Auto-start timer", { exact: true }).uncheck();
    await page
      .getByLabel("Remaining effort · minutes", { exact: true })
      .fill("30");
    await taskDateTime(page, "Start").fill(localInput(start, "UTC"));
    await page
      .getByRole("button", { name: "Create task", exact: true })
      .click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    return (await get()).state.tasks.find((t) => t.title === name)!;
  };
  const task = await create(title, Date.now() - 60_000);
  await searchSidebar(page, title);
  const card = planned.getByRole("button", {
    name: new RegExp(`^${title}, planned`),
    includeHidden: true,
  });
  await expect(card).toBeVisible();
  await card.scrollIntoViewIfNeeded();
  await sidebar
    .getByRole("button", { name: `Start ${title}`, exact: true })
    .click();
  await expect(page.locator(".active-bar")).toContainText(title);
  const before = await get();
  const report = (await request({ kind: "report", date })).report!;
  await execute({ kind: "save_report", report });
  const savedReports = (await get()).state.reports;
  await page.reload();
  await searchSidebar(page, title);
  await sidebar
    .getByRole("button", { name: `Task actions for ${title}`, exact: true })
    .click();
  await page
    .getByRole("menuitem", { name: "Delete task…", exact: true })
    .click();
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Delete task", exact: true })
    .click();
  await expect(
    sidebar.getByRole("button", { name: title, exact: true }),
  ).toHaveCount(0);
  // The past reservation and baseline remain in durable history. Neither may
  // render as a current planned card or an unlabeled original-plan outline.
  await expect(card).toHaveCount(0);
  await expect(
    planned.locator(`.baseline-block[title="Original plan: ${title}"]`),
  ).toHaveCount(0);
  const deleted = await get();
  const removed = deleted.state.tasks.find((t) => t.id === task.id)!;
  expect(removed.deleted_at).not.toBeNull();
  expect(deleted.state.meta.plan.some((b) => b.task_id === task.id)).toBe(true);
  expect(deleted.active).toBeNull();
  const records = deleted.state.segments.filter(
    (s) => s.activity.task_id === task.id,
  );
  expect(records).toHaveLength(1);
  expect(records[0].start).toBe(before.active!.start);
  expect(records[0].end).not.toBeNull();
  const retained = await create(
    "Replacement reservation fixture",
    Date.now() + 600_000,
  );
  await expect(card).toHaveCount(0);
  const replacement = planned.getByRole("button", {
    name: /^Replacement reservation fixture, planned/,
  });
  await replacement.scrollIntoViewIfNeeded();
  await replacement.focus();
  await replacement.press("Shift+ArrowDown");
  const review = page.getByRole("dialog");
  await expect(review).toBeVisible();
  await expect(
    review.getByRole("heading", { name: "Review changes" }),
  ).toBeVisible();
  await expect(
    planned.getByRole("button", {
      name: new RegExp(`^${title}, planned`),
      includeHidden: true,
    }),
  ).toHaveCount(0);
  await applyReviewedSchedule(page);
  await expect(review).toHaveCount(0);
  await expect(card).toHaveCount(0);
  await page.reload();
  await expect(replacement).toBeVisible();
  await expect(card).toHaveCount(0);
  await expectLatestRecordedSession(page, title);
  await expect(
    planned.locator(`.baseline-block[title="Original plan: ${title}"]`),
  ).toHaveCount(0);
  await page.getByRole("button", { name: "Week", exact: true }).click();
  await expect(
    page
      .locator(".time-lane.planned")
      .getByRole("button", { name: new RegExp(`^${title}, planned`) }),
  ).toHaveCount(0);
  const after = await get();
  expect(after.state.tasks.find((t) => t.id === task.id)).toEqual(removed);
  expect(
    after.state.tasks.find((t) => t.id === retained.id)?.deleted_at,
  ).toBeNull();
  expect(
    after.state.segments.filter((s) => s.activity.task_id === task.id),
  ).toEqual(records);
  expect(after.state.reports).toEqual(savedReports);
  expect(after.state.meta.baseline_blocks).toEqual(
    before.state.meta.baseline_blocks,
  );
  expect(after.state.meta.baseline).toEqual(before.state.meta.baseline);
  await page.getByRole("button", { name: "Day", exact: true }).click();
  await replacement.scrollIntoViewIfNeeded();
  await page.screenshot({
    path: testInfo.outputPath("open-work-deleted-task-hidden.png"),
  });
});

test("extending a lone lunch break never schedules unrelated unfinished tasks", async ({
  page,
}, testInfo) => {
  await page.emulateMedia({ colorScheme: "dark" });
  let date = localDate(Date.now(), "UTC");
  const request = async (body: Request): Promise<Reply> => {
    const reply: Reply = await (
      await page.request.post("/__openwork", { data: body })
    ).json();
    expect(reply.error).toBeNull();
    return reply;
  };
  const get = async () => (await request({ kind: "snapshot", date })).snapshot!;
  const execute = async (
    action: Extract<Request, { kind: "execute" }>["action"],
  ) =>
    request({
      kind: "execute",
      operation: randomUUID(),
      expected: (await get()).state.meta.version,
      action,
    });
  await execute({ kind: "stop" });
  for (const old of (await get()).state.tasks.filter(
    (t) =>
      t.deleted_at == null && t.status !== "done" && t.status !== "blocked",
  ))
    await execute({
      kind: "update_task",
      id: old.id,
      status: "blocked",
      reason: "Isolate the synthetic lunch-only fixture",
    });
  await execute({
    kind: "save_calendar",
    calendar: {
      ...(await get()).state.meta.calendar,
      accepted: true,
      timezone: "UTC",
      start_minute: 0,
      end_minute: 1440,
      workdays: [1, 2, 3, 4, 5, 6, 7],
      holidays: [],
      break_start: 0,
      break_end: 0,
    },
  });
  await execute({
    kind: "apply_plan",
    blocks: [],
    anchor: Date.now(),
    reason: "Clear private fixture reservations",
  });
  for (const entry of (await get()).state.breaks.filter((b) => !b.archived))
    await execute({
      kind: "apply_timeline",
      edit: { kind: "break", entry: { ...entry, archived: true } },
      anchor: Date.now(),
      extend_deadlines: [],
      reason: "Clear private fixture breaks",
    });
  await execute({
    kind: "create_project",
    name: "Lunch-only review",
    color: "#648ed6",
  });
  const project = (await get()).state.projects.find(
    (p) => p.name === "Lunch-only review",
  )!;
  const start = Math.ceil((Date.now() + 600_000) / 60_000) * 60_000;
  date = localDate(start, "UTC");
  await execute({
    kind: "apply_timeline",
    edit: {
      kind: "break",
      entry: {
        id: `break-${randomUUID()}`,
        title: "Lunch",
        break_type: "lunch",
        preferred_start: start,
        start,
        end: start + 3_600_000,
        mode: "after_task",
        archived: false,
      },
    },
    anchor: Date.now(),
    extend_deadlines: [],
    reason: "Lunch without reserved tasks",
  });
  for (const title of [
    "Leave unfinished work unscheduled",
    "Leave backlog unscheduled",
  ])
    await execute({
      kind: "create_task",
      project_id: project.id,
      title,
      estimate_seconds: 7200,
      deadline: Date.now() - 86_400_000,
      auto_start: false,
      timer_mode: "manual",
      priority: "high",
    });
  await page.goto("/");
  await page.getByLabel("Timeline date", { exact: true }).fill(date);
  const planned = page.locator(".time-lane.planned .plan-block");
  const lunch = page.locator(".break-chip.lunch");
  await expect(planned).toHaveCount(0);
  await expect(lunch).toHaveCount(1);
  const before = await get();
  const resizeLunch = async () => {
    const handle = lunch.getByRole("button", {
      name: "Resize Lunch break",
      exact: true,
    });
    await handle.scrollIntoViewIfNeeded();
    const rect = (await handle.boundingBox())!;
    await page.mouse.move(rect.x + rect.width / 2, rect.y + rect.height / 2);
    await page.mouse.down();
    await page.mouse.move(
      rect.x + rect.width / 2,
      rect.y + rect.height / 2 + 35,
      { steps: 5 },
    );
    await page.mouse.up();
    await expect(page.getByRole("dialog")).toBeVisible();
    await expect(planned).toHaveCount(0);
    await expect(page.locator(".review-break")).toContainText("1h 30m");
    await expect(page.locator(".review-break")).toContainText(
      `${clock(start, "UTC")}–${clock(start + 5_400_000, "UTC")}`,
    );
    await expect(
      page.getByRole("dialog").getByRole("checkbox", { name: /^Extend / }),
    ).toHaveCount(0);
    await expect(
      page
        .getByRole("dialog")
        .getByText("Leave unfinished work unscheduled", { exact: true }),
    ).toHaveCount(0);
    await expect(
      page
        .getByRole("dialog")
        .getByText("Leave backlog unscheduled", { exact: true }),
    ).toHaveCount(0);
  };
  await resizeLunch();
  await page.getByRole("button", { name: "Close dialog", exact: true }).click();
  const cancelled = await get();
  expect(cancelled.state.meta.version).toBe(before.state.meta.version);
  expect(cancelled.state.breaks).toEqual(before.state.breaks);
  expect(cancelled.state.tasks).toEqual(before.state.tasks);
  await resizeLunch();
  await page.screenshot({
    path: testInfo.outputPath("open-work-lunch-only-review.png"),
  });
  await applyReviewedSchedule(page);
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(planned).toHaveCount(0);
  await expect(lunch).toHaveAttribute(
    "title",
    new RegExp(`${clock(start, "UTC")}–${clock(start + 5_400_000, "UTC")}`),
  );
  await page.reload();
  await expect(planned).toHaveCount(0);
  await expect(lunch).toHaveCount(1);
  await lunch.dblclick();
  await page.getByRole("button", { name: "Remove break", exact: true }).click();
  await expect(planned).toHaveCount(0);
  await expect(
    page.getByRole("dialog").getByRole("checkbox", { name: /^Extend / }),
  ).toHaveCount(0);
  await applyReviewedSchedule(page);
  await expect(lunch).toHaveCount(0);
  const after = await get();
  expect(after.state.meta.plan).toEqual(before.state.meta.plan);
  expect(after.state.meta.plan.every((block) => block.end <= before.now)).toBe(
    true,
  );
  expect(after.state.tasks).toEqual(before.state.tasks);
  expect(after.state.segments).toEqual(before.state.segments);
  expect(after.state.reports).toEqual(before.state.reports);
  expect(after.state.meta.baseline_blocks).toEqual(
    before.state.meta.baseline_blocks,
  );
  expect(after.state.meta.baseline).toEqual(before.state.meta.baseline);
  await execute({
    kind: "create_task",
    project_id: project.id,
    title: "Explicitly reserved work",
    estimate_seconds: 1800,
    deadline: null,
    planned_start: start + 10_800_000,
    auto_start: false,
    timer_mode: "manual",
    priority: "normal",
  });
  await page.reload();
  const reserved = page
    .locator(".time-lane.planned")
    .getByRole("button", { name: /^Explicitly reserved work, planned/ });
  await reserved.scrollIntoViewIfNeeded();
  await reserved.focus();
  await reserved.press("Shift+ArrowDown");
  await expect(page.getByRole("dialog")).toBeVisible();
  await expect(planned).toHaveCount(1);
  await expect(
    page
      .getByRole("dialog")
      .getByText("Leave backlog unscheduled", { exact: true }),
  ).toHaveCount(0);
  await applyReviewedSchedule(page);
  const adjusted = await get();
  const reservedTask = adjusted.state.tasks.find(
    (t) => t.title === "Explicitly reserved work",
  )!;
  expect(
    adjusted.state.meta.plan.filter((b) => b.task_id !== reservedTask.id),
  ).toEqual(before.state.meta.plan);
  expect(adjusted.state.tasks.filter((t) => t.id !== reservedTask.id)).toEqual(
    before.state.tasks,
  );
  // Deliberate whole-schedule review may still propose backlog. A break/task
  // resize must not opt the user into that broader operation.
  await page
    .getByRole("button", { name: "Review schedule", exact: true })
    .click();
  await expect(
    page
      .getByRole("dialog")
      .getByRole("table", { name: "Schedule changes", exact: true })
      .getByRole("cell", { name: "Leave backlog unscheduled", exact: true }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Close dialog", exact: true }).click();
  expect((await get()).state.meta.plan).toEqual(adjusted.state.meta.plan);
});

test("dragging a new ticket never appends untracked minutes to another task", async ({
  page,
}, testInfo) => {
  await page.emulateMedia({ colorScheme: "dark" });
  let date = localDate(Date.now(), "UTC");
  const request = async (body: Request): Promise<Reply> => {
    const reply: Reply = await (
      await page.request.post("/__openwork", { data: body })
    ).json();
    expect(reply.error).toBeNull();
    return reply;
  };
  const get = async () => (await request({ kind: "snapshot", date })).snapshot!;
  const execute = async (
    action: Extract<Request, { kind: "execute" }>["action"],
  ) =>
    request({
      kind: "execute",
      operation: randomUUID(),
      expected: (await get()).state.meta.version,
      action,
    });
  await execute({ kind: "stop" });
  for (const old of (await get()).state.tasks.filter(
    (t) =>
      t.deleted_at == null && t.status !== "done" && t.status !== "blocked",
  ))
    await execute({
      kind: "update_task",
      id: old.id,
      status: "blocked",
      reason: "Isolate untracked reservation regression",
    });
  await execute({
    kind: "save_calendar",
    calendar: {
      ...(await get()).state.meta.calendar,
      accepted: true,
      timezone: "UTC",
      start_minute: 0,
      end_minute: 1440,
      workdays: [1, 2, 3, 4, 5, 6, 7],
      holidays: [],
      break_start: 0,
      break_end: 0,
    },
  });
  await execute({
    kind: "apply_plan",
    blocks: [],
    anchor: Date.now(),
    reason: "Clear private fixture plan",
  });
  for (const entry of (await get()).state.breaks.filter((b) => !b.archived))
    await execute({
      kind: "apply_timeline",
      edit: { kind: "break", entry: { ...entry, archived: true } },
      anchor: Date.now(),
      extend_deadlines: [],
      reason: "Clear private fixture breaks",
    });
  await execute({
    kind: "create_project",
    name: "Untracked reservation fixture",
    color: "#648ed6",
  });
  const project = (await get()).state.projects.find(
    (p) => p.name === "Untracked reservation fixture",
  )!;
  await page.goto("/");
  const create = async (title: string, earlier: boolean) => {
    await page
      .locator(".window-chrome")
      .getByRole("button", { name: "New task", exact: true })
      .click();
    await page.getByLabel("Task name", { exact: true }).fill(title);
    await page.getByLabel("Project", { exact: true }).selectOption(project.id);
    await page
      .getByLabel("Remaining effort · minutes", { exact: true })
      .fill("60");
    await taskDateTime(page, "Start").fill(
      localInput(Date.now() - 60_000, "UTC"),
    );
    if (earlier) {
      await page.getByLabel("Auto-start timer", { exact: true }).uncheck();
      await page
        .getByLabel("Task type", { exact: true })
        .selectOption("manual");
    }
    await page
      .getByRole("button", { name: "Create task", exact: true })
      .click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    return (await get()).state.tasks.find((t) => t.title === title)!;
  };
  const earlier = await create("Earlier untracked work", true);
  const ticket = await create("New ticket to extend", false);
  const before = await get();
  const earlierBlocks = before.state.meta.plan.filter(
    (b) => b.task_id === earlier.id,
  );
  expect(earlierBlocks).toHaveLength(1);
  expect(earlierBlocks[0].start).toBeLessThan(before.now);
  expect(before.active).toBeNull();
  expect(
    before.state.segments.filter((s) => s.activity.task_id === earlier.id),
  ).toHaveLength(0);
  const firstTicketBlock = before.state.meta.plan.find(
    (b) => b.task_id === ticket.id,
  )!;
  expect(firstTicketBlock.start).toBe(earlierBlocks[0].end);
  date = localDate(firstTicketBlock.start, "UTC");
  await page.getByLabel("Timeline date", { exact: true }).fill(date);
  const card = page.locator(".time-lane.planned").getByRole("button", {
    name: /^New ticket to extend, planned/,
    includeHidden: true,
  });
  const resize = async (pixels: number) => {
    const handle = card.getByRole("button", {
      name: "Resize New ticket to extend",
      exact: true,
    });
    await handle.scrollIntoViewIfNeeded();
    const rect = (await handle.boundingBox())!;
    const priorHeight = (await card.boundingBox())!.height;
    await page.mouse.move(rect.x + rect.width / 2, rect.y + rect.height / 2);
    await page.mouse.down();
    await page.mouse.move(
      rect.x + rect.width / 2,
      rect.y + rect.height / 2 + pixels,
      { steps: 5 },
    );
    await page.mouse.up();
    await expect(page.getByRole("dialog")).toBeVisible();
    expect((await card.boundingBox())!.height).toBeGreaterThan(
      priorHeight + pixels - 3,
    );
    expect(
      (await get()).state.meta.plan.filter((b) => b.task_id === earlier.id),
    ).toEqual(earlierBlocks);
    const expectedCards = earlierBlocks.filter(
      (b) => localDate(b.start, "UTC") === date,
    ).length;
    await expect(
      page.locator(".time-lane.planned").getByRole("button", {
        name: /^Earlier untracked work, planned/,
        includeHidden: true,
      }),
    ).toHaveCount(expectedCards);
  };
  await resize(35);
  await page.getByRole("button", { name: "Close dialog", exact: true }).click();
  expect((await get()).state.meta.plan).toEqual(before.state.meta.plan);
  let expectedEnd = firstTicketBlock.end;
  for (const pixels of [35, 17.5]) {
    await resize(pixels);
    const extend = page.getByRole("checkbox", {
      name: /Extend New ticket to extend to/,
    });
    if (await extend.isVisible()) await extend.check();
    await applyReviewedSchedule(page);
    await expect(page.getByRole("dialog")).toHaveCount(0);
    expectedEnd += (pixels / 70) * 3_600_000;
    const after = await get();
    expect(
      after.state.meta.plan.filter((b) => b.task_id === earlier.id),
    ).toEqual(earlierBlocks);
    expect(
      after.state.meta.plan.filter((b) => b.task_id === ticket.id),
    ).toHaveLength(1);
    expect(
      after.state.meta.plan.find((b) => b.task_id === ticket.id)!.end,
    ).toBe(expectedEnd);
    expect(after.state.tasks.find((t) => t.id === earlier.id)).toEqual(
      before.state.tasks.find((t) => t.id === earlier.id),
    );
    expect(
      after.state.tasks.find((t) => t.id === ticket.id)!.original_deadline,
    ).toBe(ticket.original_deadline);
    expect(after.state.segments).toEqual(before.state.segments);
    expect(after.state.reports).toEqual(before.state.reports);
    expect(after.state.meta.baseline_blocks).toEqual(
      before.state.meta.baseline_blocks,
    );
    await page.reload();
    await expect(card).toHaveCount(1);
  }
  await card.scrollIntoViewIfNeeded();
  await page.screenshot({
    path: testInfo.outputPath("open-work-new-ticket-resize.png"),
  });
});

test("fixed coffee breaks have accurate visual boundaries beside the displaced task", async ({
  page,
}, testInfo) => {
  await page.emulateMedia({ colorScheme: "dark" });
  const date = localDate(Date.now() + 7 * 86_400_000, "UTC");
  const request = async (body: Request): Promise<Reply> => {
    const reply: Reply = await (
      await page.request.post("/__openwork", { data: body })
    ).json();
    expect(reply.error).toBeNull();
    return reply;
  };
  const get = async () => (await request({ kind: "snapshot", date })).snapshot!;
  const execute = async (
    action: Extract<Request, { kind: "execute" }>["action"],
  ) =>
    request({
      kind: "execute",
      operation: randomUUID(),
      expected: (await get()).state.meta.version,
      action,
    });
  await execute({ kind: "stop" });
  for (const old of (await get()).state.tasks.filter(
    (t) =>
      t.deleted_at == null && t.status !== "done" && t.status !== "blocked",
  ))
    await execute({
      kind: "update_task",
      id: old.id,
      status: "blocked",
      reason: "Isolate visual break fixture",
    });
  await execute({
    kind: "save_calendar",
    calendar: {
      ...(await get()).state.meta.calendar,
      accepted: true,
      timezone: "UTC",
      start_minute: 0,
      end_minute: 1440,
      workdays: [1, 2, 3, 4, 5, 6, 7],
      holidays: [],
      break_start: 0,
      break_end: 0,
    },
  });
  await execute({
    kind: "apply_plan",
    blocks: [],
    anchor: Date.now(),
    reason: "Clear private fixture plan",
  });
  for (const entry of (await get()).state.breaks.filter((b) => !b.archived))
    await execute({
      kind: "apply_timeline",
      edit: { kind: "break", entry: { ...entry, archived: true } },
      anchor: Date.now(),
      extend_deadlines: [],
      reason: "Clear private fixture breaks",
    });
  await execute({
    kind: "create_project",
    name: "Coffee boundary fixture",
    color: "#648ed6",
  });
  const project = (await get()).state.projects.find(
    (p) => p.name === "Coffee boundary fixture",
  )!;
  const start = Date.parse(`${date}T11:06:18Z`);
  await execute({
    kind: "create_task",
    project_id: project.id,
    title: "Work around coffee",
    estimate_seconds: 3600,
    deadline: start + 3600000,
    priority: "normal",
  });
  const task = (await get()).state.tasks.find(
    (t) => t.title === "Work around coffee",
  )!;
  const scheduled = (
    await request({ kind: "schedule_task", task_id: task.id, start })
  ).preview!;
  await execute({
    kind: "apply_timeline",
    edit: scheduled.edit!,
    extend_deadlines: [],
    anchor: scheduled.anchor,
    reason: "Accept private coffee fixture",
  });
  const before = await get();
  await page.goto("/");
  await page.getByLabel("Timeline date", { exact: true }).fill(date);
  await selectBreakPreset(page, "Coffee 20m");
  await taskDateTime(page, "Start").fill(`${date}T11:30`);
  await page
    .getByLabel("Keep break time; move remaining work later", { exact: true })
    .check();
  await page
    .getByRole("button", { name: "Preview break", exact: true })
    .click();
  const cards = page.locator(".time-lane.planned").getByRole("button", {
    name: /^Work around coffee, planned/,
    includeHidden: true,
  });
  const coffee = page.locator(".break-chip.coffee");
  const checkGeometry = async (scale: number, breakMinutes = 20) => {
    await expect.poll(() => cards.count()).toBeGreaterThanOrEqual(2);
    const geometry = await cards.evaluateAll((elements) =>
      elements.map((element) => {
        const rect = element.getBoundingClientRect();
        return { top: rect.top, bottom: rect.bottom, height: rect.height };
      }),
    );
    const pause = (await coffee.boundingBox())!;
    expect(geometry.length).toBeGreaterThanOrEqual(2);
    // The pre-break card must end where coffee starts, and coffee where work resumes.
    expect(geometry[0].bottom).toBeLessThanOrEqual(pause.y + 0.1);
    expect(pause.y + pause.height).toBeLessThanOrEqual(geometry[1].top + 0.1);
    for (const span of geometry)
      expect(
        span.bottom <= pause.y + 0.1 ||
          span.top >= pause.y + pause.height - 0.1,
      ).toBe(true);
    expect(pause.height).toBeCloseTo((breakMinutes / 60) * scale, 1);
  };
  await expect(page.getByRole("dialog")).toBeVisible();
  await checkGeometry(70);
  expect((await get()).state.meta.plan).toEqual(before.state.meta.plan);
  await page
    .getByLabel("Break overlap behavior", { exact: true })
    .selectOption("after_task");
  await expect(cards).toHaveCount(1);
  await expect(coffee).toHaveAttribute("title", /12:06–12:26/);
  const continuous = (await cards.boundingBox())!;
  expect((await coffee.boundingBox())!.y).toBeCloseTo(
    continuous.y + continuous.height,
    1,
  );
  await page
    .getByLabel("Break overlap behavior", { exact: true })
    .selectOption("at_time");
  await expect(cards).toHaveCount(2);
  await checkGeometry(70);
  await page.getByRole("button", { name: "Close dialog", exact: true }).click();
  await expect(cards).toHaveCount(1);
  await selectBreakPreset(page, "Coffee 20m");
  await taskDateTime(page, "Start").fill(`${date}T11:30`);
  await page
    .getByLabel("Keep break time; move remaining work later", { exact: true })
    .check();
  await page
    .getByRole("button", { name: "Preview break", exact: true })
    .click();
  await applyReviewedSchedule(page);
  const after = await get();
  const work = after.state.meta.plan.filter((b) => b.task_id === task.id);
  const pause = after.state.breaks.find(
    (b) => b.break_type === "coffee" && !b.archived,
  )!;
  expect(work).toHaveLength(2);
  expect(work[0].start).toBe(start);
  expect(work[0].end).toBe(pause.start);
  expect(work[1].start).toBe(pause.end);
  expect(work[1].end).toBe(start + 80 * 60000);
  expect(work.reduce((sum, b) => sum + b.end - b.start, 0)).toBe(3600000);
  expect(after.state.tasks.find((t) => t.id === task.id)).toEqual(
    before.state.tasks.find((t) => t.id === task.id),
  );
  expect(after.state.segments).toEqual(before.state.segments);
  expect(after.state.reports).toEqual(before.state.reports);
  expect(after.state.meta.baseline_blocks).toEqual(
    before.state.meta.baseline_blocks,
  );
  await checkGeometry(70);
  await coffee.scrollIntoViewIfNeeded();
  await page.screenshot({
    path: testInfo.outputPath("open-work-coffee-boundaries.png"),
  });
  await page.reload();
  await page.getByLabel("Timeline date", { exact: true }).fill(date);
  await expect(cards).toHaveCount(2);
  await checkGeometry(70);
  await page.getByRole("button", { name: "Week", exact: true }).click();
  await expect(cards).toHaveCount(2);
  await checkGeometry(35);
  await coffee.scrollIntoViewIfNeeded();
  await page.screenshot({
    path: testInfo.outputPath("open-work-coffee-week.png"),
  });
  await page.getByRole("button", { name: "Day", exact: true }).click();
  await coffee.focus();
  await coffee.press("Shift+ArrowDown");
  await expect(page.getByRole("dialog")).toBeVisible();
  await checkGeometry(70, 25);
  await page.getByRole("button", { name: "Close dialog", exact: true }).click();
  await checkGeometry(70);
  // Also keep a sub-minute prefix selectable, with a visible time marker instead of inflating it.
  await coffee.dblclick();
  await taskDateTime(page, "Start").fill(`${date}T11:07`);
  await page
    .getByRole("button", { name: "Preview break", exact: true })
    .click();
  await applyReviewedSchedule(page);
  await checkGeometry(70);
  await expect(cards.first()).toContainText("Work around coffee");
  await cards.first().focus();
  await cards.first().press("Enter");
  await expect(page.getByRole("dialog")).toContainText("Adjust task time");
  await page.getByRole("button", { name: "Close dialog", exact: true }).click();
  const tinySaved = (await get()).state.meta.plan;
  const handle = cards
    .first()
    .getByRole("button", { name: "Resize Work around coffee", exact: true });
  await handle.scrollIntoViewIfNeeded();
  const rect = (await handle.boundingBox())!;
  await page.mouse.move(rect.x + rect.width / 2, rect.y + rect.height / 2);
  await page.mouse.down();
  await page.mouse.move(
    rect.x + rect.width / 2,
    rect.y + rect.height / 2 + 70 / 6,
    { steps: 3 },
  );
  await page.mouse.up();
  await expect(page.getByRole("dialog")).toContainText("Requested end: 11:17");
  await checkGeometry(70);
  await page.getByRole("button", { name: "Close dialog", exact: true }).click();
  expect((await get()).state.meta.plan).toEqual(tinySaved);
  await page.screenshot({
    path: testInfo.outputPath("open-work-coffee-short-span.png"),
  });
  expect((await get()).state.segments).toEqual(before.state.segments);
});

test("planned-finish timers follow resizing and coffee while Actual records only elapsed work", async ({
  page,
}, testInfo) => {
  test.setTimeout(90000);
  await page.emulateMedia({ colorScheme: "dark" });
  let date = localDate(Date.now(), "UTC");
  const request = async (body: Request): Promise<Reply> => {
    const reply: Reply = await (
      await page.request.post("/__openwork", { data: body })
    ).json();
    expect(reply.error).toBeNull();
    return reply;
  };
  const get = async () => (await request({ kind: "snapshot", date })).snapshot!;
  const execute = async (
    action: Extract<Request, { kind: "execute" }>["action"],
  ) =>
    request({
      kind: "execute",
      operation: randomUUID(),
      expected: (await get()).state.meta.version,
      action,
    });
  await execute({ kind: "stop" });
  for (const old of (await get()).state.tasks.filter(
    (t) =>
      t.deleted_at == null && t.status !== "done" && t.status !== "blocked",
  ))
    await execute({
      kind: "update_task",
      id: old.id,
      status: "blocked",
      reason: "Isolate planned finish fixture",
    });
  await execute({
    kind: "save_calendar",
    calendar: {
      ...(await get()).state.meta.calendar,
      accepted: true,
      timezone: "UTC",
      start_minute: 0,
      end_minute: 1440,
      workdays: [1, 2, 3, 4, 5, 6, 7],
      holidays: [],
      break_start: 0,
      break_end: 0,
    },
  });
  await execute({
    kind: "apply_plan",
    blocks: [],
    anchor: Date.now(),
    reason: "Clear private plan",
  });
  for (const entry of (await get()).state.breaks.filter((b) => !b.archived))
    await execute({
      kind: "apply_timeline",
      edit: { kind: "break", entry: { ...entry, archived: true } },
      anchor: Date.now(),
      extend_deadlines: [],
      reason: "Clear private break fixture",
    });
  await execute({
    kind: "create_project",
    name: "Planned finish fixture",
    color: "#648ed6",
  });
  const project = (await get()).state.projects.find(
    (p) => p.name === "Planned finish fixture",
  )!;
  const futureDate = localDate(Date.now() + 7 * 86400000, "UTC");
  date = futureDate;
  await page.goto("/");
  await page.getByLabel("Timeline date", { exact: true }).fill(date);
  const create = async (
    title: string,
    start: string,
    minutes: string,
    autoStart: boolean,
  ) => {
    await page
      .locator(".window-chrome")
      .getByRole("button", { name: "New task", exact: true })
      .click();
    const dialog = page.getByRole("dialog");
    await expect(dialog.getByLabel("Task type", { exact: true })).toHaveValue(
      "planned",
    );
    await dialog.getByLabel("Task name", { exact: true }).fill(title);
    await dialog
      .getByLabel("Project", { exact: true })
      .selectOption(project.id);
    await taskDateTime(dialog, "Start").fill(start);
    await dialog
      .getByLabel("Remaining effort · minutes", { exact: true })
      .fill(minutes);
    if (!autoStart)
      await dialog.getByLabel("Auto-start timer", { exact: true }).uncheck();
    await dialog
      .getByRole("button", { name: "Create task", exact: true })
      .click();
    await expect(dialog).toHaveCount(0);
    return (await get()).state.tasks.find((t) => t.title === title)!;
  };
  const task = await create(
    "Work through coffee",
    `${date}T11:00`,
    "60",
    false,
  );
  const before = await get();
  const card = page
    .locator(".time-lane.planned")
    .getByRole("button", { name: /^Work through coffee, planned/ });
  await card.scrollIntoViewIfNeeded();
  await card.press("Shift+ArrowDown");
  await expect(
    page.getByRole("checkbox", {
      name: "Update remaining effort to match planned work",
      exact: true,
    }),
  ).toBeChecked();
  await page.getByRole("button", { name: "Close dialog", exact: true }).click();
  expect((await get()).state.meta.plan).toEqual(before.state.meta.plan);
  const handle = card.getByRole("button", {
    name: "Resize Work through coffee",
    exact: true,
  });
  const rect = (await handle.boundingBox())!;
  await page.mouse.move(rect.x + rect.width / 2, rect.y + rect.height / 2);
  await page.mouse.down();
  await page.mouse.move(
    rect.x + rect.width / 2,
    rect.y + rect.height / 2 + 35,
    { steps: 4 },
  );
  await page.mouse.up();
  await expect(page.getByRole("dialog")).toContainText(
    "Remaining effort for Work through coffee: 1h 30m",
  );
  await expect(
    page.getByRole("checkbox", { name: /^Extend Work through coffee/ }),
  ).not.toBeChecked();
  await applyReviewedSchedule(page);
  let state = await get();
  expect(
    state.state.tasks.find((t) => t.id === task.id)!.estimate_seconds,
  ).toBe(5400);
  expect(state.state.tasks.find((t) => t.id === task.id)!.deadline).toBe(
    task.deadline,
  );
  const baseline = state.state.meta.baseline_blocks;
  await selectBreakPreset(page, "Coffee 20m");
  await taskDateTime(page, "Start").fill(`${date}T11:30`);
  await page
    .getByLabel("Keep break time; move remaining work later", { exact: true })
    .check();
  await page
    .getByRole("button", { name: "Preview break", exact: true })
    .click();
  await applyReviewedSchedule(page);
  state = await get();
  const plannedEnd = Math.max(
    ...state.state.meta.plan
      .filter((b) => b.task_id === task.id)
      .map((b) => b.end),
  );
  expect(plannedEnd).toBe(Date.parse(`${date}T12:50:00Z`));
  expect(
    state.state.tasks.find((t) => t.id === task.id)!.estimate_seconds,
  ).toBe(5400);
  expect(state.state.tasks.find((t) => t.id === task.id)!.deadline).toBe(
    task.deadline,
  );
  expect(
    state.state.tasks.find((t) => t.id === task.id)!.original_seconds,
  ).toBe(3600);
  expect(state.state.segments).toEqual(before.state.segments);
  expect(state.state.meta.baseline_blocks).toEqual(baseline);
  await page.reload();
  await page.getByLabel("Timeline date", { exact: true }).fill(date);
  const sidebar = page.getByRole("complementary", {
    name: "Workspace navigation",
    exact: true,
  });
  await searchSidebar(page, task.title);
  await sidebar.getByRole("button", { name: task.title, exact: true }).click();
  const inspector = page.getByRole("complementary", {
    name: "Task inspector",
    exact: true,
  });
  await inspector.getByText("Details", { exact: true }).click();
  await expect(inspector).toContainText("Auto-stop at planned finish");
  await expect(
    inspector
      .locator(".properties > div")
      .filter({ has: page.getByText("Timer stops", { exact: true }) }),
  ).toContainText("12:50");
  await sidebar.getByLabel("Find a task", { exact: true }).fill("");
  date = localDate(Date.now(), "UTC");
  await page.getByLabel("Timeline date", { exact: true }).fill(date);
  const liveTask = await create(
    "Live planned timer",
    localInput(Date.now() - 60000, "UTC"),
    "1",
    true,
  );
  await expect
    .poll(async () => (await get()).active?.activity.task_id)
    .toBe(liveTask.id);
  const liveCard = page
    .locator(".time-lane.planned")
    .getByRole("button", { name: /^Live planned timer, planned/ });
  await liveCard.scrollIntoViewIfNeeded();
  await liveCard.press("Enter");
  await page
    .getByLabel("Reserved duration · minutes", { exact: true })
    .fill("0.5");
  await page
    .getByRole("button", { name: "Review change", exact: true })
    .click();
  await applyReviewedSchedule(page);
  state = await get();
  const cutoff = Math.max(
    ...state.state.meta.plan
      .filter((b) => b.task_id === liveTask.id)
      .map((b) => b.end),
  );
  expect(cutoff).toBeLessThan(liveTask.deadline!);
  const running = state.active!;
  expect(running.end).toBeNull();
  await expect(
    page.getByRole("region", { name: "Activity timer", exact: true }),
  ).toContainText(/Stops \d{2}:\d{2}/);
  // Start a planned coffee explicitly. Its actual record starts now, not at the future reservation.
  await page.getByLabel("Timeline date", { exact: true }).fill(futureDate);
  const coffee = page.locator(".break-chip.coffee");
  await coffee.scrollIntoViewIfNeeded();
  await coffee.dblclick();
  await page
    .getByRole("button", { name: "Start Coffee now", exact: true })
    .click();
  await expect
    .poll(async () => (await get()).active?.activity.category)
    .toBe("break");
  const onBreak = await get();
  const breakStart = onBreak.active!.start;
  const stoppedWork = onBreak.state.segments.find((s) => s.id === running.id)!;
  expect(stoppedWork.end).toBe(breakStart);
  expect(breakStart).toBeLessThan(cutoff);
  await page.getByLabel("Timeline date", { exact: true }).fill(date);
  await expect
    .poll(async () => (await get()).now)
    .toBeGreaterThan(breakStart + 1000);
  const notice = page.getByRole("status");
  await expect(notice).toContainText("Schedule updated");
  const noticeBox = (await notice.boundingBox())!;
  const timerBox = (await page
    .getByRole("region", { name: "Activity timer" })
    .boundingBox())!;
  expect(timerBox.y + timerBox.height).toBeLessThan(noticeBox.y);
  await page
    .getByRole("button", { name: "Resume previous", exact: true })
    .click();
  await expect
    .poll(async () => (await get()).active?.activity.task_id)
    .toBe(liveTask.id);
  const resumed = await get();
  expect(resumed.active!.start).toBeGreaterThan(breakStart);
  expect(resumed.state.tasks.find((t) => t.id === liveTask.id)!.deadline).toBe(
    liveTask.deadline,
  );
  await page.screenshot({
    path: testInfo.outputPath("open-work-planned-finish-timer.png"),
  });
  await expect
    .poll(async () => (await get()).active, { timeout: 40000 })
    .toBeNull();
  const finished = await get();
  const records = finished.state.segments.filter(
    (s) => s.activity.task_id === liveTask.id && !s.superseded,
  );
  expect(records).toHaveLength(2);
  expect(records[1].end).toBe(cutoff);
  expect(records.reduce((sum, s) => sum + s.end! - s.start, 0)).toBeLessThan(
    cutoff - running.start,
  );
  expect(finished.state.tasks.find((t) => t.id === liveTask.id)!.status).toBe(
    "open",
  );
  expect(finished.state.tasks.find((t) => t.id === liveTask.id)!.deadline).toBe(
    liveTask.deadline,
  );
  expect(finished.state.reports).toEqual(before.state.reports);
  await page.reload();
  expect(
    (await get()).state.segments.filter(
      (s) => s.activity.task_id === liveTask.id && !s.superseded,
    ),
  ).toEqual(records);
});

test("task clocks retain earlier work and pause for interruptions without counting planned time", async ({
  page,
}, testInfo) => {
  test.setTimeout(90000);
  await page.emulateMedia({ colorScheme: "dark" });
  const date = localDate(Date.now(), "UTC");
  const request = async (body: Request): Promise<Reply> => {
    const reply: Reply = await (
      await page.request.post("/__openwork", { data: body })
    ).json();
    expect(reply.error).toBeNull();
    return reply;
  };
  const get = async () => (await request({ kind: "snapshot", date })).snapshot!;
  const execute = async (
    action: Extract<Request, { kind: "execute" }>["action"],
  ) =>
    request({
      kind: "execute",
      operation: randomUUID(),
      expected: (await get()).state.meta.version,
      action,
    });
  await execute({ kind: "stop" });
  await execute({
    kind: "save_calendar",
    calendar: {
      ...(await get()).state.meta.calendar,
      accepted: true,
      timezone: "UTC",
      start_minute: 0,
      end_minute: 1440,
      workdays: [1, 2, 3, 4, 5, 6, 7],
      holidays: [],
      break_start: 0,
      break_end: 0,
    },
  });
  await execute({
    kind: "create_project",
    name: "Task timer fixture",
    color: "#648ed6",
  });
  const project = (await get()).state.projects.find(
    (p) => p.name === "Task timer fixture",
  )!;
  const title = "Review local task timing";
  await page.goto("/");
  await page
    .locator(".window-chrome")
    .getByRole("button", { name: "New task", exact: true })
    .click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Task name", { exact: true }).fill(title);
  await dialog.getByLabel("Project", { exact: true }).selectOption(project.id);
  await dialog.getByLabel("Task type", { exact: true }).selectOption("manual");
  await dialog.getByLabel("Auto-start timer", { exact: true }).uncheck();
  await dialog
    .getByRole("button", { name: "Create task", exact: true })
    .click();
  await expect(dialog).toHaveCount(0);
  const task = (await get()).state.tasks.find((t) => t.title === title)!;
  const activity = {
    task_id: task.id,
    project_id: project.id,
    title,
    category: "focus",
    notes: "",
  };
  const yesterday = Date.parse(`${date}T09:00:00Z`) - 86400000;
  await execute({
    kind: "manual",
    activity,
    start: yesterday,
    end: yesterday + 20_600,
    approximate: false,
    replace_overlaps: false,
    reason: "Measured private history",
  });
  await execute({
    kind: "manual",
    activity,
    start: yesterday + 60_000,
    end: yesterday + 70_000,
    approximate: true,
    replace_overlaps: false,
    reason: "Approximate private history",
  });
  await page.reload();
  await searchSidebar(page, title);
  await page
    .getByRole("navigation", { name: "Workspace views" })
    .getByRole("button", { name: /^Tasks/ })
    .click();
  const table = page.getByRole("region", { name: "Task list", exact: true });
  const row = table.getByRole("row").filter({
    has: page.locator(".task-row-title").filter({ hasText: title }),
  });
  await row.locator(".task-row-title").click();
  const inspector = page.getByRole("complementary", {
    name: "Task inspector",
    exact: true,
  });
  const sidebar = page.getByRole("complementary", {
    name: "Workspace navigation",
    exact: true,
  });
  const total = (scope: ReturnType<Page["locator"]>) =>
    scope.getByLabel(`Total time spent on ${title}`, { exact: true });
  await expect(total(row)).toHaveText("00:00:30");
  await expect(total(inspector)).toHaveText("00:00:30");
  await expect(total(sidebar)).toHaveText("00:00:30");
  await expect(row).toContainText("Includes 00:00:10 approximate");
  const before = await get();
  const plan = before.state.meta.plan;
  await row
    .getByRole("button", { name: `Resume ${title} in task list`, exact: true })
    .click();
  const liveStart = (await get()).active!.start;
  await expect
    .poll(async () => (await get()).now)
    .toBeGreaterThan(liveStart + 2000);
  await expect(
    row.getByLabel(`Current session for ${title}`, { exact: true }),
  ).not.toHaveText("00:00:00");
  // Read all clocks in one browser frame so a second boundary cannot race these comparisons.
  const clocks = await page
    .getByLabel(`Total time spent on ${title}`, { exact: true })
    .allTextContents();
  expect(new Set(clocks).size).toBe(1);
  expect(clocks).toHaveLength(3);
  await page
    .getByRole("region", { name: "Activity timer", exact: true })
    .getByRole("button", { name: "Interrupt", exact: true })
    .click();
  await dialog
    .getByLabel("What needs your attention?", { exact: true })
    .fill("Coffee pause");
  await dialog
    .getByRole("combobox", { name: "Kind", exact: true })
    .selectOption("break");
  await dialog
    .getByRole("button", { name: "Start interruption", exact: true })
    .click();
  await expect(dialog).toHaveCount(0);
  const paused = await get();
  const pausedTotal =
    paused.task_times[task.id]!.confirmed_millis +
    paused.task_times[task.id]!.approximate_millis;
  const format = (millis: number) =>
    [
      Math.floor(millis / 3600000),
      Math.floor(millis / 60000) % 60,
      Math.floor(millis / 1000) % 60,
    ]
      .map((v) => String(v).padStart(2, "0"))
      .join(":");
  await expect(total(row)).toHaveText(format(pausedTotal));
  await expect
    .poll(async () => (await get()).now)
    .toBeGreaterThan(paused.now + 2000);
  await expect(total(row)).toHaveText(format(pausedTotal));
  await expect(
    row.getByLabel(`Current session for ${title}`, { exact: true }),
  ).toHaveCount(0);
  await page
    .getByRole("button", { name: "Resume previous", exact: true })
    .click();
  const resumed = await get();
  expect(resumed.active!.activity.task_id).toBe(task.id);
  expect(resumed.active!.start).toBeGreaterThan(paused.active!.start);
  await expect
    .poll(async () => (await get()).now)
    .toBeGreaterThan(resumed.active!.start + 2000);
  await row.scrollIntoViewIfNeeded();
  await page.screenshot({
    path: testInfo.outputPath("open-work-task-clocks.png"),
  });
  // Check the compact desktop layout while every task clock is visible.
  await page.setViewportSize({ width: 1000, height: 700 });
  await row.scrollIntoViewIfNeeded();
  await expect(
    row.getByRole("button", {
      name: `Stop ${title} in task list`,
      exact: true,
    }),
  ).toBeInViewport();
  expect(
    await table.evaluate(
      (element) => element.scrollWidth <= element.clientWidth + 1,
    ),
  ).toBe(true);
  await page.screenshot({
    path: testInfo.outputPath("open-work-task-clocks-compact.png"),
  });
  await row
    .getByRole("button", { name: `Stop ${title} in task list`, exact: true })
    .click();
  await page.setViewportSize({ width: 1440, height: 1000 });
  const stopped = await get();
  expect(stopped.active).toBeNull();
  expect(stopped.state.meta.plan).toEqual(plan);
  const finalTotal =
    stopped.task_times[task.id]!.confirmed_millis +
    stopped.task_times[task.id]!.approximate_millis;
  const taskSessions = stopped.state.segments.filter(
    (s) => s.activity.task_id === task.id && !s.superseded,
  );
  expect(taskSessions).toHaveLength(2);
  expect(finalTotal).toBe(
    30_600 + taskSessions.reduce((sum, s) => sum + s.end! - s.start, 0),
  );
  await page.reload();
  await page
    .getByRole("navigation", { name: "Workspace views" })
    .getByRole("button", { name: /^Tasks/ })
    .click();
  await expect(total(row)).toHaveText(format(finalTotal));
  await expect(total(inspector)).toHaveText(format(finalTotal));
  // A different viewed day still shows all-date totals, never its planned duration.
  await page
    .getByLabel("Timeline date", { exact: true })
    .fill(localDate(Date.now() + 2 * 86400000, "UTC"));
  await expect(total(row)).toHaveText(format(finalTotal));
  expect(
    (await get()).state.tasks.find((t) => t.id === task.id)!.estimate_seconds,
  ).toBe(task.estimate_seconds);
});

test("schedule review stays concise while keeping conflicts and deadline choices explicit", async ({
  page,
}, testInfo) => {
  const date = localDate(Date.now() + 7 * 86400000, "UTC");
  const request = async (body: Request): Promise<Reply> => {
    const reply: Reply = await (
      await page.request.post("/__openwork", { data: body })
    ).json();
    expect(reply.error).toBeNull();
    return reply;
  };
  const get = async () => (await request({ kind: "snapshot", date })).snapshot!;
  const execute = async (
    action: Extract<Request, { kind: "execute" }>["action"],
  ) =>
    request({
      kind: "execute",
      operation: randomUUID(),
      expected: (await get()).state.meta.version,
      action,
    });
  await execute({ kind: "stop" });
  for (const task of (await get()).state.tasks.filter(
    (t) =>
      t.deleted_at == null && t.status !== "done" && t.status !== "blocked",
  ))
    await execute({
      kind: "update_task",
      id: task.id,
      status: "blocked",
      reason: "Isolate compact review fixture",
    });
  await execute({
    kind: "save_calendar",
    calendar: {
      ...(await get()).state.meta.calendar,
      accepted: true,
      timezone: "UTC",
      start_minute: 0,
      end_minute: 1440,
      workdays: [1, 2, 3, 4, 5, 6, 7],
      holidays: [],
      break_start: 0,
      break_end: 0,
    },
  });
  await execute({
    kind: "apply_plan",
    blocks: [],
    anchor: Date.now(),
    reason: "Clear private review plan",
  });
  for (const entry of (await get()).state.breaks.filter((b) => !b.archived))
    await execute({
      kind: "apply_timeline",
      edit: { kind: "break", entry: { ...entry, archived: true } },
      anchor: Date.now(),
      extend_deadlines: [],
      reason: "Clear private review breaks",
    });
  await execute({
    kind: "create_project",
    name: "Compact review fixture",
    color: "#648ed6",
  });
  const project = (await get()).state.projects.find(
    (p) => p.name === "Compact review fixture",
  )!;
  const start = Date.parse(`${date}T11:00:00Z`);
  for (const [title, offset] of [
    ["Draft summary", 0],
    ["Review export", 60],
  ] as const)
    await execute({
      kind: "create_task",
      project_id: project.id,
      title,
      estimate_seconds: 1800,
      deadline: start + (offset + 30) * 60000,
      priority: "normal",
      timer_mode: "manual",
      auto_start: false,
      planned_start: start + offset * 60000,
    });
  const before = await get();
  const task = before.state.tasks.find((t) => t.title === "Draft summary")!;
  await page.emulateMedia({ colorScheme: "dark" });
  await page.goto("/");
  await page.getByLabel("Timeline date", { exact: true }).fill(date);
  const card = page
    .locator(".time-lane.planned")
    .getByRole("button", { name: /^Draft summary, planned/ });
  let injectConflict = true;
  await page.route("**/__openwork", async (route) => {
    const body = route.request().postDataJSON() as Request;
    if (body.kind !== "preview_timeline" || !injectConflict)
      return route.continue();
    const response = await route.fetch();
    const reply: Reply = await response.json();
    reply.preview!.conflicts = [
      "Planned reservations overlap",
      "Planned reservations overlap",
    ];
    await route.fulfill({ response, json: reply });
  });
  await card.scrollIntoViewIfNeeded();
  await card.press("Shift+ArrowDown");
  const dialog = page.getByRole("dialog");
  await expect(
    dialog.getByRole("heading", { name: "Review changes", exact: true }),
  ).toBeVisible();
  await expect(dialog.getByRole("alert")).toHaveCount(1);
  await expect(dialog.getByRole("alert")).toHaveText(
    "Tasks overlap. Move one task.",
  );
  await expect(
    dialog.getByRole("button", { name: "Apply", exact: true }),
  ).toBeDisabled();
  await expect(
    dialog.getByRole("table", { name: "Full schedule", exact: true }),
  ).not.toBeVisible();
  await expect(
    dialog.getByRole("table", { name: "Schedule changes", exact: true }),
  ).not.toContainText("Review export");
  expect(
    await dialog
      .locator(".review-details")
      .evaluate((element) => (element as HTMLDetailsElement).open),
  ).toBe(false);
  expect((await dialog.innerText()).trim().split(/\s+/).length).toBeLessThan(
    85,
  );
  await page.screenshot({
    path: testInfo.outputPath("open-work-review-conflict.png"),
  });
  await dialog.locator("summary").click();
  await expect(
    dialog.getByRole("table", { name: "Full schedule", exact: true }),
  ).toBeVisible();
  await expect(
    dialog.getByRole("table", { name: "Full schedule", exact: true }),
  ).toContainText("Review export");
  await taskDateTime(dialog, "Start").expectValue(`${date}T11:00`);
  await taskDateTime(dialog, "End").expectValue(`${date}T11:35`);
  await chooseTime(dialog, "End time", "10:59");
  await dialog
    .getByRole("button", { name: "Update preview", exact: true })
    .click();
  await expect(
    dialog.getByText("End must be after start.", { exact: true }),
  ).toBeVisible();
  await expect(
    dialog.getByRole("button", { name: "Apply", exact: true }),
  ).toHaveCount(0);
  await dialog.getByRole("button", { name: "Cancel", exact: true }).click();
  expect((await get()).state.meta.plan).toEqual(before.state.meta.plan);
  expect((await get()).state.tasks).toEqual(before.state.tasks);
  injectConflict = false;
  await card.press("Shift+ArrowDown");
  await expect(
    dialog.getByRole("button", { name: "Apply", exact: true }),
  ).toBeEnabled();
  await expect(dialog.getByRole("alert")).toHaveCount(0);
  await expect(
    dialog.getByRole("checkbox", {
      name: "Update remaining effort to match planned work",
      exact: true,
    }),
  ).toBeChecked();
  const extend = dialog.getByRole("checkbox", {
    name: /^Extend Draft summary to/,
  });
  await expect(extend).not.toBeChecked();
  await extend.check();
  await expect(dialog.locator(".review-old-due")).toHaveCount(1);
  await expect(
    dialog.getByRole("table", { name: "Schedule changes", exact: true }),
  ).toContainText("11:35");
  expect((await dialog.innerText()).trim().split(/\s+/).length).toBeLessThan(
    85,
  );
  expect((await dialog.boundingBox())!.height).toBeLessThan(530);
  await dialog.screenshot({
    path: testInfo.outputPath("open-work-review-simple.png"),
  });
  await page.setViewportSize({ width: 1000, height: 700 });
  await expect(
    dialog.getByRole("button", { name: "Apply", exact: true }),
  ).toBeInViewport();
  await page.screenshot({
    path: testInfo.outputPath("open-work-review-simple-compact.png"),
  });
  const newDay = localDate(Date.parse(`${date}T12:00:00Z`) + 86_400_000, "UTC");
  await taskDateTime(dialog, "Start").fill(`${newDay}T11:02`);
  await taskDateTime(dialog, "End").fill(`${newDay}T11:37`);
  await dialog
    .getByRole("button", { name: "Update preview", exact: true })
    .click();
  await expect(
    dialog.getByRole("button", { name: "Apply", exact: true }),
  ).toBeEnabled();
  await expect(
    dialog.getByRole("table", { name: "Schedule changes", exact: true }),
  ).toContainText("11:37");
  expect((await get()).state.meta.plan).toEqual(before.state.meta.plan);
  await expect(extend).not.toBeChecked();
  await extend.check();
  await dialog.getByRole("button", { name: "Apply", exact: true }).click();
  await expect(dialog).toHaveCount(0);
  const after = await get();
  const changed = after.state.tasks.find((t) => t.id === task.id)!;
  expect(changed.deadline).toBe(Date.parse(`${newDay}T11:37:00Z`));
  expect(changed.original_deadline).toBe(task.original_deadline);
  expect(changed.estimate_seconds).toBe(35 * 60);
  const booking = after.state.meta.plan.find(
    (block) => block.task_id === task.id,
  )!;
  expect(booking.start).toBe(Date.parse(`${newDay}T11:02:00Z`));
  expect(booking.end).toBe(Date.parse(`${newDay}T11:37:00Z`));
  expect(after.state.segments).toEqual(before.state.segments);
  expect(after.state.reports).toEqual(before.state.reports);
});

test("dragging into occupied time previews and applies a split with optional overtime", async ({
  page,
}, testInfo) => {
  const date = localDate(Date.now() + 28 * 86400000, "UTC");
  const request = async (body: Request): Promise<Reply> => {
    const reply: Reply = await (
      await page.request.post("/__openwork", { data: body })
    ).json();
    expect(reply.error).toBeNull();
    return reply;
  };
  const get = async () => (await request({ kind: "snapshot", date })).snapshot!;
  const execute = async (
    action: Extract<Request, { kind: "execute" }>["action"],
  ) =>
    request({
      kind: "execute",
      operation: randomUUID(),
      expected: (await get()).state.meta.version,
      action,
    });
  await execute({ kind: "stop" });
  for (const task of (await get()).state.tasks.filter(
    (task) =>
      task.deleted_at == null && ["open", "in_progress"].includes(task.status),
  ))
    await execute({
      kind: "update_task",
      id: task.id,
      status: "blocked",
      reason: "Isolate drag review fixture",
    });
  await execute({
    kind: "save_calendar",
    calendar: {
      ...(await get()).state.meta.calendar,
      accepted: true,
      timezone: "UTC",
      start_minute: 9 * 60,
      end_minute: 18 * 60,
      workdays: [1, 2, 3, 4, 5, 6, 7],
      holidays: [],
      break_start: 0,
      break_end: 0,
    },
  });
  await execute({
    kind: "create_project",
    name: "Drag review fixture",
    color: "#648ed6",
  });
  const project = (await get()).state.projects.find(
    (p) => p.name === "Drag review fixture",
  )!;
  const at = (time: string) => Date.parse(`${date}T${time}:00Z`);
  await execute({
    kind: "create_task",
    project_id: project.id,
    title: "Unscheduled forecast fixture",
    estimate_seconds: 1_800_000,
    deadline: null,
    priority: "normal",
  });
  const tomorrowStart = at("10:30") + 86400000;
  await execute({
    kind: "create_task",
    project_id: project.id,
    title: "Tomorrow's booking",
    estimate_seconds: 3600,
    deadline: tomorrowStart + 3600000,
    priority: "normal",
    planned_start: tomorrowStart,
  });
  const booking = (await get()).state.tasks.find(
    (task) => task.title === "Tomorrow's booking",
  )!;
  await execute({
    kind: "edit_task",
    id: booking.id,
    title: booking.title,
    estimate_seconds: 5400,
    low_seconds: null,
    high_seconds: null,
    deadline: booking.deadline,
    status: booking.status,
    reason: "Forecast requires more time than tomorrow's accepted reservation",
  });
  for (const [title, start, due] of [
    ["Move this task", "15:00", "16:00"],
    ["Finish the draft", "17:00", "18:00"],
  ] as const)
    await execute({
      kind: "create_task",
      project_id: project.id,
      title,
      estimate_seconds: 3600,
      deadline: at(due),
      priority: "normal",
      timer_mode: "manual",
      auto_start: false,
      planned_start: at(start),
    });
  const before = await get();
  expect(
    before.forecast.forecasts.find(
      (forecast) => forecast.task_id === booking.id,
    )!.finish,
  ).toBeGreaterThan(tomorrowStart + 5400000);
  const timeline = page.locator(".time-lane.planned");
  const card = (name: string) =>
    timeline.getByRole("button", { name: new RegExp(name) });
  const dialog = page.getByRole("dialog");
  const apply = dialog.getByRole("button", { name: "Apply", exact: true });
  const overtime = dialog.getByRole("checkbox", {
    name: "Extend project hours for this change",
  });
  const drag = async () => {
    const source = card("^Move this task, planned 15:00");
    await source.scrollIntoViewIfNeeded();
    const rect = (await source.boundingBox())!;
    const x = rect.x + rect.width / 2;
    const y = rect.y + rect.height / 2;
    const hour = await timeline
      .locator(".hour-line")
      .nth(1)
      .evaluate((line) => Number.parseFloat(getComputedStyle(line).top));
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x, y + 2.5 * hour, { steps: 8 });
    await page.mouse.up();
    await expect(apply).toBeEnabled();
    await expect(overtime).not.toBeChecked();
    await expect(card("^Move this task, planned 17:30")).toBeAttached();
    await expect(
      card("^Finish the draft, planned 17:00, Part 1 of 2"),
    ).toBeAttached();
    await expect(
      dialog.getByRole("table", { name: "Schedule changes" }),
    ).not.toContainText(booking.title);
  };
  await page.emulateMedia({ colorScheme: "dark" });
  await page.goto("/");
  await page.getByLabel("Timeline date", { exact: true }).fill(date);
  await drag();
  await expect(card("^Finish the draft, planned 18:30")).toHaveCount(0);
  await dialog.getByRole("button", { name: "Cancel", exact: true }).click();
  expect((await get()).state.meta.plan).toEqual(before.state.meta.plan);

  await drag();
  await overtime.click();
  await expect(overtime).toBeChecked();
  await expect(apply).toBeEnabled();
  await expect(
    card("^Finish the draft, planned 18:30, Part 2 of 2"),
  ).toBeAttached();
  await expect(
    dialog.getByRole("row", { name: /Finish the draft/ }),
  ).toContainText("19:00");
  await page.screenshot({
    path: testInfo.outputPath("open-work-drag-review.png"),
  });
  await apply.click();
  await expect(dialog).toHaveCount(0);
  const after = await get();
  const taskId = (title: string) =>
    after.state.tasks.find((t) => t.title === title)!.id;
  const spans = (title: string) =>
    after.state.meta.plan
      .filter((b) => b.task_id === taskId(title))
      .map((b) => [b.start, b.end]);
  expect(spans("Move this task")).toEqual([[at("17:30"), at("18:30")]]);
  expect(spans(booking.title)).toEqual([
    [tomorrowStart, tomorrowStart + 3600000],
  ]);
  expect(after.state.tasks.find((task) => task.id === booking.id)).toEqual(
    before.state.tasks.find((task) => task.id === booking.id),
  );
  expect(spans("Finish the draft")).toEqual([
    [at("17:00"), at("17:30")],
    [at("18:30"), at("19:00")],
  ]);
  expect(after.state.meta.calendar).toEqual(before.state.meta.calendar);
  expect(after.state.projects).toEqual(before.state.projects);
  expect(after.state.segments).toEqual(before.state.segments);
  expect(
    after.state.tasks.find((t) => t.id === taskId("Finish the draft"))!
      .deadline,
  ).toBe(at("18:00"));
  await page.reload();
  await page.getByLabel("Timeline date", { exact: true }).fill(date);
  await expect(card("^Move this task, planned 17:30")).toBeAttached();
  await expect(
    card("^Finish the draft, planned 18:30, Part 2 of 2"),
  ).toBeAttached();
  await page
    .getByLabel("Timeline date", { exact: true })
    .fill(localDate(tomorrowStart, "UTC"));
  await expect(card("^Tomorrow's booking, planned 10:30")).toBeAttached();
});

test("the two-day board uses real reservations and drops changes into review", async ({
  page,
}, testInfo) => {
  await page.emulateMedia({ colorScheme: "dark" });
  const date = localDate(Date.now(), "UTC");
  const next = localDate(Date.now() + 86_400_000, "UTC");
  const request = async (body: Request): Promise<Reply> => {
    const response = await page.request.post("/__openwork", { data: body });
    const reply: Reply = await response.json();
    expect(reply.error).toBeNull();
    return reply;
  };
  const snapshot = async () =>
    (await request({ kind: "snapshot", date })).snapshot!;
  const execute = async (
    action: Extract<Request, { kind: "execute" }>["action"],
  ) =>
    request({
      kind: "execute",
      operation: randomUUID(),
      expected: (await snapshot()).state.meta.version,
      action,
    });
  await execute({ kind: "stop" });
  await execute({
    kind: "save_calendar",
    calendar: {
      ...(await snapshot()).state.meta.calendar,
      timezone: "UTC",
      accepted: true,
      workdays: [1, 2, 3, 4, 5, 6, 7],
      start_minute: 0,
      end_minute: 1440,
      break_start: 0,
      break_end: 0,
      holidays: [],
    },
  });
  await execute({
    kind: "create_project",
    name: "Board fixture",
    color: "#9dbaf7",
  });
  const project = (await snapshot()).state.projects.find(
    (item) => item.name === "Board fixture",
  )!;
  const todayTitle = "Verify release checklist";
  const tomorrowTitle = "Review service metrics";
  await execute({
    kind: "create_task",
    title: todayTitle,
    project_id: project.id,
    estimate_seconds: 1800,
    deadline: null,
    priority: "normal",
    timer_mode: "manual",
    auto_start: false,
  });
  await execute({
    kind: "create_task",
    title: tomorrowTitle,
    project_id: project.id,
    estimate_seconds: 1800,
    deadline: null,
    planned_start: Date.parse(next + "T06:00:00Z"),
    priority: "normal",
    timer_mode: "manual",
    auto_start: false,
  });
  await page.goto("/");
  const board = page.getByRole("region", { name: "Tasks by day" });
  const today = board.getByRole("region", { name: "Today", exact: true });
  const tomorrow = board.getByRole("region", { name: "Tomorrow", exact: true });
  const todayTask = today.getByRole("button", {
    name: "Open " + todayTitle + " details",
  });
  const nextTask = tomorrow.getByRole("button", {
    name: "Open " + tomorrowTitle + " details",
  });
  await expect(todayTask).toBeVisible();
  await expect(nextTask).toBeVisible();
  await expect(today).not.toContainText(tomorrowTitle);
  const timer = page.getByRole("region", { name: "Activity timer" });
  const inspector = page.getByRole("complementary", { name: "Task inspector" });
  await expect(inspector).toHaveCount(0);
  await todayTask.click();
  await expect(
    inspector.getByRole("heading", { name: todayTitle }),
  ).toBeVisible();
  await expect(
    inspector.getByText("Original due", { exact: true }),
  ).toBeHidden();
  await inspector.getByText("Details", { exact: true }).click();
  await expect(
    inspector.getByText("Original due", { exact: true }),
  ).toBeVisible();
  await inspector.getByRole("button", { name: "Close inspector" }).click();
  await expect(inspector).toHaveCount(0);
  await today
    .getByRole("button", { name: "Start " + todayTitle + " on day board" })
    .click();
  await expect(timer).toContainText(todayTitle);
  await page.screenshot({
    path: testInfo.outputPath("open-work-approved-workspace.png"),
  });
  await timer.getByRole("button", { name: "Open focus view" }).click();
  const focus = page.getByRole("dialog");
  await expect(focus.getByRole("heading", { name: todayTitle })).toBeVisible();
  await focus.getByRole("button", { name: "Pause timer" }).click();
  await expect(
    focus.getByRole("button", { name: "Resume timer" }),
  ).toBeVisible();
  await focus.getByRole("button", { name: "Close dialog" }).click();
  await timer.getByRole("button", { name: "Resume timer" }).click();
  await expect(
    timer.getByRole("button", { name: "Pause timer" }),
  ).toBeEnabled();
  await timer.getByRole("button", { name: "Stop current activity" }).click();
  await expect(timer).toContainText("Not tracking");

  const dialog = page.getByRole("dialog");
  await tomorrow.getByRole("button", { name: "Add task for Tomorrow" }).click();
  await expect(taskDateTime(dialog, "Start").date).toHaveValue(next);
  await dialog.getByRole("button", { name: "Close dialog" }).click();

  await page.getByRole("button", { name: "Next day", exact: true }).click();
  await expect(page.getByLabel("Timeline date", { exact: true })).toHaveValue(
    next,
  );
  const scheduled = board.getByRole("button", {
    name: "Open " + tomorrowTitle + " details",
  });
  await expect(scheduled).toBeVisible();
  const plan = page.locator(".time-lane.planned");
  const card = plan.getByRole("button", {
    name: new RegExp(tomorrowTitle + ", planned"),
  });
  await expect(card).toBeVisible();
  const dropHour = page
    .locator(".time-axis > span")
    .getByText("07:00", { exact: true });
  await dropHour.scrollIntoViewIfNeeded();
  const before = await snapshot();
  const dragToSeven = () =>
    scheduled.dragTo(plan, { targetPosition: { x: 50, y: 7 * 70 } });
  await dragToSeven();
  await expect(
    dialog.getByRole("heading", { name: "Review changes", exact: true }),
  ).toBeVisible();
  expect((await snapshot()).state.meta.plan).toEqual(before.state.meta.plan);
  await dialog.getByRole("button", { name: "Cancel", exact: true }).click();
  await dragToSeven();
  await expect(
    dialog.getByRole("heading", { name: "Review changes", exact: true }),
  ).toBeVisible();
  await applyReviewedSchedule(page);
  await expect(card).toHaveAccessibleName(/planned 07:00/);
  const after = await snapshot();
  expect(after.state.segments).toEqual(before.state.segments);

  await page.setViewportSize({ width: 1000, height: 700 });
  await expect(timer).toBeInViewport();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  ).toBe(true);
  await page.screenshot({
    path: testInfo.outputPath("open-work-approved-compact.png"),
  });
  await page.setViewportSize({ width: 1024, height: 768 });
  const timeline = page.getByRole("region", { name: "Timeline", exact: true });
  const days = board.locator(".board-day");
  const left = (await days.first().boundingBox())!;
  const right = (await days.last().boundingBox())!;
  const calendar = (await timeline.boundingBox())!;
  expect(right.x - left.x - left.width).toBeCloseTo(12, 0);
  expect(calendar.x - right.x - right.width).toBeCloseTo(12, 0);
  expect(calendar.y).toBe(78);
  expect(calendar.width).toBeCloseTo(327, 0);
  await page.setViewportSize({ width: 2560, height: 1440 });
  expect((await timeline.boundingBox())!.height).toBe(
    (await board.boundingBox())!.height,
  );
  await page.getByRole("button", { name: "Switch to light mode" }).click();
  await page.reload();
  await expect(page.locator("html")).toHaveAttribute(
    "data-appearance",
    "light",
  );
  await page.setViewportSize({ width: 700, height: 800 });
  await expect(
    page.getByRole("complementary", { name: "Workspace navigation" }),
  ).toBeHidden();
  await page.getByRole("button", { name: "Show sidebar" }).click();
  await expect(
    page.getByRole("button", { name: "Hide sidebar" }),
  ).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(timeline).toBeHidden();
  await page.getByRole("button", { name: "Show timeline" }).click();
  await expect(timeline).toBeInViewport();
  await expect(board).toBeHidden();
  await page.getByRole("button", { name: "Show tasks" }).click();
  await expect(board).toBeInViewport();
});

test("new task suggests the first free start and keeps an earlier manual choice", async ({
  page,
}, testInfo) => {
  await page.emulateMedia({ colorScheme: "dark" });
  const request = async (body: Request): Promise<Reply> => {
    const reply: Reply = await (
      await page.request.post("/__openwork", { data: body })
    ).json();
    expect(reply.error).toBeNull();
    return reply;
  };
  const get = async () =>
    (await request({ kind: "snapshot", date: localDate(Date.now(), "UTC") }))
      .snapshot!;
  const execute = async (
    action: Extract<Request, { kind: "execute" }>["action"],
  ) =>
    request({
      kind: "execute",
      operation: randomUUID(),
      expected: (await get()).state.meta.version,
      action,
    });
  await execute({ kind: "stop" });
  const initial = await get();
  await execute({
    kind: "save_calendar",
    calendar: {
      ...initial.state.meta.calendar,
      accepted: true,
      timezone: "UTC",
      workdays: [1, 2, 3, 4, 5, 6, 7],
      start_minute: 0,
      end_minute: 1440,
      break_start: 0,
      break_end: 0,
      holidays: [],
    },
  });
  for (const name of ["Suggested start fixture", "Alternate start fixture"])
    await execute({ kind: "create_project", name, color: "#648ed6" });
  const project = (await get()).state.projects.find(
    (item) => item.name === "Suggested start fixture",
  )!;
  const minute = 60_000;
  const earlier = Math.ceil(initial.now / minute) * minute + 2 * minute;
  let cutoff = earlier + 8 * minute;
  const bookings = await get();
  const reserved = [
    ...bookings.state.meta.plan,
    ...bookings.state.events.filter((event) => !event.archived),
    ...bookings.state.breaks.filter((entry) => !entry.archived),
  ].sort((a, b) => a.start - b.start);
  for (const block of reserved) {
    if (block.start <= cutoff + 21 * minute && block.end > cutoff) {
      cutoff = Math.ceil(block.end / minute) * minute;
    }
  }
  await execute({
    kind: "create_task",
    title: "Booked handoff",
    project_id: project.id,
    estimate_seconds: 20 * 60,
    planned_start: cutoff,
    deadline: null,
    priority: "normal",
    timer_mode: "manual",
  });
  await execute({
    kind: "create_task",
    title: "Current work",
    project_id: project.id,
    estimate_seconds: 3 * 60,
    deadline: cutoff,
    timer_mode: "deadline",
    priority: "normal",
  });
  const running = (await get()).state.tasks.find(
    (item) => item.title === "Current work",
  )!;
  await execute({
    kind: "start",
    activity: {
      task_id: running.id,
      project_id: project.id,
      title: running.title,
      category: "focus",
      notes: "",
    },
  });
  const before = await get();
  await page.goto("/");
  await page.getByRole("button", { name: "New task", exact: true }).click();
  const dialog = page.getByRole("dialog");
  await expect(
    dialog.getByRole("textbox", { name: "Task name", exact: true }),
  ).toBeFocused();
  await dialog.getByLabel("Project", { exact: true }).selectOption(project.id);
  const start = taskDateTime(dialog, "Start");
  const due = taskDateTime(dialog, "Due");
  await start.expectValue(localInput(cutoff + 20 * minute, "UTC"));
  await due.expectValue(localInput(cutoff + 80 * minute, "UTC"));
  await page.setViewportSize({ width: 1000, height: 700 });
  const startDate = (await start.date.boundingBox())!;
  const startTime = (await start.time.boundingBox())!;
  expect(startDate.x + startDate.width).toBeLessThan(startTime.x);
  const create = dialog.getByRole("button", {
    name: "Create task",
    exact: true,
  });
  await expect(create).toBeInViewport({ ratio: 1 });
  const description = dialog.getByRole("textbox", {
    name: "Description",
    exact: true,
  });
  await expect(description).toBeInViewport({ ratio: 1 });
  await dialog
    .getByRole("button", { name: "Hide description", exact: true })
    .click();
  await expect(description).toBeHidden();
  await dialog
    .getByRole("button", { name: "Add description", exact: true })
    .click();
  await expect(description).toBeInViewport({ ratio: 1 });
  await page.screenshot({
    path: testInfo.outputPath("open-work-suggested-task-start.png"),
  });

  await start.fill(localInput(earlier, "UTC"));
  await due.expectValue(localInput(earlier + 60 * minute, "UTC"));
  const alternate = before.state.projects.find(
    (item) => item.name === "Alternate start fixture",
  )!;
  await dialog
    .getByLabel("Project", { exact: true })
    .selectOption(alternate.id);
  await start.expectValue(localInput(earlier, "UTC"));
  await dialog.getByRole("button", { name: "Close dialog" }).click();
  const after = await get();
  expect(after.state.tasks).toEqual(before.state.tasks);
  expect(after.state.meta.plan).toEqual(before.state.meta.plan);
  expect(after.active?.id).toBe(before.active?.id);
  await execute({ kind: "stop" });
});

async function boardFixture(page: Page, projectName: string) {
  const date = localDate(Date.now(), "UTC");
  const next = localDate(Date.now() + 86_400_000, "UTC");
  const previous = localDate(Date.now() - 86_400_000, "UTC");
  const request = async (body: Request): Promise<Reply> => {
    const reply: Reply = await (
      await page.request.post("/__openwork", { data: body })
    ).json();
    expect(reply.error).toBeNull();
    return reply;
  };
  const get = async () => (await request({ kind: "snapshot", date })).snapshot!;
  const execute = async (
    action: Extract<Request, { kind: "execute" }>["action"],
  ) =>
    request({
      kind: "execute",
      operation: randomUUID(),
      expected: (await get()).state.meta.version,
      action,
    });
  await execute({ kind: "stop" });
  await execute({
    kind: "save_calendar",
    calendar: {
      ...(await get()).state.meta.calendar,
      timezone: "UTC",
      accepted: true,
      workdays: [1, 2, 3, 4, 5, 6, 7],
      start_minute: 0,
      end_minute: 1440,
      break_start: 0,
      break_end: 0,
      holidays: [],
    },
  });
  await execute({
    kind: "create_project",
    name: projectName,
    color: "#729ce7",
  });
  const project = (await get()).state.projects.find(
    (item) => item.name === projectName,
  )!;
  const draft = {
    kind: "create_task",
    project_id: project.id,
    estimate_seconds: 1800,
    deadline: null,
    priority: "normal",
    timer_mode: "manual",
  } as const;
  return { next, previous, get, execute, project, draft };
}

test("only confirmed scheduled deadlines show overdue warnings", async ({
  page,
}, testInfo) => {
  const { next, get, execute, draft } = await boardFixture(page, "Platform");
  const deadline = Date.now() - (270 * 60 + 27) * 60_000;
  const due = { ...draft, deadline, warn_if_overdue: true };
  const tomorrow = Date.parse(next + "T10:00:00Z");
  await execute({ ...due, title: "Check inventory", planned_start: tomorrow });
  await execute({
    ...due,
    title: "Update ledger",
    planned_start: tomorrow + 3600_000,
    warn_if_overdue: false,
  });
  await execute({
    ...due,
    title: "Review orders",
    planned_start: tomorrow + 7200_000,
    deadline: tomorrow,
  });
  await execute({ ...due, title: "Write notes" });
  await execute({ ...due, title: "Archive reports" });
  const before = await get();
  const deferred = before.state.tasks.find(
    (t) => t.title === "Archive reports",
  )!;
  await execute({ kind: "set_task_later", task_id: deferred.id, later: true });
  await page.goto("/");
  const board = page.getByRole("region", { name: "Tasks by day" });
  const card = (title: string) =>
    board.getByRole("button", { name: `Open ${title} details`, exact: true });
  await board.getByRole("button", { name: /^Later,/ }).click();
  await expect(card("Check inventory")).toContainText("11 days overdue");
  for (const title of [
    "Update ledger",
    "Review orders",
    "Write notes",
    "Archive reports",
  ]) {
    await expect(card(title)).toBeVisible();
    await expect(card(title)).not.toContainText(/overdue| late/);
  }
  await expect(page.locator(".statusbar")).toContainText("1 overdue");
  await board.screenshot({
    path: testInfo.outputPath("deadline-warnings.png"),
  });
  await card("Update ledger").click();
  const inspector = page.getByRole("complementary", { name: "Task inspector" });
  await expect(inspector).not.toContainText("Overdue by");
  await inspector
    .getByRole("button", { name: "Edit task", exact: true })
    .click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("checkbox", { name: "Warn if overdue" }).check();
  await dialog
    .getByLabel("Reason for this change", { exact: true })
    .fill("Confirm the existing due time");
  await dialog
    .getByRole("button", { name: "Save revision", exact: true })
    .click();
  await expect(dialog).toHaveCount(0);
  await expect(inspector).toContainText("Overdue by");
  await page.reload();
  await expect(card("Update ledger")).toContainText("11 days overdue");
  await expect(page.locator(".statusbar")).toContainText("2 overdue");
  const after = await get();
  expect(
    after.state.tasks.find((t) => t.title === "Update ledger")?.deadline,
  ).toBe(deadline);
  expect(after.state.meta.plan).toEqual(before.state.meta.plan);
});

test("move a started task to a future day from its menu or by dragging", async ({
  page,
}, testInfo) => {
  await page.emulateMedia({ colorScheme: "dark" });
  const { next, get, execute, draft, project } = await boardFixture(
    page,
    "Platform",
  );
  const title = "Review inventory adjustments";
  await execute({
    ...draft,
    title,
    planned_start: Date.now(),
    auto_start: false,
  });
  const task = (await get()).state.tasks.find((t) => t.title === title)!;
  await execute({
    ...draft,
    title: "Daily standup",
    planned_start: Date.parse(next + "T00:00:00Z"),
    auto_start: false,
  });
  await execute({
    kind: "start",
    activity: {
      category: "focus",
      task_id: task.id,
      project_id: project.id,
      title,
      notes: "",
    },
  });
  const before = await get();
  const session = before.active!;
  await page.goto("/");
  const board = page.getByRole("region", { name: "Tasks by day" });
  const today = board.getByRole("region", { name: "Today", exact: true });
  const tomorrow = board.getByRole("region", { name: "Tomorrow", exact: true });
  const row = { name: `Open ${title} details`, exact: true };
  const card = today.getByRole("button", row);
  const dialog = page.getByRole("dialog");
  const cancel = dialog.getByRole("button", { name: "Cancel", exact: true });
  const header = tomorrow.getByRole("heading", { name: "Tomorrow" });
  await card.dragTo(header);
  await expect(dialog.getByText(/Scheduled start .*00:30/)).toBeVisible();
  await expect(
    dialog.getByRole("button", { name: "Pause and move" }),
  ).toBeVisible();
  await cancel.click();
  expect((await get()).active?.id).toBe(session.id);
  expect((await get()).state.meta.plan).toEqual(before.state.meta.plan);
  await card.click({ button: "right" });
  await page.getByRole("menuitem", { name: "Move to future day…" }).click();
  await expect(dialog.getByLabel("Move to", { exact: true })).toHaveValue(next);
  await dialog.screenshot({ path: testInfo.outputPath("future-day.png") });
  await dialog.getByRole("button", { name: "In a week" }).click();
  await dialog.getByRole("button", { name: "Preview move" }).click();
  await expect(
    dialog.getByRole("button", { name: "Pause and move" }),
  ).toBeVisible();
  await cancel.click();
  expect((await get()).active?.id).toBe(session.id);

  await card.dragTo(tomorrow.locator(".board-bookings"), {
    targetPosition: { x: 45, y: 140 },
  });
  await expect(dialog.getByText(/Scheduled start .*00:30/)).toBeVisible();
  await dialog.screenshot({ path: testInfo.outputPath("pause-and-move.png") });
  await dialog.getByRole("button", { name: "Pause and move" }).click();
  await expect(dialog).toHaveCount(0);
  await expect(card).toHaveCount(0);
  const history = today.getByRole("button", {
    name: `Open ${title} details, Moved to`,
  });
  await expect(history).toBeVisible();
  await expect(history.locator("time[datetime]")).toHaveAttribute(
    "datetime",
    next,
  );
  await expect(history.locator("time").first()).toHaveText(
    clock(
      before.state.meta.plan.find((b) => b.task_id === task.id)!.start,
      "UTC",
    ),
  );
  await expect(history).toHaveJSProperty("draggable", false);
  await expect(today.getByText(/planned$/)).toHaveCount(0);
  await expect(today.locator(".board-task button")).toHaveCount(0);
  const moved = tomorrow.getByRole("button", row);
  await expect(moved).toBeVisible();
  const after = await get();
  expect(after.active).toBeNull();
  expect(after.state.meta.paused_task_ids).toContain(task.id);
  const actual = after.state.segments.find((s) => s.id === session.id)!;
  expect(actual.end).toBeGreaterThan(session.start);
  const future = after.state.meta.plan.filter(
    (b) => b.task_id === task.id && b.start >= Date.parse(next + "T00:00:00Z"),
  );
  expect(future).toHaveLength(1);
  expect(future[0].start).toBe(Date.parse(next + "T00:30:00Z"));
  expect(future[0].end - future[0].start).toBe(
    task.estimate_seconds * 1000 - (actual.end! - session.start),
  );
  await page.reload();
  await expect(moved).toBeVisible();
  await expect(history).toBeVisible();
  await expect(board.getByRole("button", row)).toHaveCount(1);
  await history.click();
  await expect(
    page.getByRole("heading", { name: title, exact: true }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Close inspector" }).click();
  const undo = page.getByRole("menuitem", { name: "Undo move", exact: true });
  await history.press("Shift+F10");
  await expect(undo).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(history).toBeFocused();
  await history.click({ button: "right" });
  await expect(undo).toBeVisible();
  await page
    .getByRole("menu")
    .screenshot({ path: testInfo.outputPath("undo-move.png") });
  await undo.click();
  await expect(history).toHaveCount(0);
  await expect(card).toBeVisible();
  await expect(moved).toHaveCount(0);
  const restored = await get();
  expect(restored.state.meta.plan).toEqual(before.state.meta.plan);
  expect(restored.state.segments).toEqual(after.state.segments);
  expect(restored.state.meta.paused_task_ids).toContain(task.id);
  await card.dragTo(header);
  await applyReviewedSchedule(page);
  await expect(moved).toBeVisible();
  await moved.press("Shift+F10");
  await expect(undo).toHaveCount(0);
  await page.getByRole("menuitem", { name: "Move to future day…" }).click();
  const later = localDate(Date.now() + 2 * 86_400_000, "UTC");
  await expect(dialog.getByLabel("Move to", { exact: true })).toHaveValue(
    later,
  );
  await dialog.getByRole("button", { name: "Preview move" }).click();
  await applyReviewedSchedule(page);
  await expect(page.getByLabel("Timeline date", { exact: true })).toHaveValue(
    later,
  );
  await expect(board.getByRole("button", row)).toHaveCount(1);
  const final = await get();
  expect(final.state.segments).toEqual(after.state.segments);
  expect(final.state.meta.paused_task_ids).toContain(task.id);
  expect(final.state.tasks.find((t) => t.id === task.id)?.planned_start).toBe(
    Date.parse(later + "T00:00:00Z"),
  );
});

test("re-estimate exhausted work when moving a task without changing recorded time", async ({
  page,
}, testInfo) => {
  await page.emulateMedia({ colorScheme: "dark" });
  const { next, get, execute, draft, project } = await boardFixture(
    page,
    "Payments",
  );
  const title = "Check payment callbacks";
  await execute({
    ...draft,
    title,
    estimate_seconds: 1,
    planned_start: Date.now(),
    auto_start: false,
  });
  const task = (await get()).state.tasks.find((t) => t.title === title)!;
  await execute({
    kind: "start",
    activity: {
      category: "focus",
      task_id: task.id,
      project_id: project.id,
      title,
      notes: "",
    },
  });
  await expect
    .poll(
      async () =>
        (await get()).forecast.forecasts.find((f) => f.task_id === task.id)
          ?.remaining_seconds,
    )
    .toBe(0);
  await execute({ kind: "stop" });
  const before = (await get()).state;
  await page.goto("/");
  const board = page.getByRole("region", { name: "Tasks by day" });
  const card = board.getByRole("button", {
    name: `Open ${title} details`,
    exact: true,
  });
  await card.click({ button: "right" });
  await page.getByRole("menuitem", { name: "Move to future day…" }).click();
  const dialog = page.getByRole("dialog");
  const minutes = dialog.getByLabel("Remaining work (min)");
  const preview = dialog.getByRole("button", { name: "Preview move" });
  await expect(minutes).toHaveJSProperty("required", true);
  await expect(preview).toBeDisabled();
  await dialog.screenshot({ path: testInfo.outputPath("reestimate.png") });
  await dialog.getByRole("button", { name: "30m", exact: true }).click();
  await expect(minutes).toHaveValue("30");
  await preview.click();
  await expect(dialog.getByText(/30m remaining/)).toBeVisible();
  await dialog.getByRole("button", { name: "Cancel", exact: true }).click();
  const cancelled = (await get()).state;
  expect(cancelled.tasks).toEqual(before.tasks);
  expect(cancelled.meta.plan).toEqual(before.meta.plan);
  expect(cancelled.segments).toEqual(before.segments);

  await card.click({ button: "right" });
  await page.getByRole("menuitem", { name: "Reschedule…" }).click();
  const schedule = dialog.getByRole("button", { name: "Preview schedule" });
  await expect(schedule).toBeDisabled();
  await taskDateTime(dialog, "Start").fill(`${next}T08:00`);
  await dialog.getByRole("button", { name: "15m", exact: true }).click();
  await schedule.click();
  await expect(dialog.getByText(/08:00 .*15m remaining/)).toBeVisible();
  await dialog.getByRole("button", { name: "Cancel", exact: true }).click();

  await card.dragTo(board.getByRole("heading", { name: "Tomorrow" }));
  await expect(dialog.getByLabel("Move to", { exact: true })).toHaveValue(next);
  await minutes.fill("25");
  await preview.click();
  await expect(dialog.getByText(/25m remaining/)).toBeVisible();
  await dialog.getByRole("button", { name: "Apply", exact: true }).click();
  await expect(dialog).toHaveCount(0);
  const after = (await get()).state;
  expect(after.segments).toEqual(before.segments);
  expect(after.tasks.find((t) => t.id === task.id)?.estimate_seconds).toBe(
    1500,
  );
  const booking = after.meta.plan.find(
    (b) => b.task_id === task.id && b.start >= Date.parse(next + "T00:00:00Z"),
  )!;
  expect(booking.end - booking.start).toBe(1500000);
});

test("Later keeps unscheduled tasks folded until they are needed", async ({
  page,
}, testInfo) => {
  await page.emulateMedia({ colorScheme: "dark" });
  const { get, execute, draft } = await boardFixture(page, "Platform");
  const title = "Review API contracts";
  for (const name of ["Fix sign-in redirect", title]) {
    await execute({ ...draft, title: name, auto_start: false });
  }
  const before = await get();
  await page.goto("/");
  const board = page.getByRole("region", { name: "Tasks by day" });
  const later = board.getByRole("region", { name: "Later", exact: true });
  const toggle = later.getByRole("button", { name: /^Later,/ });
  const backlog = board.getByRole("region", {
    name: "Unscheduled",
    exact: true,
  });
  const row = { name: `Open ${title} details`, exact: true };
  const card = backlog.getByRole("button", row);
  const deferred = later.getByRole("button", row);

  await expect(toggle).toHaveAttribute("aria-expanded", "false");
  await expect(toggle).toHaveAccessibleName("Later, 0 tasks");
  await toggle.click();
  await expect(
    later.getByText("Drag tasks here to set them aside."),
  ).toBeVisible();
  await toggle.click();
  await card.dragTo(toggle);
  await expect(toggle).toHaveAccessibleName("Later, 1 task");
  await expect(board.getByRole("button", row)).toHaveCount(0);
  await toggle.press("Enter");
  await expect(deferred).toBeVisible();
  await expect(card).toHaveCount(0);
  await page.reload();
  await expect(deferred).toBeVisible();
  await expect(board.getByRole("button", row)).toHaveCount(1);
  await board.screenshot({ path: testInfo.outputPath("later-open.png") });

  await deferred.dragTo(backlog.getByRole("heading", { name: "Unscheduled" }));
  await expect(card).toBeVisible();
  await expect(toggle).toHaveAccessibleName("Later, 0 tasks");
  await card.click({ button: "right" });
  await page.getByRole("menuitem", { name: "Move to Later" }).click();
  await deferred.press("Shift+F10");
  await page.getByRole("menuitem", { name: "Move to Unscheduled" }).click();
  await expect(card).toBeVisible();
  await card.dragTo(toggle);
  await expect(deferred).toBeVisible();
  await toggle.click();
  await board.screenshot({ path: testInfo.outputPath("later-closed.png") });
  await page.reload();
  await expect(toggle).toHaveAttribute("aria-expanded", "false");
  await toggle.click();
  const tomorrow = board.getByRole("region", { name: "Tomorrow", exact: true });
  const target = tomorrow.getByRole("heading", { name: "Tomorrow" });
  await deferred.dragTo(target);
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Cancel", exact: true })
    .click();
  await expect(deferred).toBeVisible();
  const after = await get();
  expect(after.state.meta.plan).toEqual(before.state.meta.plan);
  expect(after.state.segments).toEqual(before.state.segments);
  await deferred.dragTo(target);
  await applyReviewedSchedule(page);
  await expect(tomorrow.getByRole("button", row)).toBeVisible();
  await expect(toggle).toHaveAccessibleName("Later, 0 tasks");
  await expect(board.getByRole("button", row)).toHaveCount(1);

  const scheduled = tomorrow.getByRole("button", row);
  const booked = await get();
  await scheduled.dragTo(toggle);
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByText(/to Later and release/)).toBeVisible();
  await dialog.getByRole("button", { name: "Cancel", exact: true }).click();
  expect((await get()).state.meta.plan).toEqual(booked.state.meta.plan);
  await scheduled.click({ button: "right" });
  await page.getByRole("menuitem", { name: "Move to Later" }).click();
  await applyReviewedSchedule(page);
  await expect(deferred).toBeVisible();
  await expect(scheduled).toHaveCount(0);
  expect((await get()).state.meta.plan).toEqual(before.state.meta.plan);
  await page.getByRole("button", { name: "Next day", exact: true }).click();
  await expect(deferred).toBeVisible();
  await expect(board.getByRole("button", row)).toHaveCount(1);
  await backlog
    .getByRole("button", { name: "Open Fix sign-in redirect details" })
    .dragTo(toggle);
  await expect(toggle).toHaveAccessibleName("Later, 2 tasks");
  await expect(backlog.getByRole("button")).toHaveCount(0);
  await deferred.dragTo(backlog.getByRole("heading", { name: "Unscheduled" }));
  await expect(card).toBeVisible();
  await expect(toggle).toHaveAccessibleName("Later, 1 task");
  expect((await get()).state.meta.plan).toEqual(before.state.meta.plan);
});

test("the day board moves tasks between Scheduled and Unscheduled", async ({
  page,
}) => {
  const { next, previous, get, execute, project, draft } = await boardFixture(
    page,
    "Drag booking fixture",
  );
  const title = "Move this board task";
  for (let index = 1; index <= 16; index++) {
    await execute({
      ...draft,
      title: `Board backlog task ${index}`,
      auto_start: false,
    });
  }
  await execute({ ...draft, title, auto_start: false });
  await execute({
    ...draft,
    title: "Keep this booking",
    planned_start: Date.parse(next + "T00:00:00Z"),
    auto_start: false,
  });
  const before = await get();
  const taskId = before.state.tasks.find((task) => task.title === title)!.id;
  await page.goto("/");
  const board = page.getByRole("region", { name: "Tasks by day" });
  const backlog = board.getByRole("region", {
    name: "Unscheduled",
    exact: true,
  });
  const tomorrow = board.getByRole("region", { name: "Tomorrow", exact: true });
  const row = { name: `Open ${title} details`, exact: true };
  const dialog = page.getByRole("dialog");
  const headingTomorrow = tomorrow.getByRole("heading", { name: "Tomorrow" });
  await backlog.getByRole("button", row).scrollIntoViewIfNeeded();
  await expect(headingTomorrow).toBeInViewport();
  await backlog.getByRole("button", row).dragTo(headingTomorrow);
  await expect(dialog.getByText(/Scheduled start .*00:30/)).toBeVisible();
  expect((await get()).state.meta.plan).toEqual(before.state.meta.plan);
  await dialog.getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(backlog.getByRole("button", row)).toBeVisible();
  await backlog.getByRole("button", row).dragTo(headingTomorrow);
  await applyReviewedSchedule(page);
  const scheduled = tomorrow.getByRole("button", row);
  await expect(scheduled).toBeVisible();
  await expect(backlog.getByRole("button", row)).toHaveCount(0);
  const booked = await get();
  const reservation = booked.state.meta.plan.find(
    (block) => block.task_id === taskId,
  )!;
  expect(reservation.start).toBe(Date.parse(next + "T00:30:00Z"));
  expect(
    booked.state.meta.plan.filter((block) => block.task_id !== taskId),
  ).toEqual(before.state.meta.plan);

  await scheduled.scrollIntoViewIfNeeded();
  const source = (await scheduled.boundingBox())!;
  const x = source.x + source.width / 2;
  const y = source.y + source.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 15, y, { steps: 5 });
  const heading = backlog.getByRole("heading", { name: "Unscheduled" });
  await heading.scrollIntoViewIfNeeded();
  const target = (await heading.boundingBox())!;
  await page.mouse.move(
    target.x + target.width / 2,
    target.y + target.height / 2,
    { steps: 10 },
  );
  await page.mouse.move(
    target.x + target.width / 2 + 2,
    target.y + target.height / 2,
  );
  await page.mouse.up();
  await expect(
    dialog.getByText("Move to Unscheduled", { exact: true }),
  ).toBeVisible();
  expect((await get()).state.meta.plan).toEqual(booked.state.meta.plan);
  await applyReviewedSchedule(page);
  await expect(backlog.getByRole("button", row)).toBeVisible();
  await expect(scheduled).toHaveCount(0);
  await page.reload();
  await expect(backlog.getByRole("button", row)).toBeVisible();
  const after = await get();
  expect(after.state.meta.plan).toEqual(before.state.meta.plan);
  expect(after.state.segments).toEqual(before.state.segments);
  expect(after.state.tasks.find((task) => task.id === taskId)).toMatchObject({
    planned_start: null,
    auto_start_at: null,
  });
  await page.getByRole("button", { name: "Next day", exact: true }).click();
  await expect(page.getByLabel("Timeline date", { exact: true })).toHaveValue(
    next,
  );
  await expect(backlog.getByRole("button", row)).toBeVisible();
  await expect(board.getByRole("button", row)).toHaveCount(1);
  await openHistoryProject(page, project.name, "unsettled");
  const unsettled = page.getByRole("region", {
    name: `Unsettled ${project.name} project`,
    exact: true,
  });
  await unsettled
    .getByRole("button", { name: "Unscheduled", exact: true })
    .click();
  await expect(
    unsettled.getByRole("button", { name: title, exact: true }),
  ).toBeVisible();
  const previousDay = page.getByRole("button", {
    name: "Previous day",
    exact: true,
  });
  await previousDay.click();
  await expect(backlog.getByRole("button", row)).toBeVisible();
  await previousDay.click();
  await expect(page.getByLabel("Timeline date", { exact: true })).toHaveValue(
    previous,
  );
  await expect(backlog.getByRole("button", row)).toHaveCount(0);
  expect((await get()).state.meta.plan).toEqual(after.state.meta.plan);
});

test("planned task controls switch between tickets without filling the gaps", async ({
  page,
}, testInfo) => {
  await page.emulateMedia({ colorScheme: "dark" });
  const date = localDate(Date.now(), "UTC");
  const request = async (body: Request): Promise<Reply> => {
    const reply: Reply = await (
      await page.request.post("/__openwork", { data: body })
    ).json();
    expect(reply.error).toBeNull();
    return reply;
  };
  const get = async () => (await request({ kind: "snapshot", date })).snapshot!;
  const execute = async (
    action: Extract<Request, { kind: "execute" }>["action"],
  ) =>
    request({
      kind: "execute",
      operation: randomUUID(),
      expected: (await get()).state.meta.version,
      action,
    });
  await execute({ kind: "stop" });
  await execute({
    kind: "save_calendar",
    calendar: {
      ...(await get()).state.meta.calendar,
      timezone: "UTC",
      accepted: true,
      workdays: [1, 2, 3, 4, 5, 6, 7],
      start_minute: 0,
      end_minute: 1440,
      break_start: 0,
      break_end: 0,
      holidays: [],
    },
  });
  await execute({
    kind: "create_project",
    name: "Pause fixture",
    color: "#527ec0",
  });
  const project = (await get()).state.projects.find(
    (item) => item.name === "Pause fixture",
  )!;
  const title = "Pause and resume fixture";
  const earlier = "Earlier ticket";
  const untouched = "New ticket";
  const now = (await get()).now;
  const plannedStart = Date.parse(date + "T00:00:00Z");
  const draft = {
    kind: "create_task",
    project_id: project.id,
    priority: "normal",
    planned_start: plannedStart,
    estimate_seconds: 120,
    timer_mode: "deadline",
    deadline: now + 3600_000,
    auto_start: false,
  } as const;
  const start = (task: Task) =>
    execute({
      kind: "start",
      activity: {
        task_id: task.id,
        project_id: task.project_id,
        title: task.title,
        category: "focus",
        notes: "",
      },
    });
  for (const name of [title, earlier, untouched]) {
    await execute({ ...draft, title: name });
  }
  const tasks = (await get()).state.tasks;
  const task = tasks.find((item) => item.title === title)!;
  const earlierTask = tasks.find((item) => item.title === earlier)!;
  const untouchedTask = tasks.find((item) => item.title === untouched)!;
  await start(earlierTask);
  const earlierSession = (await get()).active!;
  await expect
    .poll(async () => (await get()).now)
    .toBeGreaterThan(earlierSession.start);
  await execute({ kind: "stop" });
  await start(task);
  const before = await get();
  const first = before.active!;
  await page.goto("/");
  const plan = page.locator(".time-lane.planned");
  const actual = page.locator(".time-lane.actual");
  const planned = plan
    .getByRole("button", { name: new RegExp(title + ", planned") })
    .first();
  const pause = planned.getByRole("button", {
    name: "Pause " + title,
    exact: true,
  });
  const resume = planned.getByRole("button", {
    name: "Resume " + title,
    exact: true,
  });
  const live = actual.locator(".recording").filter({ hasText: title });
  const sessionGroup = actual
    .getByRole("button", { name: /^\d+ sessions/ })
    .last();
  const records = page.getByRole("group", { name: /^Recorded sessions at/ });
  await expect(live).toHaveCount(1);
  await pause.click();
  await expect(resume).toBeEnabled();
  await expect(live).toHaveCount(0);
  const paused = await get();
  expect(paused.active).toBeNull();
  const ended = paused.state.segments.find(
    (segment) => segment.id === first.id,
  )!;
  expect(ended.end).toBeGreaterThan(first.start);
  expect(paused.state.meta.plan).toEqual(before.state.meta.plan);
  await sessionGroup.scrollIntoViewIfNeeded();
  await sessionGroup.press("Enter");
  await expect(records).toContainText(earlier);
  await expect(records).toContainText(title);
  await expect(records).toContainText(clock(ended.start, "UTC", true));
  await expect(records).toContainText(clock(ended.end!, "UTC", true));
  await expect(records).toContainText(/\d+s/);
  await page.screenshot({
    path: testInfo.outputPath("open-work-grouped-sessions.png"),
  });
  await records
    .getByRole("button", {
      name: new RegExp(`^Edit recorded time for ${title}`),
    })
    .click();
  await expect(
    page.getByRole("heading", { name: "Correct recorded work", exact: true }),
  ).toBeVisible();
  await page.keyboard.press("Escape");
  await sessionGroup.click();
  await records.getByRole("button", { name: new RegExp(`^${title} `) }).click();
  await expect(
    page.getByRole("complementary", { name: "Activity inspector" }),
  ).toContainText(title);
  await page
    .getByRole("button", { name: "Close inspector", exact: true })
    .click();
  const resumeEarlier = plan.getByRole("button", {
    name: `Resume ${earlier}`,
    exact: true,
  });
  const startUntouched = plan.getByRole("button", {
    name: `Start ${untouched}`,
    exact: true,
  });
  await expect(startUntouched).toBeEnabled();
  await resumeEarlier.click();
  await expect(actual.locator(".recording")).toContainText(earlier);
  const resumedEarlier = (await get()).active!;
  expect(resumedEarlier.activity.task_id).toBe(earlierTask.id);
  expect(resumedEarlier.id).not.toBe(earlierSession.id);
  await expect(resume).toBeDisabled();
  await plan
    .getByRole("button", { name: `Pause ${earlier}`, exact: true })
    .click();
  await startUntouched.click();
  await expect(actual.locator(".recording")).toContainText(untouched);
  expect((await get()).active?.activity.task_id).toBe(untouchedTask.id);
  await plan
    .getByRole("button", { name: `Pause ${untouched}`, exact: true })
    .click();
  await page.reload();
  await expect(resume).toBeEnabled();
  await expect(resumeEarlier).toBeEnabled();
  await page.screenshot({
    path: testInfo.outputPath("open-work-paused-task.png"),
  });
  await resume.press("Enter");
  await expect(live).toHaveCount(1);
  await expect(sessionGroup).toBeVisible();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  const resumed = await get();
  expect(resumed.active?.id).not.toBe(first.id);
  expect(resumed.active?.start).toBeGreaterThan(ended.end!);
  expect(
    resumed.state.segments.find((segment) => segment.id === first.id),
  ).toEqual(ended);
  expect(resumed.state.meta.plan).toEqual(before.state.meta.plan);
  expect(
    resumed.state.tasks.find((entry) => entry.id === task.id)?.deadline,
  ).toBe(task.deadline);
  await page.getByRole("button", { name: "Week", exact: true }).click();
  await expect(
    page
      .locator(".week-grid")
      .getByRole("button", { name: "Pause " + title, exact: true }),
  ).toHaveCount(1);
  await execute({ kind: "stop" });
  await page.getByRole("button", { name: "Day", exact: true }).click();
  const reservationEnd = Math.max(
    ...resumed.state.meta.plan
      .filter((block) => block.task_id === task.id)
      .map((block) => block.end),
  );
  await page.clock.setFixedTime(new Date(reservationEnd + 1000));
  await page.reload();
  const earlierPlan = page.getByRole("button", { name: /^Earlier plan,/ });
  await expect(earlierPlan).toBeVisible();
  await expect(planned).toHaveCount(0);
  await earlierPlan.click();
  await expect(planned).toBeVisible();
  await earlierPlan.click();
  await expect(planned).toHaveCount(0);
});

test("an interrupted lunch can move its remainder after the original end", async ({
  page,
}) => {
  let offset = 12 - new Date().getUTCHours();
  if (offset > 12) offset -= 24;
  const zone =
    offset === 0
      ? "UTC"
      : `Etc/GMT${offset > 0 ? "-" : "+"}${Math.abs(offset)}`;
  const date = localDate(Date.now(), zone);
  const request = async (body: Request): Promise<Reply> => {
    const reply: Reply = await (
      await page.request.post("/__openwork", { data: body })
    ).json();
    expect(reply.error).toBeNull();
    return reply;
  };
  const get = async () => (await request({ kind: "snapshot", date })).snapshot!;
  const execute = async (
    action: Extract<Request, { kind: "execute" }>["action"],
  ) =>
    request({
      kind: "execute",
      operation: randomUUID(),
      expected: (await get()).state.meta.version,
      action,
    });
  await execute({
    kind: "save_calendar",
    calendar: {
      ...(await get()).state.meta.calendar,
      timezone: zone,
      accepted: true,
      workdays: [1, 2, 3, 4, 5, 6, 7],
      start_minute: 0,
      end_minute: 1440,
      holidays: [],
    },
  });
  await execute({
    kind: "create_project",
    name: "Lunch remainder fixture",
    color: "#527ec0",
  });
  const project = (await get()).state.projects.find(
    (item) => item.name === "Lunch remainder fixture",
  )!;
  const taskTitle = "Work during lunch";
  await execute({
    kind: "create_task",
    project_id: project.id,
    title: taskTitle,
    estimate_seconds: 1800,
    deadline: null,
    priority: "normal",
  });
  const task = (await get()).state.tasks.find(
    (item) => item.title === taskTitle,
  )!;
  const lunchStart = Date.now() + 2500;
  const lunch = {
    id: `break-${randomUUID()}`,
    title: "Interrupted Lunch",
    break_type: "lunch",
    preferred_start: lunchStart,
    start: lunchStart,
    end: lunchStart + 8_000,
    mode: "at_time",
    archived: false,
  };
  await execute({
    kind: "apply_timeline",
    edit: { kind: "break", entry: lunch },
    anchor: Date.now(),
    extend_deadlines: [],
    reason: "Reserve a private lunch fixture",
  });
  await expect.poll(() => Date.now()).toBeGreaterThan(lunchStart);
  await execute({
    kind: "start",
    activity: {
      task_id: task.id,
      project_id: project.id,
      title: task.title,
      category: "focus",
      notes: "",
    },
  });
  const running = (await get()).active!;
  expect(running.start).toBeGreaterThan(lunch.start);
  expect(running.start).toBeLessThan(lunch.end);
  await execute({ kind: "stop" });
  await expect
    .poll(() => Date.now(), { timeout: 12_000 })
    .toBeGreaterThan(lunch.end);
  const before = await get();
  expect(before.active).toBeNull();
  const destination = Math.ceil((lunch.end + 600_000) / 60_000) * 60_000;
  await page.goto("/");
  const plan = page.locator(".time-lane.planned");
  const visibleLunch = plan
    .locator(".break-chip")
    .filter({ hasText: lunch.title });
  const move = plan.getByRole("button", {
    name: `Move remaining time for ${lunch.title}`,
  });
  const reviewMove = async () => {
    await move.click();
    const dialog = page.getByRole("dialog");
    const start = taskDateTime(dialog, "Start");
    const suggested = `${await start.date.inputValue()}T${await start.time.innerText()}`;
    expect(suggested > localInput(Date.now(), zone)).toBe(true);
    await start.fill(localInput(destination, zone));
    await dialog.getByRole("button", { name: "Preview move" }).click();
    const summary = dialog.getByText(/moved to/);
    await expect(summary).toBeVisible();
    return summary.innerText();
  };
  await reviewMove();
  await page.getByRole("button", { name: "Cancel", exact: true }).click();
  expect((await get()).state.breaks).toEqual(before.state.breaks);
  await expect(visibleLunch).toHaveCount(1);
  const summary = await reviewMove();
  await applyReviewedSchedule(page);
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(visibleLunch).toHaveCount(2);
  await expect(move).toHaveCount(0);
  await expectLatestRecordedSession(page, taskTitle);
  const after = await get();
  const pieces = after.state.breaks.filter(
    (entry) => entry.title === lunch.title,
  );
  expect(pieces).toContainEqual({ ...lunch, end: running.start });
  const remainder = pieces.find((entry) => entry.id !== lunch.id)!;
  expect(remainder.start).toBeGreaterThanOrEqual(destination);
  expect(remainder).toEqual({
    ...lunch,
    id: expect.stringMatching(/^break-/),
    start: remainder.start,
    preferred_start: remainder.start,
    end: remainder.start + lunch.end - running.start,
  });
  expect(summary).toContain(clock(remainder.start, zone));
  expect(summary).toContain(clock(remainder.end, zone));
  const occupied = [
    ...before.state.meta.plan,
    ...before.state.breaks.filter(
      (entry) => !entry.archived && entry.id !== lunch.id,
    ),
    ...before.state.events.filter((entry) => !entry.archived),
  ];
  expect(
    occupied.some(
      (entry) => entry.start < remainder.end && remainder.start < entry.end,
    ),
  ).toBe(false);
  expect(after.state.meta.plan).toEqual(before.state.meta.plan);
  expect(after.state.segments).toEqual(before.state.segments);
  await page.reload();
  await expect(visibleLunch).toHaveCount(2);
  await expect(move).toHaveCount(0);
});

test("moving a planned ticket keeps an elapsed meeting out of upcoming work", async ({
  page,
}) => {
  let offset = 12 - new Date().getUTCHours();
  if (offset > 12) offset -= 24;
  const zone =
    offset === 0
      ? "UTC"
      : "Etc/GMT" + (offset > 0 ? "-" : "+") + Math.abs(offset);
  const date = localDate(Date.now(), zone);
  const request = async (body: Request): Promise<Reply> => {
    const reply: Reply = await (
      await page.request.post("/__openwork", { data: body })
    ).json();
    expect(reply.error).toBeNull();
    return reply;
  };
  const get = async () => (await request({ kind: "snapshot", date })).snapshot!;
  const execute = async (
    action: Extract<Request, { kind: "execute" }>["action"],
  ) =>
    request({
      kind: "execute",
      operation: randomUUID(),
      expected: (await get()).state.meta.version,
      action,
    });
  await execute({ kind: "stop" });
  await execute({
    kind: "save_calendar",
    calendar: {
      ...(await get()).state.meta.calendar,
      timezone: zone,
      accepted: true,
      workdays: [1, 2, 3, 4, 5, 6, 7],
      start_minute: 0,
      end_minute: 1440,
      holidays: [],
    },
  });
  await execute({
    kind: "create_project",
    name: "Elapsed meeting fixture",
    color: "#527ec0",
  });
  const project = (await get()).state.projects.find(
    (item) => item.name === "Elapsed meeting fixture",
  )!;
  const meetingTitle = "Morning meeting fixture";
  const laterTitle = "Afternoon ticket fixture";
  const create = (title: string, start: number, seconds: number) =>
    execute({
      kind: "create_task",
      project_id: project.id,
      title,
      estimate_seconds: seconds,
      deadline: null,
      priority: "normal",
      timer_mode: "planned",
      planned_start: start,
      auto_start: false,
    });
  await create(meetingTitle, Date.now() + 2_500, 7);
  const setup = await get();
  const meeting = setup.state.tasks.find(
    (task) => task.title === meetingTitle,
  )!;
  const booking = setup.state.meta.plan.find(
    (block) => block.task_id === meeting.id,
  )!;
  await expect.poll(() => Date.now()).toBeGreaterThan(booking.start + 100);
  await execute({
    kind: "start",
    activity: {
      task_id: meeting.id,
      project_id: project.id,
      title: meetingTitle,
      category: "focus",
      notes: "",
    },
  });
  await expect
    .poll(async () => (await get()).active, { timeout: 10_000 })
    .toBeNull();
  const stopped = (await get()).state.segments.filter(
    (s) => s.activity.task_id === meeting.id,
  );
  expect(stopped).toHaveLength(1);
  expect(stopped[0].start).toBeGreaterThan(booking.start);
  expect(stopped[0].end).toBe(booking.end);
  await create(laterTitle, Date.now() + 60 * 60_000, 1800);

  await page.goto("/");
  const plan = page.locator(".time-lane.planned");
  const oldCard = plan.getByRole("button", {
    name: /^Morning meeting fixture, planned/,
  });
  const laterCard = plan.getByRole("button", {
    name: /^Afternoon ticket fixture, planned/,
  });
  const earlier = page.getByRole("button", { name: /^Earlier plan,/ });
  await expect(earlier).toBeVisible();
  await expect(oldCard).toHaveCount(0);
  await expectLatestRecordedSession(page, meetingTitle);
  const before = await get();
  const later = before.state.tasks.find((task) => task.title === laterTitle)!;
  const laterBooking = before.state.meta.plan.find(
    (block) => block.task_id === later.id,
  )!;

  await laterCard.press("ArrowDown");
  await expect(
    page.getByRole("dialog").getByRole("heading", { name: "Review changes" }),
  ).toBeVisible();
  await expect(oldCard).toHaveCount(0);
  await applyReviewedSchedule(page);
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(oldCard).toHaveCount(0);
  await page.reload();
  await expect(laterCard).toBeVisible();
  await expect(oldCard).toHaveCount(0);
  await earlier.click();
  await expect(oldCard).toHaveCount(1);
  await expectLatestRecordedSession(page, meetingTitle);

  const after = await get();
  expect(
    after.state.meta.plan.filter((block) => block.task_id === meeting.id),
  ).toEqual([booking]);
  expect(after.state.tasks.find((task) => task.id === meeting.id)).toEqual(
    meeting,
  );
  expect(after.state.segments).toEqual(before.state.segments);
  expect(
    after.state.meta.plan.find((block) => block.task_id === later.id)?.start,
  ).toBe(laterBooking.start + 300_000);
});

test("right-click opens the same task actions on cards and rows", async ({
  page,
}, testInfo) => {
  const date = localDate(Date.now(), "UTC");
  const tomorrowDate = localDate(Date.now() + 86_400_000, "UTC");
  const request = async (body: Request): Promise<Reply> => {
    const response = await page.request.post("/__openwork", { data: body });
    const reply: Reply = await response.json();
    expect(reply.error).toBeNull();
    return reply;
  };
  const get = async () => (await request({ kind: "snapshot", date })).snapshot!;
  const execute = async (
    action: Extract<Request, { kind: "execute" }>["action"],
  ) =>
    request({
      kind: "execute",
      operation: randomUUID(),
      expected: (await get()).state.meta.version,
      action,
    });
  await execute({ kind: "stop" });
  await execute({
    kind: "save_calendar",
    calendar: {
      ...(await get()).state.meta.calendar,
      timezone: "UTC",
      accepted: true,
      workdays: [1, 2, 3, 4, 5, 6, 7],
      start_minute: 0,
      end_minute: 1440,
      break_start: 0,
      break_end: 0,
      holidays: [],
    },
  });
  await execute({
    kind: "create_project",
    name: "Card menu fixture",
    color: "#527ec0",
  });
  const project = (await get()).state.projects.find(
    (item) => item.name === "Card menu fixture",
  )!;
  const draft = {
    kind: "create_task",
    project_id: project.id,
    priority: "normal",
    estimate_seconds: 600,
    timer_mode: "manual",
    deadline: null,
    auto_start: false,
  } as const;
  const backlog = "Context menu backlog";
  const planned = "Context menu planned";
  const tomorrow = "Context menu tomorrow";
  await execute({ ...draft, title: backlog });
  await execute({
    ...draft,
    title: planned,
    planned_start: Date.now() + 5 * 60_000,
  });
  await execute({
    ...draft,
    title: tomorrow,
    planned_start: Date.parse(`${tomorrowDate}T06:00:00Z`),
  });
  const task = (await get()).state.tasks.find(
    (item) => item.title === planned,
  )!;
  await execute({
    kind: "manual",
    activity: {
      task_id: task.id,
      project_id: project.id,
      title: planned,
      category: "focus",
      notes: "",
    },
    start: Date.parse(`${date}T00:10:00Z`),
    end: Date.parse(`${date}T00:40:00Z`),
    approximate: false,
    replace_overlaps: false,
    reason: "Recorded time for the card menu fixture",
  });
  const before = await get();
  await page.goto("/");

  const board = page.getByRole("region", { name: "Tasks by day" });
  const backlogCard = board.getByRole("button", {
    name: `Open ${backlog} details`,
  });
  const menuFor = (title: string) =>
    page.getByRole("menu", { name: `Actions for ${title}`, exact: true });
  const dialog = page.getByRole("dialog");
  const closeDialog = () =>
    dialog.getByRole("button", { name: "Close dialog" }).click();
  await backlogCard.click({ button: "right" });
  const menu = menuFor(backlog);
  for (const name of [
    "Edit task…",
    "Reschedule…",
    "Settle task",
    "Delete task…",
  ]) {
    await expect(
      menu.getByRole("menuitem", { name, exact: true }),
    ).toBeVisible();
  }
  for (const name of [
    "Open",
    "In progress",
    "Blocked",
    "Completed",
    "High",
    "Normal",
    "Low",
  ]) {
    await expect(
      menu.getByRole("menuitemradio", { name, exact: true }),
    ).toBeVisible();
  }
  await menu.press("Escape");
  await expect(backlogCard).toBeFocused();
  await backlogCard.press("Shift+F10");
  await menu.getByRole("menuitemradio", { name: "High", exact: true }).click();
  await expect
    .poll(
      async () =>
        (await get()).state.tasks.find((item) => item.title === backlog)
          ?.priority,
    )
    .toBe("high");

  await board
    .getByRole("button", { name: `Open ${tomorrow} details` })
    .click({ button: "right" });
  await menuFor(tomorrow)
    .getByRole("menuitem", { name: "Reschedule…" })
    .click();
  await expect(taskDateTime(dialog, "Start").date).toHaveValue(tomorrowDate);
  await closeDialog();

  const plannedCard = page
    .locator(".time-lane.planned")
    .getByRole("button", { name: new RegExp(`^${planned}, planned`) })
    .first();
  const actualCard = page.locator(".time-lane.actual").getByRole("button", {
    name: new RegExp(`^${planned}, actual .*confirmed$`),
  });
  await plannedCard.click({ button: "right" });
  await expect(dialog).toHaveCount(0);
  await menuFor(planned).getByRole("menuitem", { name: "Edit task…" }).click();
  await expect(dialog.getByLabel("Task name")).toHaveValue(planned);
  await closeDialog();

  await actualCard.click({ button: "right" });
  await expect(menuFor(planned)).toBeVisible();
  await actualCard.click({ position: { x: 4, y: 4 } });
  await expect(menuFor(planned)).toHaveCount(0);
  await actualCard.click({ button: "right" });
  await menuFor(planned)
    .getByRole("menuitem", { name: "Delete task…" })
    .click();
  await expect(dialog.getByRole("heading", { name: planned })).toBeVisible();
  await closeDialog();
  expect((await get()).state.segments).toEqual(before.state.segments);
  expect((await get()).active).toBeNull();

  await page.getByRole("button", { name: "Week", exact: true }).click();
  await plannedCard.press("Shift+F10");
  await expect(menuFor(planned)).toBeVisible();
  await menuFor(planned).press("Escape");

  await page
    .getByRole("button", { name: /^Tasks(?: \d+)?$/, exact: true })
    .click();
  const row = page
    .getByRole("region", { name: "Task list" })
    .getByRole("row", { name: new RegExp(backlog) });
  await row
    .getByRole("button", { name: backlog, exact: true })
    .click({ button: "right" });
  await page.screenshot({ path: testInfo.outputPath("task-card-menu.png") });
  await menu.getByRole("menuitem", { name: "Settle task" }).click();
  await expect
    .poll(
      async () =>
        (await get()).state.tasks.find((item) => item.title === backlog)
          ?.status,
    )
    .toBe("done");
  await row
    .getByRole("button", { name: backlog, exact: true })
    .click({ button: "right" });
  await menu.getByRole("menuitem", { name: "Reopen task" }).click();
  await expect
    .poll(
      async () =>
        (await get()).state.tasks.find((item) => item.title === backlog)
          ?.status,
    )
    .toBe("open");
});

test("rescheduling one ticket leaves overdue backlog out of the review and plan", async ({
  page,
}) => {
  const now = Date.now();
  const date = localDate(now, "UTC");
  const day = localDate(now + 3 * 86_400_000, "UTC");
  const at = (time: string) => Date.parse(`${day}T${time}:00Z`);
  const request = async (body: Request): Promise<Reply> => {
    const reply: Reply = await (
      await page.request.post("/__openwork", { data: body })
    ).json();
    expect(reply.error).toBeNull();
    return reply;
  };
  const get = async () => (await request({ kind: "snapshot", date })).snapshot!;
  const execute = async (
    action: Extract<Request, { kind: "execute" }>["action"],
  ) =>
    request({
      kind: "execute",
      operation: randomUUID(),
      expected: (await get()).state.meta.version,
      action,
    });
  await execute({
    kind: "save_calendar",
    calendar: {
      ...(await get()).state.meta.calendar,
      timezone: "UTC",
      accepted: true,
      workdays: [1, 2, 3, 4, 5, 6, 7],
      start_minute: 0,
      end_minute: 1440,
      break_start: 0,
      break_end: 0,
      holidays: [],
    },
  });
  await execute({
    kind: "create_project",
    name: "Reschedule fixture",
    color: "#729ce7",
  });
  const project = (await get()).state.projects.find(
    (item) => item.name === "Reschedule fixture",
  )!;
  const draft = {
    kind: "create_task",
    project_id: project.id,
    estimate_seconds: 1800,
    deadline: now - 86_400_000,
    priority: "normal",
    timer_mode: "manual",
  } as const;
  const target = "Change one booking";
  await execute({ ...draft, title: "Overdue backlog" });
  await execute({ ...draft, title: target, planned_start: at("08:00") });
  await execute({
    ...draft,
    title: "Keep its booking",
    planned_start: at("10:00"),
  });
  const before = await get();
  const id = before.state.tasks.find((task) => task.title === target)!.id;
  const otherBookings = before.state.meta.plan.filter(
    (block) => block.task_id !== id,
  );
  await page.goto("/");
  await page.getByLabel("Timeline date", { exact: true }).fill(day);
  const board = page.getByRole("region", { name: "Tasks by day" });
  await board
    .getByRole("button", { name: `Open ${target} details` })
    .click({ button: "right" });
  await page.getByRole("menuitem", { name: "Reschedule…" }).click();
  const dialog = page.getByRole("dialog");
  await taskDateTime(dialog, "Start").fill(`${day}T09:00`);
  await dialog.getByRole("button", { name: "Preview schedule" }).click();
  const changes = dialog.getByRole("table", { name: "Schedule changes" });
  await expect(
    changes.getByRole("cell", { name: target, exact: true }),
  ).toBeVisible();
  await expect(changes.getByRole("row")).toHaveCount(2);
  await expect(changes.getByRole("checkbox", { name: /^Extend / })).toHaveCount(
    1,
  );
  expect((await get()).state.meta.plan).toEqual(before.state.meta.plan);
  await applyReviewedSchedule(page);
  await expect(dialog).toHaveCount(0);
  const after = await get();
  expect(after.state.meta.plan.filter((block) => block.task_id !== id)).toEqual(
    otherBookings,
  );
  expect(after.state.tasks.filter((task) => task.id !== id)).toEqual(
    before.state.tasks.filter((task) => task.id !== id),
  );
  expect(after.state.tasks.find((task) => task.id === id)).toMatchObject({
    planned_start: at("09:00"),
    deadline: draft.deadline,
  });
  expect(after.state.segments).toEqual(before.state.segments);
  await page.reload();
  await page.getByLabel("Timeline date", { exact: true }).fill(day);
  await expect(
    board.getByRole("button", { name: `Open ${target} details` }),
  ).toBeVisible();
  await expect(
    board.getByRole("region", { name: "Unscheduled", exact: true }),
  ).toContainText("Overdue backlog");
});

test("break context menus control tracking and review changes to the plan", async ({
  page,
}) => {
  const now = Date.now();
  const offset = 12 - new Date(now).getUTCHours();
  const zone =
    offset === 0
      ? "UTC"
      : `Etc/GMT${offset > 0 ? "-" : "+"}${Math.abs(offset)}`;
  const date = localDate(now, zone);
  const request = async (body: Request): Promise<Reply> => {
    const reply: Reply = await (
      await page.request.post("/__openwork", { data: body })
    ).json();
    expect(reply.error).toBeNull();
    return reply;
  };
  const get = async () => (await request({ kind: "snapshot", date })).snapshot!;
  const execute = async (
    action: Extract<Request, { kind: "execute" }>["action"],
  ) =>
    request({
      kind: "execute",
      operation: randomUUID(),
      expected: (await get()).state.meta.version,
      action,
    });
  await execute({ kind: "stop" });
  await execute({
    kind: "save_calendar",
    calendar: {
      ...(await get()).state.meta.calendar,
      timezone: zone,
      accepted: true,
      workdays: [1, 2, 3, 4, 5, 6, 7],
      start_minute: 0,
      end_minute: 1440,
      break_start: 0,
      break_end: 0,
      holidays: [],
    },
  });
  await execute({
    kind: "create_project",
    name: "Break menu fixture",
    color: "#729ce7",
  });
  const project = (await get()).state.projects.find(
    (item) => item.name === "Break menu fixture",
  )!;
  const task = "Work before coffee";
  await execute({
    kind: "create_task",
    project_id: project.id,
    title: task,
    estimate_seconds: 1800,
    deadline: null,
    priority: "normal",
    timer_mode: "manual",
  });
  const fixture = await get();
  for (const entry of fixture.state.breaks) {
    if (
      !entry.archived &&
      entry.end > fixture.now &&
      entry.start < fixture.now + 41 * 60_000
    ) {
      await execute({
        kind: "apply_timeline",
        edit: { kind: "break", entry: { ...entry, archived: true } },
        anchor: (await get()).now,
        extend_deadlines: [],
        reason: "Clear overlapping break fixtures",
      });
    }
  }
  const start = (await get()).now + 4000;
  const entry = {
    id: `break-${randomUUID()}`,
    title: "Review coffee",
    break_type: "coffee",
    preferred_start: start,
    start,
    end: start + 40 * 60_000,
    mode: "at_time",
    archived: false,
  };
  await execute({
    kind: "apply_timeline",
    edit: { kind: "break", entry },
    anchor: start - 4000,
    extend_deadlines: [],
    reason: "Plan a private break",
  });
  await page.goto("/");
  const planned = page.getByRole("button", {
    name: /^Review coffee break, planned/,
  });
  const live = page.locator(".time-lane.actual .recording[data-break-id]");
  const menu = page.getByRole("menu", {
    name: "Break actions for Review coffee",
  });
  const item = (name: string) =>
    menu.getByRole("menuitem", { name, exact: true });
  const rightClick = (card = planned) => card.click({ button: "right" });
  const dialog = page.getByRole("dialog");
  await expect(planned).toBeVisible();
  await expect.poll(() => Date.now()).toBeGreaterThan(start);
  await rightClick();
  await expect(item("Start break")).toBeFocused();
  await item("Finish break…").click();
  await expect(
    dialog.getByRole("heading", { name: "Review changes" }),
  ).toBeVisible();
  await dialog.getByRole("button", { name: "Cancel", exact: true }).click();
  expect((await get()).state.breaks.find((b) => b.id === entry.id)).toEqual(
    entry,
  );

  await rightClick();
  await item("Start break").click();
  await expect(live).toBeVisible();
  await rightClick(live);
  await item("Pause break").click();
  await expect(live).toHaveCount(0);
  await expect(planned).toContainText("Paused");
  const paused = await get();
  expect(paused.active).toBeNull();
  const first = paused.state.segments.find(
    (s) => s.activity.title === entry.title,
  )!;
  expect(first.end).toBeGreaterThan(first.start);

  await page.reload();
  await expect(planned).toContainText("Paused");
  await page
    .getByRole("button", { name: `Start ${task} on day board` })
    .click();
  await expect(
    page.getByRole("region", { name: "Activity timer" }),
  ).toContainText(task);
  await planned.press("Shift+F10");
  await expect(item("Resume break")).toBeFocused();
  await item("Resume break").press("Enter");
  await expect(live).toBeVisible();
  await rightClick(live);
  await expect(item("Shorten planned break…")).toBeVisible();
  await item("Finish break & resume previous").click();
  await expect(live).toHaveCount(0);
  await expect(
    page.getByRole("region", { name: "Activity timer" }),
  ).toContainText(task);
  const resumed = await get();
  const records = resumed.state.segments.filter(
    (s) => s.activity.title === entry.title,
  );
  expect(records).toHaveLength(2);
  expect(records[0]).toEqual(first);
  expect(records[1].start).toBeGreaterThan(first.end!);
  expect(records[1].end).toBeLessThanOrEqual(resumed.active!.start);
  expect(resumed.state.breaks.find((b) => b.id === entry.id)).toEqual(entry);

  await rightClick();
  await item("Start break").click();
  await expect(live).toBeVisible();
  await rightClick();
  await item("Finish break").click();
  await expect(live).toHaveCount(0);
  const ended = await get();
  expect(ended.active).toBeNull();
  expect(
    ended.state.segments.filter((s) => s.activity.title === entry.title),
  ).toHaveLength(3);

  await rightClick();
  await item("Finish break…").click();
  await applyReviewedSchedule(page);
  await expect(dialog).toHaveCount(0);
  const shortened = await get();
  expect(
    shortened.state.breaks.find((b) => b.id === entry.id)!.end,
  ).toBeLessThan(entry.end);
  expect(shortened.state.segments).toEqual(ended.state.segments);

  await rightClick();
  await item("Remove planned break…").click();
  await expect(
    dialog.getByText("Remove planned break", { exact: true }),
  ).toBeVisible();
  await applyReviewedSchedule(page);
  await expect(planned).toHaveCount(0);
  const after = await get();
  expect(after.state.breaks.find((b) => b.id === entry.id)?.archived).toBe(
    true,
  );
  expect(after.state.segments).toEqual(ended.state.segments);
});

test("an unfinished task can resume after its auto-stop at planned finish", async ({
  page,
}) => {
  const { get, execute, project } = await boardFixture(
    page,
    "Resume after finish fixture",
  );
  // A previous browser scenario may have booked the slot needed for this real-time stop.
  const { state, now } = await get();
  const conflicts = new Set(
    state.meta.plan
      .filter((block) => block.start < now + 60_000 && block.end > now)
      .map((block) => block.task_id),
  );
  for (const id of conflicts) {
    await execute({
      kind: "update_task",
      id,
      status: "blocked",
      reason: "Free the auto-stop test slot",
    });
  }
  const title = "Finish the remaining work";
  await execute({
    kind: "create_task",
    project_id: project.id,
    title,
    estimate_seconds: 7,
    deadline: Date.now() - 3600000,
    priority: "normal",
    timer_mode: "planned",
    planned_start: Date.now() + 2000,
    auto_start: false,
  });
  const before = await get();
  const task = before.state.tasks.find((t) => t.title === title)!;
  const booking = before.state.meta.plan.find((b) => b.task_id === task.id)!;
  await expect.poll(() => Date.now()).toBeGreaterThan(booking.start + 100);
  await execute({
    kind: "start",
    activity: {
      task_id: task.id,
      project_id: project.id,
      title,
      category: "focus",
      notes: "",
    },
  });
  await expect
    .poll(async () => (await get()).active, { timeout: 10_000 })
    .toBeNull();
  const stopped = await get();
  const first = stopped.state.segments.find(
    (s) => s.activity.task_id === task.id,
  )!;
  expect(first.end).toBe(booking.end);

  await page.goto("/");
  const board = page.getByRole("region", { name: "Tasks by day" });
  const resume = board.getByRole("button", {
    name: `Resume ${title} on day board`,
  });
  const dialog = page.getByRole("dialog").filter({
    has: page.getByRole("heading", { name: "Resume task", exact: true }),
  });
  await expect(resume).toBeEnabled();
  await resume.click();
  await expect(dialog).toContainText("Stop this session manually.");
  await dialog.getByRole("button", { name: "Cancel", exact: true }).click();
  expect((await get()).active).toBeNull();

  await board.getByRole("button", { name: `Open ${title} details` }).click();
  const inspector = page.getByRole("complementary", { name: "Task inspector" });
  await inspector
    .getByRole("button", { name: "Resume task", exact: true })
    .click();
  await dialog.getByRole("button", { name: "Resume now", exact: true }).click();
  const timer = page.getByRole("region", { name: "Activity timer" });
  await expect(timer).toContainText("Manual stop");
  await expect(timer.getByLabel("Elapsed activity time")).not.toHaveText(
    "00:00:00",
  );
  const resumed = await get();
  expect(resumed.active?.activity.task_id).toBe(task.id);
  expect(resumed.active!.start).toBeGreaterThan(first.end!);
  expect(resumed.state.segments.find((s) => s.id === first.id)).toEqual(first);
  await timer
    .getByRole("button", { name: "Stop current activity", exact: true })
    .click();
  await expect(timer).toContainText("Not tracking");
  const after = await get();
  expect(after.state.meta.plan).toEqual(before.state.meta.plan);
  expect(after.state.tasks.find((t) => t.id === task.id)).toEqual(task);
});

test("task actions log missed time while the timer keeps running", async ({
  page,
}) => {
  const { execute, project } = await boardFixture(page, "Time log fixture");
  const timezone = "UTC";
  const today = localDate(Date.now(), timezone);
  const workDate = localDate(Date.now() - 86_400_000, timezone);
  const noon = Date.parse(`${workDate}T12:00:00Z`);
  async function request(body: Request): Promise<Reply> {
    const response = await page.request.post("/__openwork", { data: body });
    const reply: Reply = await response.json();
    expect(reply.error).toBeNull();
    return reply;
  }
  const get = async (date = today) =>
    (await request({ kind: "snapshot", date })).snapshot!;
  const title = "Investigate the missing timer";
  await execute({
    kind: "create_task",
    title,
    project_id: project.id,
    priority: "normal",
    estimate_seconds: 3600,
    timer_mode: "manual",
    deadline: null,
  });
  const task = (await get()).state.tasks.find(
    (item) => item.project_id === project.id && item.title === title,
  )!;
  await execute({
    kind: "manual",
    activity: {
      title: "Earlier record",
      category: "focus",
      notes: "",
      project_id: null,
      task_id: null,
    },
    start: noon + 10 * 60_000,
    end: noon + 45 * 60_000,
    approximate: false,
    replace_overlaps: false,
    reason: "Fixture recorded work",
  });
  await execute({
    kind: "start",
    activity: {
      title,
      category: "focus",
      notes: "",
      project_id: project.id,
      task_id: task.id,
    },
  });
  const active = (await get()).active!;
  expect(active.activity.task_id).toBe(task.id);

  await page.goto("/");
  await page.getByRole("button", { name: /^Tasks/ }).click();
  const entry = page
    .getByRole("region", { name: "Task list" })
    .getByRole("button", { name: `${title} Running`, exact: true });
  await entry.click({ button: "right" });
  await page
    .getByRole("menu", { name: `Actions for ${title}` })
    .getByRole("menuitem", { name: "Log time…", exact: true })
    .click();
  const dialog = page.getByRole("dialog");
  await expect(
    dialog.getByRole("heading", { name: "Log task time" }),
  ).toBeVisible();
  await expect(dialog.getByText(title, { exact: true })).toBeVisible();
  await taskDateTime(dialog, "End").expectValue(
    localInput(active.start, timezone),
  );

  await taskDateTime(dialog, "Start").fill(`${workDate}T12:15`);
  await taskDateTime(dialog, "End").fill(`${workDate}T12:35`);
  const replace = dialog.getByRole("checkbox", {
    name: "Replace overlapping recorded time",
  });
  await expect(replace).not.toBeChecked();
  const original = (await get(workDate)).state.segments[0];
  await dialog.getByRole("button", { name: "Save time", exact: true }).click();
  await expect(dialog.getByRole("alert")).toContainText(
    "overlaps recorded work",
  );
  expect((await get(workDate)).state.segments).toEqual([original]);

  await replace.check();
  await dialog.getByRole("button", { name: "Save time", exact: true }).click();
  await expect(dialog).toHaveCount(0);
  const recorded = await get(workDate);
  expect(recorded.state.segments).toHaveLength(3);
  expect(
    recorded.state.segments
      .filter((segment) => segment.supersedes === original.id)
      .map(({ start, end }) => [start, end]),
  ).toEqual([
    [noon + 10 * 60_000, noon + 15 * 60_000],
    [noon + 35 * 60_000, noon + 45 * 60_000],
  ]);
  expect(
    recorded.state.segments.find(
      (segment) => segment.activity.task_id === task.id,
    ),
  ).toMatchObject({
    activity: { title, project_id: project.id },
    start: noon + 15 * 60_000,
    end: noon + 35 * 60_000,
    status: "confirmed",
    source: "manual",
  });
  expect(recorded.task_times[task.id]?.confirmed_millis).toBe(20 * 60_000);
  expect(recorded.active?.id).toBe(active.id);

  await entry.click();
  const inspector = page.getByRole("complementary", { name: "Task inspector" });
  await inspector
    .getByRole("button", { name: "Log time", exact: true })
    .click();
  await expect(dialog.getByText(title, { exact: true })).toBeVisible();
  await dialog.getByRole("button", { name: "Close dialog" }).click();
  expect((await get(workDate)).state.segments).toEqual(recorded.state.segments);
});

test("fixing a missed pause trims a split recording at the chosen end", async ({
  page,
}, testInfo) => {
  const { get, execute, draft } = await boardFixture(
    page,
    "Missed pause fixture",
  );
  const title = "Customer order investigation";
  await execute({ ...draft, title });
  const task = (await get()).state.tasks.find((t) => t.title === title)!;
  const date = localDate(Date.now() - 12 * 86_400_000, "UTC");
  const at = (time: string) => Date.parse(`${date}T${time}Z`);
  const log = {
    kind: "manual",
    activity: {
      task_id: task.id,
      project_id: task.project_id,
      title,
      notes: "",
      category: "focus",
    },
    reason: "Missed pause fixture",
    approximate: false,
    replace_overlaps: true,
  } as const;
  await execute({ ...log, start: at("12:21:57"), end: at("13:26:36") });
  await execute({ ...log, start: at("12:56"), end: at("13:00") });
  await page.goto("/");
  await page.getByLabel("Timeline date", { exact: true }).fill(date);
  const block = page.locator(`.time-lane.actual [data-task-id="${task.id}"]`);
  await expect(block).toHaveCount(1);
  await expect(block).toContainText("12:21–13:26");
  const dialog = page.getByRole("dialog");
  const openLog = async () => {
    await block.click({ button: "right" });
    await page.getByRole("menuitem", { name: "Log time…" }).click();
  };
  await openLog();
  await taskDateTime(dialog, "Start").fill(`${date}T12:56`);
  await taskDateTime(dialog, "End").fill(`${date}T13:00`);
  await dialog.getByRole("button", { name: "Review end time" }).click();
  await expect(dialog.getByRole("status")).toContainText("13:00–13:26:36");
  await dialog.getByRole("button", { name: "Close dialog" }).click();
  await expect(block).toContainText("12:21–13:26");
  await openLog();
  await dialog.getByRole("button", { name: "Fix end time" }).click();
  await expect(
    dialog.getByRole("combobox", { name: "Recorded session" }),
  ).toContainText("12:21:57–13:26:36");
  const save = dialog.getByRole("button", { name: "Save correction" });
  await expect(save).toBeDisabled();
  await chooseTime(dialog, "End time", "13:00");
  await expect(dialog.getByRole("status")).toContainText("13:00–13:26:36");
  await dialog.screenshot({
    path: testInfo.outputPath("missed-pause-review.png"),
  });
  await save.click();
  await expect(dialog).toHaveCount(0);
  await expect(block).toContainText("12:21–13:00");
  await expect(block).toHaveCount(1);
  expect((await get()).task_times[task.id]?.confirmed_millis).toBe(
    at("13:00") - at("12:21:57"),
  );
  await block.screenshot({
    path: testInfo.outputPath("missed-pause-corrected.png"),
  });
  await block.click();
  const parts = page.getByRole("group", {
    name: "Recorded sessions at 12:21–13:00",
  });
  await expect(parts.locator(".timeline-session-row")).toHaveCount(2);
  await expect(parts).not.toContainText("13:26");
});

test("outside working hours is a one-time choice on the board, in the task form and for exact starts", async ({
  page,
}, testInfo) => {
  await page.emulateMedia({ colorScheme: "dark" });
  const now = Date.now();
  const offset = 12 - new Date(now).getUTCHours();
  const zone =
    offset === 0
      ? "UTC"
      : `Etc/GMT${offset > 0 ? "-" : "+"}${Math.abs(offset)}`;
  const date = localDate(now, zone);
  const request = async (body: Request): Promise<Reply> => {
    const reply: Reply = await (
      await page.request.post("/__openwork", { data: body })
    ).json();
    expect(reply.error).toBeNull();
    return reply;
  };
  const get = async () => (await request({ kind: "snapshot", date })).snapshot!;
  const execute = async (
    action: Extract<Request, { kind: "execute" }>["action"],
  ) =>
    request({
      kind: "execute",
      operation: randomUUID(),
      expected: (await get()).state.meta.version,
      action,
    });
  await execute({ kind: "stop" });
  await execute({
    kind: "save_calendar",
    calendar: {
      ...(await get()).state.meta.calendar,
      timezone: zone,
      accepted: true,
      workdays: [1, 2, 3, 4, 5, 6, 7],
      start_minute: 540,
      end_minute: 660,
      break_start: 0,
      break_end: 0,
      holidays: [],
    },
  });
  await execute({
    kind: "create_project",
    name: "After-hours project",
    color: "#729ce7",
  });
  const project = (await get()).state.projects.find(
    (item) => item.name === "After-hours project",
  )!;

  const instant = async (time: string) =>
    Number(
      (await request({ kind: "local_instant", value: date + "T" + time }))
        .output,
    );
  await execute({
    kind: "save_event",
    id: null,
    title: "Busy until 14:10",
    start: await instant("11:00"),
    end: await instant("14:10"),
    archived: false,
    reason: "Fixed meeting",
  });
  const title = "Evening deployment";
  await execute({
    kind: "create_task",
    title,
    project_id: project.id,
    estimate_seconds: 3600,
    deadline: null,
    priority: "normal",
    auto_start: false,
  });
  const before = await get();
  const task = before.state.tasks.find((t) => t.title === title)!;
  await page.goto("/");
  const board = page.getByRole("region", { name: "Tasks by day" });
  const card = board.getByRole("button", {
    name: "Open " + title + " details",
    exact: true,
  });
  const today = board.getByRole("heading", { name: "Today", exact: true });
  const dialog = page.getByRole("dialog");
  const choice = dialog.getByRole("checkbox", {
    name: "Allow for this task only",
  });
  const warning = dialog.getByText("Outside working hours", { exact: true });
  await card.dragTo(today);
  await expect(dialog.getByText(/Scheduled start .*09:00/)).toBeVisible();
  await expect(warning).toBeVisible();
  await expect(choice).not.toBeChecked();
  await expect(dialog.locator(".hours-notice")).toContainText("14:10");
  await dialog.screenshot({
    path: testInfo.outputPath("after-hours-review.png"),
  });
  await choice.check();
  await expect(dialog.getByText("Scheduled start 14:10")).toBeVisible();
  await expect(dialog.getByRole("cell", { name: "15:10" })).toBeVisible();
  await choice.uncheck();
  await expect(dialog.getByText(/Scheduled start .*09:00/)).toBeVisible();
  await dialog.getByRole("button", { name: "Cancel", exact: true }).click();
  expect((await get()).state.meta.plan).toEqual(before.state.meta.plan);
  await card.dragTo(today);
  await choice.check();
  await expect(dialog.getByText("Scheduled start 14:10")).toBeVisible();
  await applyReviewedSchedule(page);
  await expect(dialog).toHaveCount(0);
  const saved = await get();
  expect(
    saved.state.meta.plan.find((b) => b.task_id === task.id),
  ).toMatchObject({
    start: await instant("14:10"),
    end: await instant("15:10"),
  });
  await page.getByRole("button", { name: "New task", exact: true }).click();
  const name = "After hours follow-up";
  await dialog.getByLabel("Task name", { exact: true }).fill(name);
  await dialog.getByLabel("Project", { exact: true }).selectOption(project.id);
  await taskDateTime(dialog, "Start").expectValue(
    localDate(now + 86400000, zone) + "T09:00",
  );
  await dialog
    .getByRole("button", { name: /15:10.*outside working hours/i })
    .click();
  await taskDateTime(dialog, "Start").expectValue(date + "T15:10");
  await taskDateTime(dialog, "Due").expectValue(date + "T16:10");
  await expect(choice).toBeChecked();
  await dialog.getByLabel("Auto-start timer").uncheck();
  await dialog.screenshot({ path: testInfo.outputPath("after-hours-add.png") });
  await dialog
    .getByRole("button", { name: "Create task", exact: true })
    .click();
  await expect(dialog).toHaveCount(0);
  await page.reload();
  const created = await get();
  const newTask = created.state.tasks.find((t) => t.title === name)!;
  expect(
    created.state.meta.plan.find((b) => b.task_id === newTask.id),
  ).toMatchObject({
    start: await instant("15:10"),
    end: await instant("16:10"),
  });
  await card.click();
  await page
    .getByRole("button", { name: "Schedule task", exact: true })
    .click();
  await taskDateTime(dialog, "Start").fill(date + "T18:00");
  await dialog.getByRole("button", { name: "Preview schedule" }).click();
  await expect(warning).toBeVisible();
  await expect(dialog.getByText("Scheduled start 18:00")).toBeVisible();
  await expect(choice).toHaveCount(0);
  await applyReviewedSchedule(page);
  await expect(dialog).toHaveCount(0);
  const after = await get();
  expect(
    after.state.meta.plan.find((b) => b.task_id === task.id),
  ).toMatchObject({
    start: await instant("18:00"),
    end: await instant("19:00"),
  });
  expect(after.state.meta.calendar).toEqual(before.state.meta.calendar);
  expect(after.state.projects).toEqual(before.state.projects);
  expect(after.state.segments).toEqual(before.state.segments);
});

test("resumed task clocks and progress include earlier work today only", async ({
  page,
}, testInfo) => {
  const { execute, get, draft } = await boardFixture(page, "Daily clock");
  const now = (await get()).now;
  const offset = 12 - new Date(now).getUTCHours();
  const timezone =
    offset === 0
      ? "UTC"
      : `Etc/GMT${offset > 0 ? "-" : "+"}${Math.abs(offset)}`;
  await execute({
    kind: "save_calendar",
    calendar: { ...(await get()).state.meta.calendar, timezone },
  });
  const title = "Review inventory";
  const hour = 3600_000;
  await execute({
    ...draft,
    title,
    planned_start: now,
    estimate_seconds: 3 * 3600,
  });
  const task = (await get()).state.tasks.find(
    (t) => t.project_id === draft.project_id,
  )!;
  const activity = {
    task_id: task.id,
    project_id: task.project_id,
    title,
    category: "focus",
    notes: "",
  };
  // Reserve two exact hours in the private fixture, even if a prior scenario
  // placed a test record in one of these windows.
  for (const hoursAgo of [26, 2]) {
    await execute({
      kind: "manual",
      activity,
      start: now - hoursAgo * hour,
      end: now - (hoursAgo - 1) * hour,
      approximate: false,
      replace_overlaps: true,
      reason: "Earlier work on the same ticket",
    });
  }
  await execute({ kind: "start", activity });
  await page.emulateMedia({ colorScheme: "dark" });
  await page.goto("/");
  const timer = page.getByRole("region", { name: "Activity timer" });
  const elapsed = timer.getByLabel("Elapsed activity time");
  const card = page.locator(`.board-task[data-task-id="${task.id}"]`);
  const daily = card.getByLabel(`Time today for ${title}`);
  await expect(elapsed).toHaveText(/^01:00:/);
  await expect(timer.getByLabel("Active task total time")).toHaveText(
    /^02:00:/,
  );
  await expect(daily).toHaveText(/^01:00:/);
  await timer.getByRole("button", { name: "Pause timer" }).click();
  const resume = timer.getByRole("button", { name: "Resume timer" });
  await expect(resume).toBeVisible();
  const paused = (await get()).task_times[task.id]!.today_millis;
  const frozen = new Date(paused).toISOString().slice(11, 19);
  await expect(elapsed).toHaveText(frozen);
  await expect(daily).toHaveText(frozen);
  await resume.click();
  await expect(
    timer.getByRole("button", { name: "Pause timer" }),
  ).toBeVisible();
  await expect(elapsed).not.toHaveText(frozen);
  await expect(elapsed).toHaveText(/^01:00:/);
  await expect(daily).toHaveText(/^01:00:/);
  const progress = await card
    .locator(".board-progress span")
    .evaluate((el) => parseFloat(el.style.width));
  expect(progress).toBeGreaterThanOrEqual(33);
  expect(progress).toBeLessThan(34);
  await page.screenshot({ path: testInfo.outputPath("daily-clock.png") });
  await timer.getByRole("button", { name: "Open focus view" }).click();
  await expect(
    page.getByRole("dialog").getByLabel("Elapsed activity time"),
  ).toHaveText(/^01:00:/);
  await page.keyboard.press("Escape");
  await page.setViewportSize({ width: 1000, height: 700 });
  await page.reload();
  await expect(elapsed).toHaveText(/^01:00:/);
  await expect(timer.getByLabel("Active task total time")).toHaveText(
    /^02:00:/,
  );
  await page.screenshot({
    path: testInfo.outputPath("daily-clock-compact.png"),
  });
  await timer.getByRole("button", { name: "Stop current activity" }).click();
  await expect(timer).toContainText("Not tracking");
});
