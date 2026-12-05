import { test, expect } from "@playwright/test";
import { chmod, copyFile, mkdir, writeFile } from "node:fs/promises";
import type { Reply } from "../../src/contracts";

test("Zoho task picker searches the full project and saves one local link", async ({
  page,
}, testInfo) => {
  await mkdir(testInfo.outputDir, { recursive: true });
  const fixture = testInfo.outputPath("ozt");
  const mode = testInfo.outputPath("fake-mode");
  await copyFile(
    new URL("../../src-tauri/tests/fixtures/fake_ozt.py", import.meta.url),
    fixture,
  );
  await chmod(fixture, 0o700);
  await writeFile(mode, "signed-out");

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
  if (await onboarding.isVisible()) await onboarding.click();
  const demo = page.getByRole("button", { name: "Explore an example day" });
  if (await demo.isVisible()) {
    await demo.click();
    await expect(demo).toBeHidden();
  }

  await page.keyboard.press("Control+n");
  const dialog = page.getByRole("dialog");
  const name = dialog.getByRole("textbox", { name: "Task name", exact: true });
  const fromZoho = dialog.getByRole("button", { name: "From Zoho" });
  await fromZoho.click();
  await expect(
    dialog.getByText("Connect OZT in Integrations to browse Zoho tasks."),
  ).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(name).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);

  await page.getByRole("button", { name: "Integrations", exact: true }).click();
  await page.getByRole("button", { name: "Connect isolated profile" }).click();
  await dialog.getByLabel("Absolute path to ozt").fill(fixture);
  await dialog.getByLabel("Trusted broker URL").fill("https://example.test");
  await dialog.getByLabel("Portal ID").fill("7");
  await dialog.getByLabel("Project ID").fill("9");
  await dialog.getByLabel("Your account label").fill("Synthetic OZT");
  await dialog.getByRole("button", { name: "Create connection" }).click();
  await expect(dialog).toHaveCount(0);

  await page.keyboard.press("Control+n");
  await name.fill("Local draft");
  await dialog
    .getByRole("textbox", { name: "Description", exact: true })
    .fill("Local notes");
  await fromZoho.click();
  const search = dialog.getByRole("searchbox", { name: "Search Zoho tasks" });
  const refresh = dialog.getByRole("button", { name: "Refresh" });
  await expect(search).toBeFocused();
  await expect(dialog.getByRole("alert")).toHaveText(
    "Sign in to Zoho in Integrations, then retry.",
  );
  await writeFile(mode, "success");
  await refresh.click();
  await expect(dialog.getByText("Warehouse operations")).toBeVisible();
  await dialog.getByRole("button", { name: "Show more" }).click();
  await expect(
    dialog.getByRole("button", { name: /Warehouse task 51 OPS-T51/ }),
  ).toBeFocused();
  await search.fill("No such task");
  await expect(dialog.getByText("No matching tasks.")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(name).toHaveValue("Local draft");

  await fromZoho.click();
  await search.fill("ops-t120");
  await writeFile(mode, "task-read-failure");
  await refresh.click();
  await expect(dialog.getByRole("alert")).toContainText(
    "Showing the last fetched list.",
  );
  await expect(dialog.getByText("private fixture detail")).toHaveCount(0);
  await testInfo.attach("Zoho task picker", {
    body: await dialog.screenshot(),
    contentType: "image/png",
  });
  await search.press("ArrowDown");
  const result = dialog.getByRole("button", {
    name: /Warehouse task 120 OPS-T120/,
  });
  await expect(result).toBeFocused();
  await result.press("Enter");
  await expect(name).toHaveValue("Warehouse task 120");
  await expect(
    dialog.getByText("Zoho OPS-T120", { exact: true }),
  ).toBeVisible();
  await expect(
    dialog.getByRole("textbox", { name: "Description", exact: true }),
  ).toHaveValue("Local notes");
  await name.fill("Local warehouse task");
  await dialog
    .getByRole("checkbox", { name: "Schedule automatically" })
    .uncheck();
  await dialog
    .getByRole("spinbutton", { name: "Remaining effort · minutes" })
    .fill("30");
  await dialog.getByRole("button", { name: "Clear due time" }).click();
  await dialog
    .getByRole("button", { name: "Create task", exact: true })
    .click();
  await expect(dialog).toHaveCount(0);

  await writeFile(mode, "success");
  await page.reload();
  await expect(
    page.getByRole("button", { name: "New task", exact: true }),
  ).toBeVisible();
  await page.keyboard.press("Control+n");
  await fromZoho.click();
  await search.fill("OPS-T120");
  await expect(result).toContainText("Open in Open Work");
  await result.click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(
    page.getByRole("heading", { name: "Local warehouse task", exact: true }),
  ).toBeVisible();
  await expect(page.getByText(/Zoho OPS-T120/)).toBeVisible();
  const reply = await page.request.post("/__openwork", {
    data: { kind: "snapshot", date: "2026-12-07" },
  });
  const { snapshot } = (await reply.json()) as Reply;
  const linked = snapshot?.state.tasks.filter(
    (task) => task.external?.key === "OPS-T120",
  );
  expect(linked).toHaveLength(1);
  expect(linked?.[0]).toMatchObject({
    deadline: null,
    estimate_seconds: 1800,
    external: { task_id: "123456789012345679019", due_date: "2027-01-08" },
  });
});
