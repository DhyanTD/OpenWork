import { expect, test } from "@playwright/test";

test("profiles keep separate calendars, tasks and timers across switches", async ({
  page,
}, testInfo) => {
  const dialog = page.getByRole("dialog");
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  const choose = (name: string) =>
    dialog.getByRole("button", { name, exact: true });
  const current = (name: string) => button(`Switch profile · ${name}`);
  const sidebar = page.getByRole("complementary", {
    name: "Workspace navigation",
  });
  // An isolated run has a fresh Work calendar. Other fixtures may already have set it up.
  await page.addLocatorHandler(
    page.getByRole("dialog", { name: "Welcome to Open Work" }),
    async () => choose("Close dialog").click(),
  );
  await page.goto("/");

  await current("Work").click();
  await expect(choose("Work")).toHaveAttribute("aria-current", "true");
  await dialog.screenshot({ path: testInfo.outputPath("profiles-light.png") });
  await choose("Personal").click();
  await expect(
    page.getByRole("dialog", { name: "Set up Personal" }),
  ).toBeVisible();
  await choose("Save working hours").click();
  await button("Explore an example day").click();
  const title = "Build the authentication flow";
  const findTask = sidebar.getByLabel("Find a task", { exact: true });
  await findTask.fill(title);
  await sidebar
    .getByRole("button", { name: `Start ${title}`, exact: true })
    .click();
  await expect(button("Pause timer")).toBeEnabled();
  await current("Personal").click();
  await expect(choose("Work")).toBeDisabled();
  await expect(dialog.getByRole("alert")).toContainText("Pause or stop");
  await choose("Close dialog").click();
  await button("Pause timer").click();
  const resume = sidebar.getByRole("button", {
    name: `Resume ${title}`,
    exact: true,
  });
  await expect(resume).toBeEnabled();
  await current("Personal").click();
  await choose("New profile").click();
  const field = dialog.getByLabel("Profile name");
  await expect(field).toBeFocused();
  await expect(choose("Create & switch")).toBeDisabled();
  await field.fill("  work  ");
  await choose("Create & switch").click();
  await expect(dialog.getByRole("alert")).toContainText("already exists");
  await field.fill("Studio");
  await field.press("Enter");
  await expect(
    page.getByRole("dialog", { name: "Set up Studio" }),
  ).toBeVisible();
  await choose("Save working hours").click();
  await expect(current("Studio")).toBeVisible();
  await expect(sidebar).not.toContainText("Platform");
  await expect(button("Explore an example day")).toBeVisible();
  await expect(page.getByText(title, { exact: true })).toHaveCount(0);
  await page.reload();
  await expect(current("Studio")).toBeVisible();

  await page.setViewportSize({ width: 1000, height: 700 });
  await page.emulateMedia({ colorScheme: "dark" });
  await page.keyboard.press("Control+k");
  const search = page.getByRole("combobox", { name: "Find a command or task" });
  await search.fill("profile");
  await search.press("Enter");
  await choose("Rename Studio").click();
  await field.fill("Freelance");
  await choose("Save name").click();
  await expect(choose("Freelance")).toHaveAttribute("aria-current", "true");
  await dialog.screenshot({ path: testInfo.outputPath("profiles-dark.png") });
  await choose("Close dialog").click();
  await page
    .locator(".profile-footer")
    .screenshot({ path: testInfo.outputPath("profile-footer.png") });
  await current("Freelance").click();
  await choose("Personal").click();
  await expect(current("Personal")).toBeVisible();
  await findTask.fill(title);
  await expect(resume).toBeEnabled();
  await current("Personal").click();
  await expect(choose("Freelance")).toBeEnabled();
  await choose("Work").click();
  await expect(current("Work")).toBeAttached();
});
