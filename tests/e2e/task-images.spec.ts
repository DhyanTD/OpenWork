import { expect, test } from "@playwright/test";
import type { Reply, Request } from "../../src/contracts";

const png =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGOwatgOAAJpAXJgUYQsAAAAAElFTkSuQmCC";

test("task descriptions accept uploaded and pasted images", async ({
  page,
}) => {
  async function bridge(data: Request) {
    const result = await page.request.post("/__openwork", { data });
    const reply: Reply = await result.json();
    expect(reply.error).toBeNull();
    return reply;
  }
  const snapshot = await bridge({
    kind: "snapshot",
    date: new Intl.DateTimeFormat("en-CA", {
      timeZone: "Asia/Kolkata",
    }).format(),
  });
  await bridge({
    kind: "execute",
    operation: crypto.randomUUID(),
    expected: snapshot.snapshot!.state.meta.version,
    action: { kind: "demo" },
  });
  await page.goto("/");
  const title = "Task with screenshots";
  await page
    .locator(".window-chrome")
    .getByRole("button", { name: "New task", exact: true })
    .click();
  const form = page.getByRole("dialog").filter({
    has: page.getByRole("textbox", { name: "Task name", exact: true }),
  });
  await form
    .getByRole("textbox", { name: "Task name", exact: true })
    .fill(title);
  await form
    .getByRole("checkbox", { name: "Schedule automatically", exact: true })
    .uncheck();
  const description = form.getByRole("textbox", {
    name: "Description",
    exact: true,
  });
  await description.fill("Compare these screenshots.");
  const chooser = page.waitForEvent("filechooser");
  await form.getByRole("button", { name: "Add image", exact: true }).click();
  await (
    await chooser
  ).setFiles({
    name: "selected.png",
    mimeType: "image/png",
    buffer: Buffer.from(png, "base64"),
  });
  await expect(
    form.getByRole("button", { name: "View selected.png" }),
  ).toBeVisible();
  await description.evaluate((field, encoded) => {
    const bytes = Uint8Array.from(atob(encoded), (character) =>
      character.charCodeAt(0),
    );
    const clipboard = new DataTransfer();
    clipboard.items.add(new File([bytes], "pasted.png", { type: "image/png" }));
    // Some webviews expose the image item without filling the file list.
    Object.defineProperty(clipboard, "files", { value: [] });
    field.dispatchEvent(
      new ClipboardEvent("paste", {
        bubbles: true,
        cancelable: true,
        clipboardData: clipboard,
      }),
    );
  }, png);
  await expect(
    form.getByRole("button", { name: "View pasted.png" }),
  ).toBeVisible();
  await expect(description).toHaveValue("Compare these screenshots.");
  await form.getByRole("button", { name: "Create task", exact: true }).click();
  await expect(form).toHaveCount(0);
  await page.reload();

  const sidebar = page.getByRole("complementary", {
    name: "Workspace navigation",
  });
  await sidebar
    .getByRole("textbox", { name: "Find a task", exact: true })
    .fill(title);
  await sidebar.getByRole("button", { name: title, exact: true }).click();
  const inspector = page.getByRole("complementary", { name: "Task inspector" });
  await expect(inspector).toContainText("Compare these screenshots.");
  await expect(
    inspector.getByRole("button", { name: "View pasted.png" }),
  ).toBeVisible();
  await inspector.getByRole("button", { name: "View selected.png" }).click();
  const enlarged = page.getByRole("img", { name: "selected.png" });
  await expect(enlarged).toBeVisible();
  await expect
    .poll(() =>
      enlarged.evaluate((image) => (image as HTMLImageElement).naturalWidth),
    )
    .toBe(1);
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Close dialog" })
    .click();

  await inspector
    .getByRole("button", { name: "Edit task", exact: true })
    .click();
  await form.getByRole("button", { name: "Remove selected.png" }).click();
  await form.getByLabel("Reason for this change").fill("Keep the pasted image");
  await form
    .getByRole("button", { name: "Save revision", exact: true })
    .click();
  await expect(form).toHaveCount(0);
  await expect(
    inspector.getByRole("button", { name: "View selected.png" }),
  ).toHaveCount(0);
  await expect(
    inspector.getByRole("button", { name: "View pasted.png" }),
  ).toBeVisible();
});
