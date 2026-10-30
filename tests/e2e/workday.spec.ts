import { expect, test } from "@playwright/test";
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
});
