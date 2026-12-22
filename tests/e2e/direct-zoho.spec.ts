import { expect, test } from "@playwright/test";
import { createServer } from "node:http";
import { once } from "node:events";
import type { Action, Reply, Request } from "../../src/contracts";

const ticket = {
  id: "32913500000000000318",
  name: "Verify recurring inventory",
  prefix: "INV-T4",
  tasklist: { id: "11" },
};
const closedTicket = {
  id: "32913500000000000319",
  name: "Previous work",
  prefix: "INV-T5",
  tasklist: { id: "12" },
  status: { id: "54", name: "Closed", is_closed_type: true },
};
const nextProjectTask = {
  id: "32913500000000000320",
  name: "Refresh nightly report",
  prefix: "REP-T1",
};
const token = "private-fixture-access";
const refreshToken = "private-fixture-refresh";
const brokerCredential = "private-fixture-binding";

test("Zoho links existing local tasks and sends reviewed time to the selected project", async ({
  page,
}, testInfo) => {
  const offset = 12 - new Date().getUTCHours();
  const timezone =
    offset === 0
      ? "UTC"
      : `Etc/GMT${offset > 0 ? "-" : "+"}${Math.abs(offset)}`;
  const date = new Intl.DateTimeFormat("en-CA", {
    timeZone: timezone,
  }).format();
  let origin = "";
  let polls = 0;
  let refreshes = 0;
  let dropReceipt = false;
  const published: {
    id: string;
    name: string;
    prefix: string;
    tasklist: { id: string };
    description?: string;
    priority?: string;
  }[] = [];
  const edits: Record<string, unknown>[] = [];
  const publications: Record<string, unknown>[] = [];
  const statuses = [
    { id: "51", name: "Open", is_closed_type: false },
    { id: "53", name: "QA Review", is_closed_type: false },
    closedTicket.status,
  ];
  const taskStatuses = new Map<string, (typeof statuses)[number]>();
  const withStatus = (task: typeof ticket) => ({
    ...task,
    status: taskStatuses.get(task.id) ?? statuses[0],
  });
  const changes: { task: string; status: string }[] = [];
  let dropTaskReceipt = false;
  let rejectTask = false;
  let archiveBacklog = false;
  const writes: { path: string; body: Record<string, unknown> }[] = [];
  const server = createServer(async (request, response) => {
    const { pathname: path, searchParams } = new URL(request.url!, origin);
    function send(value: unknown, status = 200) {
      response
        .writeHead(status, { "Content-Type": "application/json" })
        .end(JSON.stringify(value));
    }
    async function body() {
      const pieces = [];
      for await (const chunk of request) pieces.push(chunk);
      return JSON.parse(Buffer.concat(pieces).toString()) as Record<
        string,
        unknown
      >;
    }
    if (path === "/v1/oauth/device/start" && request.method === "POST") {
      return send({
        attemptId: "7c356351-0390-4130-bfe5-d440fa182819",
        userCode: "FIXTURE-4",
        verificationUrl: "https://accounts.zoho.com/device",
        intervalMs: 5000,
        expiresInMs: 180_000,
      });
    }
    if (path.startsWith("/v1/oauth/device/")) {
      if (!polls++) return send({ error: "authorization_pending" }, 202);
      return send({
        accessToken: token,
        refreshToken,
        brokerCredential,
        accountsServer: origin,
        projectsApiOrigin: origin,
        expiresIn: 10,
      });
    }
    if (path === "/v1/oauth/refresh" && request.method === "POST") {
      expect(await body()).toMatchObject({
        refreshToken,
        brokerCredential,
        accountsServer: origin,
      });
      refreshes++;
      return send({ accessToken: token, expiresIn: 3600 });
    }
    if (path === "/oauth/user/info") {
      if (request.headers.authorization !== `Zoho-oauthtoken ${token}`)
        return send({}, 401);
      return send({ ZUID: "923", Display_Name: "Example Engineer" });
    }
    if (request.headers.authorization !== `Bearer ${token}`)
      return send({}, 401);
    if (path === "/api/v3.1/portals")
      return send({
        portals: [
          { id: "7", portal_name: "Operations" },
          { id: "8", portal_name: "Sandbox" },
        ],
      });
    if (path === "/api/v3/portal/7/projects")
      return send({
        projects: [
          { id: "9", name: "Inventory" },
          { id: "10", name: "Reports" },
        ],
      });
    if (path === "/api/v3/portal/8/projects")
      return send([{ id: "11", name: "QA" }]);
    if (path === "/api/v3/portal/7/settings/global-statuses") {
      expect(searchParams.get("module")).toBe("tasks");
      return send(statuses);
    }
    if (path === "/api/v3/portal/7/projects/9/tasklists") {
      return send({
        tasklists: [
          {
            id: "11",
            name: "Backlog",
            status: archiveBacklog ? "closed" : "open",
          },
          { id: "12", name: "Old list", status: "closed" },
          { id: "13", name: "Sprint" },
        ],
      });
    }
    if (path === "/api/v3/portal/7/projects/9/tasks") {
      if (request.method === "POST") {
        const payload = await body();
        publications.push(payload);
        if (rejectTask) return send({}, 422);
        const created = {
          id: "3291350000000000034" + publications.length,
          name: String(payload.name),
          prefix: "INV-T" + (published.length + 6),
          tasklist: payload.tasklist as { id: string },
          description: String(payload.description ?? ""),
          priority: String(payload.priority ?? "none"),
        };
        published.push(created);
        if (dropTaskReceipt) return response.destroy();
        return send({ tasks: [withStatus(created)] }, 201);
      }
      return send({
        tasks: [withStatus(ticket), closedTicket, ...published.map(withStatus)],
      });
    }
    const remoteTask = [ticket, ...published].find(
      (task) => path === `/api/v3/portal/7/projects/9/tasks/${task.id}`,
    );
    if (remoteTask) {
      if (request.method === "PATCH") {
        const payload = await body();
        const newStatus = statuses.find(
          (status) =>
            JSON.stringify(payload) ===
            JSON.stringify({ status: { id: status.id } }),
        );
        if (newStatus) {
          changes.push({ task: remoteTask.id, status: newStatus.id });
          taskStatuses.set(remoteTask.id, newStatus);
        } else if (
          Object.keys(payload).every((key) =>
            ["name", "description", "priority"].includes(key),
          )
        ) {
          edits.push(payload);
          Object.assign(remoteTask, payload);
        } else {
          return send({}, 422);
        }
      }
      return send({ tasks: [withStatus(remoteTask)] });
    }
    if (path === "/api/v3/portal/7/projects/10/tasks")
      return send([nextProjectTask]);
    if (
      [
        "/api/v3/portal/7/projects/9/log",
        "/api/v3/portal/7/projects/10/log",
      ].includes(path) &&
      request.method === "POST"
    ) {
      writes.push({ path, body: await body() });
      if (dropReceipt) return response.destroy();
      return send(
        {
          time_logs: [
            {
              log_details: [
                { id: String(34913500000000000318n + BigInt(writes.length)) },
              ],
            },
          ],
        },
        201,
      );
    }
    return send({}, 404);
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  if (!address || typeof address === "string")
    throw new Error("Missing test broker");
  origin = `http://127.0.0.1:${address.port}`;

  async function bridge(data: Request) {
    const response = await page.request.post("/__openwork", { data });
    const raw = await response.text();
    expect(raw).not.toContain(token);
    expect(raw).not.toContain(refreshToken);
    expect(raw).not.toContain(brokerCredential);
    const reply = JSON.parse(raw) as Reply;
    expect(reply.error).toBeNull();
    return reply;
  }
  const snapshot = async () =>
    (await bridge({ kind: "snapshot", date })).snapshot!;
  const execute = async (action: Action) =>
    bridge({
      kind: "execute",
      operation: crypto.randomUUID(),
      expected: (await snapshot()).state.meta.version,
      action,
    });

  try {
    await execute({ kind: "stop" });
    await execute({
      kind: "save_calendar",
      calendar: {
        ...(await snapshot()).state.meta.calendar,
        accepted: true,
        timezone,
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
      name: "Fixture work",
      color: "#799cdc",
    });
    const localProject = (await snapshot()).state.projects.find(
      (p) => p.name === "Fixture work",
    )!;
    const localTitle = "Investigate inventory variance";
    const delayedTitle = "Record monthly inventory";
    const meetingTitle = "Internal team meeting";
    for (const title of [localTitle, delayedTitle, meetingTitle]) {
      await execute({
        kind: "create_task",
        title,
        description: "Compare the source records.",
        project_id: localProject.id,
        estimate_seconds: 900,
        deadline: null,
        priority: "normal",
        timer_mode: "manual",
      });
    }
    await page.goto("/");
    const tasksPage = page.getByRole("button", { name: /^Tasks/ });
    const zohoButton = page.getByRole("button", {
      name: "Zoho Projects",
      exact: true,
    });
    const dialog = page.getByRole("dialog");
    const sync = dialog.getByRole("checkbox", { name: "Sync to Zoho" });
    const createAndSync = dialog.getByRole("button", { name: "Create & sync" });
    await expect(zohoButton).toBeDisabled();
    await page.keyboard.press("Control+n");
    await expect(dialog.getByLabel("Task name")).toBeVisible();
    await expect(sync).toHaveCount(0);
    await dialog.getByRole("button", { name: "Close dialog" }).click();
    const menu = (title: string) =>
      page.getByRole("menu", { name: `Actions for ${title}` });
    async function rightClick(title: string) {
      await page
        .getByRole("region", { name: "Task list" })
        .getByRole("button", { name: title, exact: true })
        .click({ button: "right" });
      await expect(menu(title)).toBeVisible();
    }
    await tasksPage.click();
    await rightClick(localTitle);
    await expect(
      menu(localTitle).getByRole("menuitem", { name: "Add to Zoho…" }),
    ).toHaveCount(0);
    await page.keyboard.press("Escape");
    const integrations = page.getByRole("button", {
      name: "Integrations",
      exact: true,
    });
    await integrations.click();
    await page
      .getByRole("button", { name: "Connect Zoho", exact: true })
      .click();
    await dialog.getByLabel("Broker URL").fill(origin);
    await dialog.getByRole("button", { name: "Continue to Zoho" }).click();
    await expect(dialog.getByText("FIXTURE-4")).toBeVisible();
    await expect(
      dialog.getByRole("link", { name: "Open Zoho sign-in" }),
    ).toHaveAttribute("href", "https://accounts.zoho.com/device");
    await expect(page.getByText("Signed in as Example Engineer")).toBeVisible({
      timeout: 20_000,
    });
    await expect(dialog).toHaveCount(0);
    expect(polls).toBe(2);
    await expect(zohoButton).toBeEnabled();
    await test.step("a new profile has no Zoho session and Work keeps its sign-in", async () => {
      await page.getByRole("button", { name: "Switch profile · Work" }).click();
      await dialog.getByRole("button", { name: "New profile" }).click();
      await dialog.getByLabel("Profile name").fill("Off hours");
      await dialog.getByRole("button", { name: "Create & switch" }).click();
      await expect(
        page.getByRole("dialog", { name: "Set up Off hours" }),
      ).toBeVisible();
      await dialog.getByRole("button", { name: "Close dialog" }).click();
      await integrations.click();
      await expect(
        page.getByRole("button", { name: "Connect Zoho", exact: true }),
      ).toBeVisible();
      await expect(zohoButton).toBeDisabled();
      await page
        .getByRole("button", { name: "Switch profile · Off hours" })
        .click();
      await dialog.getByRole("button", { name: "Work", exact: true }).click();
      await expect(zohoButton).toBeEnabled();
      expect(polls).toBe(2);
    });
    await expect(
      page.getByText("OZT connections", { exact: true }),
    ).toHaveCount(0);
    await tasksPage.click();
    const local = (await snapshot()).state.tasks.find(
      (task) => task.title === localTitle,
    )!;
    async function openPublication(title: string) {
      await rightClick(title);
      await menu(title).getByRole("menuitem", { name: "Add to Zoho…" }).click();
      await expect(
        dialog.getByText("Compare the source records."),
      ).toBeVisible();
    }
    const publishProject = dialog.getByRole("combobox", {
      name: "Zoho project",
    });
    const publishList = dialog.getByRole("combobox", { name: "Task list" });
    const publishButton = dialog.getByRole("button", {
      name: "Create in Zoho",
    });
    const closePublication = () =>
      dialog.getByRole("button", { name: "Close dialog" }).click();

    await page.keyboard.press("Control+n");
    await expect(sync).not.toBeChecked();
    await expect(publishProject).toHaveCount(0);
    await sync.check();
    await expect(createAndSync).toBeDisabled();
    await publishProject.selectOption({ label: "Inventory" });
    await expect(publishList).toBeEnabled();
    await expect(createAndSync).toBeDisabled();
    await sync.uncheck();
    await dialog.getByLabel("Task name").fill("Private draft");
    await dialog.getByLabel("Schedule automatically").uncheck();
    await dialog
      .getByRole("button", { name: "Create task", exact: true })
      .click();
    await expect(dialog).toHaveCount(0);
    expect(
      (await snapshot()).state.tasks.find((t) => t.title === "Private draft")
        ?.external,
    ).toBeNull();
    expect(publications).toHaveLength(0);

    await zohoButton.click();
    const syncControls = dialog.getByRole("group", { name: "Zoho sync state" });
    const unsyncedTab = syncControls.getByRole("button", { name: /^Unsynced/ });
    const syncedTab = syncControls.getByRole("button", { name: /^Synced/ });
    const syncSearch = dialog.getByRole("searchbox", {
      name: "Search Zoho tasks",
    });
    await expect(unsyncedTab).toHaveAttribute("aria-pressed", "true");
    await expect(syncedTab).toBeVisible();
    await syncSearch.fill(localTitle);
    await syncedTab.click();
    await expect(syncedTab).toHaveAttribute("aria-pressed", "true");
    await expect(syncSearch).toHaveValue(localTitle);
    await expect(dialog.getByText("No matching tasks.")).toBeVisible();
    await unsyncedTab.click();
    const unsynced = dialog.getByRole("rowgroup", {
      name: "Unsynced",
      exact: true,
    });
    const synced = dialog.getByRole("rowgroup", {
      name: "Synced",
      exact: true,
    });
    const localRow = () =>
      dialog.getByRole("row").filter({ hasText: localTitle });
    await unsynced
      .getByRole("row")
      .filter({ hasText: localTitle })
      .getByRole("button", { name: "Add to Zoho…" })
      .click();
    await publishProject.selectOption({ label: "Inventory" });
    await publishList.selectOption({ label: "Backlog" });
    await publishButton.click();
    await syncedTab.click();
    await expect(synced.getByText(localTitle, { exact: true })).toBeVisible();
    await closePublication();
    expect(publications).toEqual([
      {
        name: localTitle,
        description: "Compare the source records.",
        tasklist: { id: "11" },
      },
    ]);
    const stored = (await snapshot()).state.tasks.find(
      (task) => task.id === local.id,
    )!;
    expect(stored.external?.key).toBe("INV-T6");
    expect({ ...stored, version: local.version, external: null }).toEqual(
      local,
    );
    await rightClick(localTitle);
    await expect(
      menu(localTitle).getByRole("menuitem", { name: "Add to Zoho…" }),
    ).toHaveCount(0);
    await page.keyboard.press("Escape");

    await openPublication(delayedTitle);
    await expect(publishProject).toHaveValue("9");
    await expect(publishList).toHaveValue("11");
    await publishList.selectOption({ label: "Sprint" });
    await closePublication();

    archiveBacklog = true;
    await page.reload();
    await tasksPage.click();
    await openPublication(delayedTitle);
    await expect(publishProject).toHaveValue("9");
    await expect(publishList).toBeEnabled();
    await expect(publishList).toHaveValue("");
    await expect(publishButton).toBeDisabled();
    await closePublication();

    archiveBacklog = false;
    await page.reload();
    await tasksPage.click();
    await openPublication(delayedTitle);
    await expect(publishProject).toHaveValue("9");
    await expect(publishList).toHaveValue("11");
    dropTaskReceipt = true;
    await publishButton.click();
    await expect(
      dialog.getByRole("heading", { name: "Review Zoho task" }),
    ).toBeVisible();
    await expect(
      dialog.getByRole("button", { name: "Create in Zoho" }),
    ).toHaveCount(0);
    await dialog.getByRole("button", { name: "Close dialog" }).click();
    await page.reload();
    await tasksPage.click();
    await rightClick(delayedTitle);
    await menu(delayedTitle)
      .getByRole("menuitem", { name: "Review Zoho task…" })
      .click();
    await dialog.getByLabel("Zoho task ID").fill(published[1].id);
    await dialog.getByRole("button", { name: "Link Zoho task" }).click();
    await expect(dialog).toHaveCount(0);
    expect(publications).toHaveLength(2);
    expect(
      (await snapshot()).state.tasks.find((task) => task.title === delayedTitle)
        ?.external?.task_id,
    ).toBe(published[1].id);

    await page.keyboard.press("Control+n");
    await dialog.getByRole("button", { name: "From Zoho" }).click();
    const project = dialog.getByRole("combobox", { name: "Zoho project" });
    const portal = dialog.getByRole("combobox", { name: "Zoho portal" });
    const ticketRow = dialog.getByRole("button", {
      name: /Verify recurring inventory INV-T4/,
    });
    await project.selectOption({ label: "Inventory" });
    await expect(ticketRow).toBeVisible();
    expect(refreshes).toBeGreaterThanOrEqual(1);
    await expect(
      dialog.getByRole("button", { name: /Previous work INV-T5/ }),
    ).toHaveCount(0);
    await project.selectOption({ label: "Reports" });
    await expect(
      dialog.getByRole("button", { name: /Refresh nightly report REP-T1/ }),
    ).toBeVisible();
    await expect(ticketRow).toHaveCount(0);
    await portal.selectOption({ label: "Sandbox" });
    await expect(project.getByRole("option", { name: "QA" })).toBeAttached();
    await expect(
      dialog.getByRole("button", { name: /Refresh nightly report REP-T1/ }),
    ).toHaveCount(0);
    await portal.selectOption({ label: "Operations" });
    await project.selectOption({ label: "Inventory" });
    await expect(ticketRow).toBeVisible();
    await dialog.getByRole("button", { name: "Close dialog" }).click();

    await zohoButton.click();
    await dialog
      .getByRole("button", { name: "Zoho tasks", exact: true })
      .click();
    await project.selectOption({ label: "Inventory" });
    const importRow = dialog.getByRole("row", {
      name: /Verify recurring inventory/,
    });
    await importRow.getByRole("button", { name: "Add to Open Work" }).click();
    await expect(dialog.getByLabel("Task name")).toHaveValue(ticket.name);
    await expect(sync).toHaveCount(0);
    await expect(
      dialog.getByText("Zoho INV-T4", { exact: true }),
    ).toBeVisible();
    await dialog
      .getByRole("checkbox", { name: "Schedule automatically" })
      .uncheck();
    await dialog.getByRole("button", { name: "Clear due time" }).click();
    await dialog
      .getByRole("button", { name: "Create task", exact: true })
      .click();
    await expect(dialog).toHaveCount(0);
    const linked = (await snapshot()).state.tasks.find(
      (task) => task.external?.task_id === ticket.id,
    )!;
    expect(linked.external?.key).toBe("INV-T4");
    const inventory = (await snapshot()).state.connections.find(
      (c) => c.id === linked.external?.connection_id,
    )!;
    expect(inventory).toMatchObject({
      portal: "7",
      project: "9",
      direct_zoho: { project_name: "Inventory" },
    });

    async function record(
      title: string,
      hoursAgo: number,
      localTask = linked,
      category = "focus",
    ) {
      const start = Date.now() - hoursAgo * 3600_000;
      await execute({
        kind: "manual",
        activity: {
          title,
          category,
          project_id: localTask.project_id,
          task_id: localTask.id,
          notes: "",
        },
        start,
        end: start + 900_000,
        reason: "Fixture recorded work",
        approximate: false,
        replace_overlaps: false,
      });
      return (await snapshot()).state.segments.find(
        (s) => s.activity.title === title,
      )!.id;
    }
    const confirmed = "Reviewed inventory work";
    await record(confirmed, 5);
    const uncertain = await record("Another session", 4);
    await page.reload();
    await integrations.click();
    const inventoryPanel = page.locator("section").filter({
      has: page.getByRole("heading", { name: "Inventory", exact: true }),
    });
    page.on("dialog", (prompt) => void prompt.accept());
    await inventoryPanel
      .getByRole("button", { name: "Prepare time export" })
      .click();
    await dialog.getByRole("checkbox", { name: new RegExp(confirmed) }).check();
    await expect(
      dialog.getByRole("combobox", { name: "Zoho task", exact: true }),
    ).toHaveValue(ticket.id);
    await dialog.getByRole("button", { name: "Prepare allocation" }).click();
    await expect(dialog).toHaveCount(0);
    expect(writes).toHaveLength(0);

    await page
      .getByRole("combobox", { name: "Zoho project" })
      .selectOption({ label: "Reports" });
    await expect(
      page.getByRole("heading", { name: "Reports", exact: true }),
    ).toBeVisible();
    await inventoryPanel
      .getByRole("button", { name: "Submit reviewed allocations" })
      .click();
    await expect(
      inventoryPanel.getByText("34913500000000000319"),
    ).toBeVisible();
    expect(writes).toHaveLength(1);
    expect(writes[0].body).toMatchObject({
      date,
      hours: "00:15",
      bill_status: "Non Billable",
      module: { id: ticket.id, type: "task" },
    });

    const pending = await execute({
      kind: "prepare_export",
      connection_id: inventory.id,
      segment_ids: [uncertain],
      target: ticket.id,
      general: false,
      date,
      billing: "Billable",
      notes: "Fixture uncertainty",
    });
    expect(
      pending.snapshot?.state.allocations.some(
        (a) => a.state === "ready" && a.connection_id === inventory.id,
      ),
    ).toBe(true);
    const first = await record("First published session", 6, stored);
    const second = await record("Second published session", 7, stored);
    const before = (await snapshot()).state.segments.filter((segment) =>
      [first, second].includes(segment.id),
    );
    await page.reload();
    await zohoButton.click();
    const sent = dialog.getByRole("table", { name: "Tasks from Open Work" });
    await expect(sent.getByText(localTitle)).toBeVisible();
    await expect(sent.getByText(ticket.name)).toBeVisible();
    await expect(unsynced.getByText(localTitle, { exact: true })).toBeVisible();
    await expect(sent.getByText(delayedTitle, { exact: true })).toHaveCount(0);
    await syncedTab.click();
    await expect(synced.getByText(delayedTitle, { exact: true })).toBeVisible();
    await expect(sent.getByText(localTitle, { exact: true })).toHaveCount(0);
    await unsyncedTab.click();
    const localStatus = dialog.getByRole("combobox", {
      name: `Zoho status for ${localTitle}`,
    });
    await localStatus.selectOption({ label: "QA Review" });
    await expect(localStatus).toHaveValue("53");
    expect(
      (await snapshot()).state.tasks.find((task) => task.id === stored.id),
    ).toMatchObject({
      status: "open",
      external: { status: "QA Review" },
    });
    await testInfo.attach("zoho-workspace", {
      body: await dialog.screenshot(),
      contentType: "image/png",
    });

    await dialog
      .getByRole("button", { name: "Zoho tasks", exact: true })
      .click();
    const taskList = dialog.getByRole("combobox", { name: "Zoho task list" });
    await dialog
      .getByRole("combobox", { name: "Zoho project", exact: true })
      .selectOption({ label: "Inventory" });
    await taskList.selectOption({ label: "Backlog" });
    await expect(
      dialog
        .getByRole("table", { name: "Zoho project tasks" })
        .getByText(ticket.name),
    ).toBeVisible();
    await expect(dialog.getByText(closedTicket.name)).toHaveCount(0);
    await expect(
      importRow.getByRole("button", { name: "Add to Open Work" }),
    ).toHaveCount(0);
    await expect(
      importRow.getByRole("button", { name: `Review time for ${ticket.name}` }),
    ).toBeVisible();
    await taskList.selectOption({ label: "Old list" });
    await dialog
      .getByRole("combobox", { name: "Zoho task status", exact: true })
      .selectOption("all");
    await expect(
      dialog
        .getByRole("table", { name: "Zoho project tasks" })
        .getByText(closedTicket.name),
    ).toBeVisible();
    await expect(
      dialog.getByRole("combobox", {
        name: `Zoho status for ${closedTicket.name}`,
      }),
    ).toBeEnabled();
    await taskList.selectOption("");
    await dialog
      .getByRole("combobox", { name: `Zoho status for ${ticket.name}` })
      .selectOption({ label: "QA Review" });
    await expect(
      dialog.getByRole("combobox", { name: `Zoho status for ${ticket.name}` }),
    ).toHaveValue("53");
    expect(changes).toEqual([
      { task: stored.external?.task_id, status: "53" },
      { task: ticket.id, status: "53" },
    ]);

    await dialog
      .getByRole("button", { name: "From Open Work", exact: true })
      .click();
    await localRow().getByRole("button", { name: "Log time to Zoho…" }).click();
    await expect(dialog.getByText("30m recorded in Open Work")).toBeVisible();
    await expect(
      dialog.getByRole("combobox", { name: "Work date" }),
    ).toHaveValue(date);
    const minutes = dialog.getByRole("spinbutton", {
      name: "Minutes to upload",
    });
    await expect(minutes).toHaveValue("30");
    await minutes.fill("21");
    expect(writes).toHaveLength(1);
    await dialog
      .getByRole("button", { name: "Upload to Zoho", exact: true })
      .click();
    await expect(
      dialog
        .getByRole("region", { name: "Upload history" })
        .getByText("Uploaded", { exact: true }),
    ).toBeVisible();
    expect(writes[1].body).toMatchObject({
      date,
      hours: "00:21",
      module: { id: stored.external?.task_id, type: "task" },
    });
    const after = await snapshot();
    expect(
      after.state.segments.filter((segment) =>
        [first, second].includes(segment.id),
      ),
    ).toEqual(before);
    expect(
      after.state.allocations.find(
        (a) => a.target === stored.external?.task_id,
      ),
    ).toMatchObject({
      seconds: 1800,
      minutes: 21,
      state: "submitted",
    });
    await expect(
      dialog.getByText("No confirmed time ready to upload."),
    ).toBeVisible();
    await dialog.getByRole("button", { name: "Back to tasks" }).click();
    await syncedTab.click();
    await expect(synced.getByText(localTitle, { exact: true })).toBeVisible();
    await dialog.getByRole("button", { name: "Close dialog" }).click();

    const revisedTitle = "Investigate inventory recount";
    await execute({
      kind: "edit_task",
      id: stored.id,
      title: revisedTitle,
      description: "Check the corrected inventory balance.",
      priority: "high",
      estimate_seconds: stored.estimate_seconds,
      low_seconds: null,
      high_seconds: null,
      deadline: null,
      status: "open",
      reason: "New inventory figures",
    });
    await page.reload();
    await zohoButton.click();
    await unsynced
      .getByRole("row")
      .filter({ hasText: revisedTitle })
      .getByRole("button", { name: "Update to Zoho…" })
      .click();
    const diff = dialog.getByRole("table", { name: "Changed task fields" });
    await expect(diff.getByText("Compare the source records.")).toBeVisible();
    await expect(
      diff.getByText("Check the corrected inventory balance."),
    ).toBeVisible();
    await expect(diff.getByText("high", { exact: true })).toBeVisible();
    expect(edits).toHaveLength(0);
    published[0].description = "Another person edited the Zoho ticket.";
    await dialog
      .getByRole("button", { name: "Update to Zoho", exact: true })
      .click();
    await expect(
      dialog.getByRole("alert").filter({ hasText: "This ticket changed" }),
    ).toBeVisible();
    await expect(
      diff.getByText("Another person edited the Zoho ticket."),
    ).toBeVisible();
    expect(edits).toHaveLength(0);
    await dialog
      .getByRole("button", { name: "Update to Zoho", exact: true })
      .click();
    await syncedTab.click();
    await expect(synced.getByText(revisedTitle, { exact: true })).toBeVisible();
    expect(edits).toEqual([
      {
        name: revisedTitle,
        description: "Check the corrected inventory balance.",
        priority: "high",
      },
    ]);
    await page.reload();
    await zohoButton.click();
    await syncedTab.click();
    await expect(synced.getByText(revisedTitle, { exact: true })).toBeVisible();
    await dialog.getByRole("button", { name: "Close dialog" }).click();

    const meeting = (await snapshot()).state.tasks.find(
      (task) => task.title === meetingTitle,
    )!;
    const meetingRecording = await record(meetingTitle, 8, meeting, "meeting");
    await execute({
      kind: "update_task",
      id: meeting.id,
      status: "done",
      reason: "Meeting ended",
    });
    const beforeMeetingUpload = await snapshot();
    await page.reload();
    await zohoButton.click();
    await unsynced
      .getByRole("row")
      .filter({ hasText: meetingTitle })
      .getByRole("button", { name: "Log time to Zoho…" })
      .click();
    await expect(
      dialog.getByRole("region", { name: "Review recorded time" }),
    ).toBeVisible();
    const uploadMeeting = dialog.getByRole("button", {
      name: "Upload to Zoho",
      exact: true,
    });
    await expect(uploadMeeting).toBeDisabled();
    await expect(
      dialog.getByRole("combobox", { name: "Work date" }),
    ).toHaveValue(date);
    await expect(dialog.getByLabel("Time entry name")).toHaveValue(
      meetingTitle,
    );
    await dialog
      .getByRole("combobox", { name: "Zoho project", exact: true })
      .selectOption({ label: "Reports" });
    await expect(minutes).toHaveValue("15");
    await minutes.fill("20");
    expect(writes).toHaveLength(2);
    await uploadMeeting.click();
    await expect(
      dialog
        .getByRole("region", { name: "Upload history" })
        .getByText("Uploaded", { exact: true }),
    ).toBeVisible();
    expect(writes[2]).toMatchObject({
      path: "/api/v3/portal/7/projects/10/log",
      body: {
        date,
        log_name: meetingTitle,
        hours: "00:20",
        bill_status: "Non Billable",
        module: { type: "general" },
      },
    });
    expect(writes[2].body.module).toEqual({ type: "general" });
    expect(publications).toHaveLength(2);
    await dialog.getByRole("button", { name: "Back to tasks" }).click();
    await syncedTab.click();
    await expect(
      synced
        .getByRole("row")
        .filter({ hasText: meetingTitle })
        .getByText(/Time only/),
    ).toBeVisible();
    await synced
      .getByRole("row")
      .filter({ hasText: meetingTitle })
      .getByRole("button", { name: "Time history" })
      .click();
    const afterMeetingUpload = await snapshot();
    expect(afterMeetingUpload.state.tasks).toEqual(
      beforeMeetingUpload.state.tasks,
    );
    expect(
      afterMeetingUpload.state.segments.find(
        (segment) => segment.id === meetingRecording,
      ),
    ).toEqual(
      beforeMeetingUpload.state.segments.find(
        (segment) => segment.id === meetingRecording,
      ),
    );
    expect(
      afterMeetingUpload.state.allocations.find(
        (a) => a.source_task_id === meeting.id,
      ),
    ).toMatchObject({
      target: meetingTitle,
      general: true,
      seconds: 900,
      minutes: 20,
      state: "submitted",
    });
    await dialog.getByRole("button", { name: "Close dialog" }).click();
    await page.reload();
    await tasksPage.click();
    await rightClick(meetingTitle);
    await menu(meetingTitle)
      .getByRole("menuitem", { name: "Log time to Zoho…" })
      .click();
    await expect(
      dialog.getByText("No confirmed time ready to upload."),
    ).toBeVisible();
    await expect(
      dialog
        .getByRole("region", { name: "Upload history" })
        .getByText("Uploaded", { exact: true }),
    ).toBeVisible();
    await dialog.getByRole("button", { name: "Close dialog" }).click();

    const earlierSession = before.find((segment) => segment.id === first)!;
    await execute({
      kind: "correct_segment",
      id: first,
      activity: earlierSession.activity,
      start: earlierSession.start,
      end: earlierSession.end! - 60_000,
      approximate: false,
      reason: "Corrected a minute of recorded work",
    });
    await page.reload();
    await zohoButton.click();
    const correctedRow = unsynced
      .getByRole("row")
      .filter({ hasText: revisedTitle });
    await expect(correctedRow.getByText(/Time needs review/)).toBeVisible();
    await correctedRow
      .getByRole("button", { name: "Log time to Zoho…" })
      .click();
    await expect(dialog.getByText("29m recorded in Open Work")).toBeVisible();
    await expect(
      dialog.getByRole("button", { name: "Review in Integrations" }),
    ).toBeVisible();
    await expect(
      dialog.getByRole("button", { name: "Upload to Zoho", exact: true }),
    ).toHaveCount(0);
    expect(writes).toHaveLength(3);
    await dialog.getByRole("button", { name: "Close dialog" }).click();

    await test.step("Sync only the new task, even with a duplicate title", async () => {
      dropTaskReceipt = false;
      await page.keyboard.press("Control+n");
      await dialog.getByLabel("Task name").fill(delayedTitle);
      await dialog
        .getByLabel("Description", { exact: true })
        .fill("Count incoming stock.");
      await dialog.getByLabel("Priority").selectOption("high");
      await dialog.getByLabel("Auto-start timer").uncheck();
      await expect(sync).not.toBeChecked();
      await sync.check();
      await expect(publishProject).toHaveValue("9");
      await expect(publishList).toHaveValue("11");
      await publishList.selectOption({ label: "Sprint" });
      await expect(createAndSync).toBeEnabled();
      await dialog.screenshot({
        path: testInfo.outputPath("new-task-sync.png"),
      });
      await page.setViewportSize({ width: 1000, height: 700 });
      await expect(publishProject).toBeInViewport({ ratio: 1 });
      await expect(publishList).toBeInViewport({ ratio: 1 });
      await expect(createAndSync).toBeInViewport({ ratio: 1 });
      await dialog.screenshot({
        path: testInfo.outputPath("compact-sync.png"),
      });
      await page.setViewportSize({ width: 1440, height: 1000 });
      await createAndSync.click();
      await expect(dialog).toHaveCount(0);
      expect(publications).toHaveLength(3);
      expect(publications[2]).toEqual({
        name: delayedTitle,
        description: "Count incoming stock.",
        priority: "high",
        tasklist: { id: "13" },
      });
      const matching = (await snapshot()).state.tasks.filter(
        (t) => t.title === delayedTitle,
      );
      expect(matching).toHaveLength(2);
      expect(
        matching.find((t) => t.description === "Count incoming stock.")
          ?.external?.task_id,
      ).toBe(published[2].id);
      expect(
        matching.find((t) => t.description === "Compare the source records.")
          ?.external?.task_id,
      ).toBe(published[1].id);
    });

    await test.step("A lost Zoho response keeps one local task for review", async () => {
      dropTaskReceipt = true;
      await page.keyboard.press("Control+n");
      await dialog.getByLabel("Task name").fill("Verify a shipment");
      await dialog.getByLabel("Schedule automatically").uncheck();
      await sync.check();
      await expect(publishList).toHaveValue("13");
      await createAndSync.click();
      await expect(
        dialog.getByRole("heading", { name: "Review Zoho task" }),
      ).toBeVisible();
      await expect(dialog.getByRole("alert")).toContainText(
        "Saved in Open Work",
      );
      await expect(createAndSync).toHaveCount(0);
      await expect(publishButton).toHaveCount(0);
      await closePublication();
      const saved = (await snapshot()).state.tasks.filter(
        (t) => t.title === "Verify a shipment",
      );
      expect(saved).toHaveLength(1);
      expect(saved[0].zoho_create?.tasklist).toBe("13");
      expect(publications).toHaveLength(4);
    });

    await test.step("Retry a rejected ticket with the original selection and local ID", async () => {
      dropTaskReceipt = false;
      rejectTask = true;
      await page.keyboard.press("Control+n");
      await dialog.getByLabel("Task name").fill("Follow up with shipping");
      await dialog.getByLabel("Schedule automatically").uncheck();
      await sync.check();
      await expect(publishList).toHaveValue("13");
      await publishList.selectOption({ label: "Backlog" });
      await createAndSync.click();
      await expect(dialog.getByRole("alert")).toContainText(
        "Zoho rejected the task",
      );
      await expect(publishList).toHaveValue("11");
      const savedTasks = async () =>
        (await snapshot()).state.tasks.filter(
          (t) => t.title === "Follow up with shipping",
        );
      const [saved] = await savedTasks();
      expect(saved.external).toBeNull();
      rejectTask = false;
      await publishButton.click();
      await expect(dialog).toHaveCount(0);
      expect(publications).toHaveLength(6);
      expect(publications[5]).toEqual(publications[4]);
      expect(await savedTasks()).toMatchObject([
        { id: saved.id, external: { task_id: published.at(-1)!.id } },
      ]);
    });

    dropReceipt = true;
    await page.reload();
    await integrations.click();
    const submit = inventoryPanel.getByRole("button", {
      name: "Submit reviewed allocations",
    });
    await submit.click();
    await expect(
      inventoryPanel.getByText("uncertain", { exact: true }),
    ).toBeVisible();
    await expect(submit).toBeDisabled();
    expect(writes).toHaveLength(4);
    await page.getByRole("button", { name: "Sign out of Zoho" }).click();
    await expect(zohoButton).toBeDisabled();
    await expect(
      page.getByRole("button", { name: "Connect Zoho", exact: true }),
    ).toBeVisible();
    await expect(
      inventoryPanel.getByText("34913500000000000319"),
    ).toBeVisible();
    await tasksPage.click();
    await rightClick(meetingTitle);
    await expect(
      menu(meetingTitle).getByRole("menuitem", { name: "Log time to Zoho…" }),
    ).toHaveCount(0);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});
