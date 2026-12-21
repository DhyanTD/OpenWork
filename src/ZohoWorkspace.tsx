import { useState } from "react";
import {
  keepPreviousData,
  useMutation,
  useQueries,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { ArrowLeft, Clock3, RefreshCw } from "lucide-react";
import { call, duration, sessionDuration } from "./api";
import { Dialog, Form } from "./components";
import { ZohoProjectField, zoho } from "./DirectZoho";
import { PublishZohoTask } from "./PublishZohoTask";
import {
  taskLink,
  useZohoStatusFilter,
  useZohoTasks,
  ZohoStatusSelect,
  zohoTasksQuery,
} from "./ZohoTasks";
import type {
  Allocation,
  Connection,
  ExternalTask,
  Snapshot,
  Task,
  ZohoAccount,
  ZohoName,
  ZohoTask,
  ZohoTaskList,
  ZohoTimeDay,
} from "./contracts";

type Row = {
  connection?: Connection;
  task?: Task;
  remote?: ZohoTask;
  id: string;
  title: string;
  key: string | null;
  status: string | null;
};

const pageSize = 40;
const syncViews = ["Unsynced", "Synced"] as const;

export function ZohoWorkspace({
  account,
  snapshot,
  close,
  notify,
  openIntegrations,
  addTask,
}: {
  account: ZohoAccount;
  snapshot: Snapshot;
  close: () => void;
  notify: (message: string) => void;
  openIntegrations: () => void;
  addTask: (title: string, external: ExternalTask) => void;
}) {
  const [tab, setTab] = useState<"sent" | "project">("sent");
  const [syncView, setSyncView] =
    useState<(typeof syncViews)[number]>("Unsynced");
  const [projectId, setProjectId] = useState<string | null>();
  const [list, setList] = useState("");
  const [search, setSearch] = useState("");
  const [limit, setLimit] = useState(pageSize);
  const [review, setReview] = useState<{
    kind: "publish" | "time" | "update";
    taskId: string;
  }>();
  const client = useQueryClient();

  const connections = snapshot.state.connections.filter(
    (c) => !c.retired && c.direct_zoho?.account_id === account.id,
  );
  const connectionById = new Map(connections.map((c) => [c.id, c]));
  const selected =
    projectId === undefined
      ? connections.at(-1)
      : connectionById.get(projectId ?? "");
  const localTasks = snapshot.state.tasks
    .filter((task) => task.deleted_at == null)
    .sort((a, b) => b.created_at - a.created_at);
  const linkedProjects = [
    ...new Set(
      localTasks.flatMap(({ external }) =>
        external && connectionById.has(external.connection_id)
          ? [external.connection_id]
          : [],
      ),
    ),
  ];
  const linkedQueries = useQueries({
    queries: tab === "sent" ? linkedProjects.map(zohoTasksQuery) : [],
  });
  const timeSummary = useQuery({
    queryKey: ["zoho-time-summary", account.id, snapshot.state.meta.version],
    enabled: tab === "sent",
    placeholderData: keepPreviousData,
    queryFn: async () =>
      (await zoho({ kind: "task_time_summary" })).zoho_time_summary ?? {},
    retry: false,
  });
  const fromZoho = useZohoTasks(tab === "project" ? (selected?.id ?? "") : "");
  const statusFilter = useZohoStatusFilter(fromZoho.data?.tasks);
  const taskLists = useQuery({
    queryKey: ["zoho-workspace-lists", selected?.id],
    enabled: tab === "project" && !!selected,
    queryFn: async () =>
      (
        await zoho({
          kind: "task_lists",
          connection_id: selected!.id,
          include_closed: true,
        })
      ).zoho_choices ?? [],
    staleTime: 60_000,
    retry: false,
  });

  const rows: Row[] =
    tab === "sent"
      ? localTasks.map((task) => {
          const link = task.external;
          const connection = connectionById.get(link?.connection_id ?? "");
          const remote = linkedQueries[
            linkedProjects.indexOf(connection?.id ?? "")
          ]?.data?.tasks.find((remote) => remote.id === link?.task_id);
          return {
            connection,
            task,
            remote,
            id: task.id,
            title: task.title,
            key: remote?.key ?? link?.key ?? null,
            status: remote?.status ?? link?.status ?? null,
          };
        })
      : selected
        ? statusFilter.visibleTasks
            .filter((remote) => !list || remote.tasklist_id === list)
            .map((remote) => ({
              connection: selected,
              remote,
              task: snapshot.state.tasks.find(
                ({ external }) =>
                  external?.connection_id === selected.id &&
                  external.task_id === remote.id,
              ),
              id: remote.id,
              title: remote.name,
              key: remote.key,
              status: remote.status,
            }))
        : [];
  const normalized = search.trim().toLocaleLowerCase();
  const visible = rows.filter(({ title, key, id, task }) =>
    [title, key, task?.external?.task_id ?? id].some((value) =>
      value?.toLocaleLowerCase().includes(normalized),
    ),
  );
  const portals = [
    ...new Map(
      rows.flatMap(({ connection }) =>
        connection ? [[connection.portal, connection] as const] : [],
      ),
    ).values(),
  ];
  const statusQueries = useQueries({
    queries: portals.map((connection) => ({
      queryKey: ["zoho-statuses", account.id, connection.portal],
      queryFn: async () =>
        (await zoho({ kind: "task_statuses", connection_id: connection.id }))
          .zoho_choices ?? [],
      staleTime: 60_000,
      retry: false,
    })),
  });
  const listError =
    tab === "project"
      ? (fromZoho.error ?? taskLists.error)
      : (timeSummary.error ?? linkedQueries.find(({ error }) => error)?.error);
  const statusError = statusQueries.find(({ error }) => error)?.error;
  const loading = tab === "project" && Boolean(selected) && fromZoho.isFetching;
  const refreshing =
    loading ||
    taskLists.isFetching ||
    linkedQueries.some(({ isFetching }) => isFetching) ||
    statusQueries.some(({ isFetching }) => isFetching);
  const reviewTask = localTasks.find((task) => task.id === review?.taskId);
  const reviewConnection = connectionById.get(
    reviewTask?.external?.connection_id ?? "",
  );
  const back = () => setReview(undefined);

  function changesPending(row: Row) {
    if (!row.task || !row.connection) return false;
    const { external, title, description, priority, created_at } = row.task;
    const saved = external?.zoho_synced;
    if (saved) {
      return (
        saved.name !== title ||
        saved.description !== description ||
        saved.priority !== priority
      );
    }
    const published =
      external && (external.published ?? external.fetched_at > created_at);
    const remotePriority = row.remote?.priority;
    const knownPriority =
      !remotePriority || ["none", "medium"].includes(remotePriority)
        ? "normal"
        : remotePriority;
    return Boolean(
      row.remote &&
      (row.remote.name !== title ||
        ((published || description) &&
          (row.remote.description ?? "") !== description) ||
        ((published || priority !== "normal") && knownPriority !== priority)),
    );
  }

  function isSynced(row: Row) {
    if (!row.task || !timeSummary.data) return false;
    const time = timeSummary.data[row.task.id];
    const linked = row.task.external
      ? row.connection && row.remote
      : time?.uploaded && !row.task.zoho_create;
    return Boolean(
      linked &&
      !changesPending(row) &&
      !time?.pending_millis &&
      !time?.needs_review,
    );
  }

  const bySyncView: Record<typeof syncView, Row[]> = {
    Unsynced: [],
    Synced: [],
  };
  if (tab === "sent") {
    for (const row of visible) {
      bySyncView[isSynced(row) ? "Synced" : "Unsynced"].push(row);
    }
  }
  const shownRows = tab === "sent" ? bySyncView[syncView] : visible;
  const loadingLocal =
    tab === "sent" &&
    (timeSummary.isPending || linkedQueries.some(({ isPending }) => isPending));

  function changeTab(next: typeof tab) {
    setTab(next);
    setSearch("");
    setLimit(pageSize);
  }

  function refresh() {
    for (const queryKey of [
      ["zoho-tasks"],
      ["zoho-statuses"],
      ["zoho-workspace-lists"],
      ["zoho-time-summary"],
    ]) {
      void client.invalidateQueries({ queryKey });
    }
  }

  return (
    <Dialog title="Zoho Projects" wide close={close}>
      {reviewTask && review?.kind === "publish" ? (
        <PublishZohoTask
          task={reviewTask}
          account={account}
          connections={snapshot.state.connections}
          close={back}
          notify={notify}
          embedded
        />
      ) : reviewTask && review?.kind === "time" ? (
        <ZohoTimeReview
          key={reviewTask.id}
          task={reviewTask}
          destination={
            reviewConnection ? { connection: reviewConnection } : { account }
          }
          snapshot={snapshot}
          close={back}
          notify={notify}
          openIntegrations={openIntegrations}
        />
      ) : reviewTask && review?.kind === "update" ? (
        <ZohoTaskReview task={reviewTask} close={back} notify={notify} />
      ) : (
        <div className="zoho-workspace">
          <div className="zoho-workspace-toolbar">
            <div className="view-toggle" role="group" aria-label="Zoho views">
              <button
                type="button"
                aria-pressed={tab === "sent"}
                className={tab === "sent" ? "selected" : ""}
                onClick={() => changeTab("sent")}
              >
                From Open Work
              </button>
              <button
                type="button"
                aria-pressed={tab === "project"}
                className={tab === "project" ? "selected" : ""}
                onClick={() => changeTab("project")}
              >
                Zoho tasks
              </button>
            </div>
            <button
              type="button"
              className="icon-button"
              aria-label="Refresh Zoho tasks"
              onClick={refresh}
              disabled={refreshing}
            >
              <RefreshCw size={15} />
            </button>
          </div>
          {tab === "project" && (
            <ZohoProjectField
              account={account}
              selected={selected ?? undefined}
              select={(next) => {
                setProjectId(next?.id ?? null);
                setList("");
                setLimit(pageSize);
              }}
            />
          )}
          <div className="zoho-workspace-filters">
            {tab === "sent" && (
              <div
                className="view-toggle"
                role="group"
                aria-label="Zoho sync state"
              >
                {syncViews.map((view) => (
                  <button
                    key={view}
                    type="button"
                    aria-pressed={syncView === view}
                    className={syncView === view ? "selected" : ""}
                    onClick={() => {
                      setSyncView(view);
                      setLimit(pageSize);
                    }}
                  >
                    {view}
                    {!loadingLocal && (
                      <span className="zoho-sync-count">
                        {" "}
                        {bySyncView[view].length}
                      </span>
                    )}
                  </button>
                ))}
              </div>
            )}
            <input
              type="search"
              aria-label="Search Zoho tasks"
              placeholder="Search by name or key"
              value={search}
              onChange={(event) => {
                setSearch(event.target.value);
                setLimit(pageSize);
              }}
            />
            {tab === "project" && (
              <>
                <select
                  aria-label="Zoho task list"
                  value={list}
                  onChange={(event) => {
                    setList(event.target.value);
                    setLimit(pageSize);
                  }}
                >
                  <option value="">All task lists</option>
                  {taskLists.data?.map(({ id, name }) => (
                    <option key={id} value={id}>
                      {name}
                    </option>
                  ))}
                </select>
                <ZohoStatusSelect
                  {...statusFilter}
                  setStatus={(value) => {
                    statusFilter.setStatus(value);
                    setLimit(pageSize);
                  }}
                />
              </>
            )}
          </div>
          {listError && (
            <p role="alert" className="form-error">
              {listError.message}
            </p>
          )}
          {statusError && (
            <p role="alert" className="form-error">
              Could not load Zoho statuses. {statusError.message}
            </p>
          )}
          {loadingLocal ? (
            <p className="hint" role="status">
              Checking Zoho sync…
            </p>
          ) : tab === "sent" || visible.length ? (
            <div
              className="zoho-workspace-results"
              key={tab === "sent" ? syncView : tab}
            >
              <table
                aria-label={
                  tab === "sent" ? "Tasks from Open Work" : "Zoho project tasks"
                }
              >
                <thead>
                  <tr>
                    <th scope="col">Task</th>
                    <th scope="col">Zoho status</th>
                    <th scope="col">
                      {tab === "sent" ? "Actions" : "Open Work"}
                    </th>
                  </tr>
                </thead>
                <tbody aria-label={tab === "sent" ? syncView : undefined}>
                  {!shownRows.length && (
                    <tr>
                      <td colSpan={3} className="hint">
                        {normalized
                          ? "No matching tasks."
                          : `No ${syncView.toLowerCase()} tasks.`}
                      </td>
                    </tr>
                  )}
                  {shownRows.slice(0, limit).map((row) => {
                    const { connection, task, remote } = row;
                    const statuses =
                      statusQueries[
                        portals.findIndex(
                          (p) => p.portal === connection?.portal,
                        )
                      ]?.data ?? [];
                    const total = task && snapshot.task_times[task.id];
                    const time = task && timeSummary.data?.[task.id];
                    const fetchedAt = fromZoho.data?.fetched_at;
                    const taskId = task?.id ?? "";
                    const timeLabel = time?.pending_millis
                      ? `${sessionDuration(time.pending_millis)} to log`
                      : time?.needs_review
                        ? "Time needs review"
                        : "";
                    const subtitle = [
                      row.key,
                      tab === "sent" &&
                        (connection?.direct_zoho?.project_name ??
                          snapshot.state.projects.find(
                            ({ id }) => id === task?.project_id,
                          )?.name),
                      tab === "sent" &&
                        !task?.external &&
                        time?.uploaded &&
                        "Time only",
                      tab === "sent" && timeLabel,
                    ]
                      .filter(Boolean)
                      .join(" · ");
                    return (
                      <tr key={row.id}>
                        <th scope="row">
                          <strong>{row.title}</strong>
                          {subtitle && <small>{subtitle}</small>}
                          {tab === "sent" &&
                            task?.external &&
                            (!connection || !remote) && (
                              <small>Zoho ticket unavailable</small>
                            )}
                        </th>
                        <td>
                          {connection && (tab === "project" || remote) && (
                            <TaskStatus
                              row={{
                                ...row,
                                connection,
                                id: remote?.id ?? row.id,
                              }}
                              statuses={statuses}
                            />
                          )}
                        </td>
                        <td>
                          {tab === "sent" && task ? (
                            <div className="zoho-sync-actions">
                              {!task.external && (
                                <button
                                  type="button"
                                  className="button"
                                  onClick={() =>
                                    setReview({ kind: "publish", taskId })
                                  }
                                >
                                  {task.zoho_create
                                    ? "Review Zoho task…"
                                    : "Add to Zoho…"}
                                </button>
                              )}
                              {changesPending(row) && (
                                <button
                                  type="button"
                                  className="button"
                                  onClick={() =>
                                    setReview({ kind: "update", taskId })
                                  }
                                >
                                  Update to Zoho…
                                </button>
                              )}
                              {time?.pending_millis ||
                              time?.needs_review ||
                              time?.uploaded ? (
                                <button
                                  type="button"
                                  className="button"
                                  onClick={() =>
                                    setReview({ kind: "time", taskId })
                                  }
                                >
                                  {time?.pending_millis || time?.needs_review
                                    ? "Log time to Zoho…"
                                    : "Time history"}
                                </button>
                              ) : null}
                            </div>
                          ) : task?.deleted_at != null ? (
                            <span className="hint">Deleted in Open Work</span>
                          ) : task ? (
                            <button
                              className="button zoho-workspace-row-action"
                              type="button"
                              aria-label={`Review time for ${row.title}`}
                              onClick={() =>
                                setReview({ kind: "time", taskId })
                              }
                            >
                              <Clock3 size={14} />
                              {sessionDuration(
                                (total?.confirmed_millis ?? 0) +
                                  (total?.approximate_millis ?? 0),
                              )}
                            </button>
                          ) : connection &&
                            remote &&
                            fetchedAt !== undefined ? (
                            <button
                              className="button zoho-workspace-row-action"
                              type="button"
                              onClick={() =>
                                addTask(
                                  remote.name,
                                  taskLink(connection.id, remote, fetchedAt),
                                )
                              }
                            >
                              Add to Open Work
                            </button>
                          ) : null}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="hint">
              {loading
                ? "Loading Zoho tasks…"
                : !selected
                  ? "Choose a project to see its tasks."
                  : "No matching tasks."}
            </p>
          )}
          {!loadingLocal && shownRows.length > limit && (
            <button
              type="button"
              className="button"
              onClick={() => setLimit(limit + pageSize)}
            >
              Show more
            </button>
          )}
        </div>
      )}
    </Dialog>
  );
}

function TaskStatus({
  row,
  statuses,
}: {
  row: Row & { connection: Connection };
  statuses: ZohoName[];
}) {
  const client = useQueryClient();
  const queryKey = zohoTasksQuery(row.connection.id).queryKey;
  const current =
    row.remote?.status_id ??
    statuses.find(({ name }) => name === row.status)?.id ??
    "";
  const change = useMutation({
    mutationFn: async (status: string) => {
      try {
        const reply = await zoho({
          kind: "set_task_status",
          connection_id: row.connection.id,
          task_id: row.id,
          status_id: status,
        });
        const updated = reply.zoho_tasks?.tasks[0];
        if (updated) {
          client.setQueryData<ZohoTaskList>(
            queryKey,
            (old) =>
              old && {
                ...old,
                tasks: old.tasks.map((task) =>
                  task.id === updated.id ? updated : task,
                ),
              },
          );
        }
        await client.invalidateQueries({ queryKey: ["workspace"] });
      } finally {
        await client.invalidateQueries({ queryKey });
      }
    },
  });

  return (
    <>
      <select
        aria-label={`Zoho status for ${row.title}`}
        value={current}
        disabled={change.isPending || !statuses.length}
        onChange={(event) => change.mutate(event.target.value)}
      >
        {!statuses.some(({ id }) => id === current) && (
          <option value={current} disabled>
            {row.status ?? "Choose status"}
          </option>
        )}
        {statuses.map(({ id, name }) => (
          <option key={id} value={id}>
            {name}
          </option>
        ))}
      </select>
      {change.error && (
        <small role="alert" className="form-error">
          {change.error.message}
        </small>
      )}
    </>
  );
}

function ZohoTaskReview({
  task,
  close,
  notify,
}: {
  task: Task;
  close: () => void;
  notify: (message: string) => void;
}) {
  const client = useQueryClient();
  const review = useQuery({
    queryKey: ["zoho-task-changes", task.id, task.version],
    queryFn: async () =>
      (await zoho({ kind: "task_changes", task_id: task.id }))
        .zoho_task_changes ?? [],
    staleTime: 0,
    retry: false,
  });
  const changes = review.data;
  const hasChanges = changes?.some(({ before, after }) => before !== after);
  const labels: Record<string, string> = {
    name: "Title",
    description: "Description",
    priority: "Priority",
  };

  return (
    <section className="zoho-workspace" aria-label="Review Zoho changes">
      <button className="button" type="button" onClick={close}>
        <ArrowLeft size={14} /> Back to tasks
      </button>
      <h3>Review changes · {task.title}</h3>
      {review.isPending && (
        <p role="status" className="hint">
          Checking the Zoho ticket…
        </p>
      )}
      {review.error && (
        <p role="alert" className="form-error">
          {review.error.message}{" "}
          <button
            className="button"
            type="button"
            onClick={() => void review.refetch()}
          >
            Retry
          </button>
        </p>
      )}
      {changes && (
        <Form
          className="zoho-sync-review"
          label={hasChanges ? "Update to Zoho" : "Mark synced"}
          disabled={review.isFetching || review.isError}
          submit={async () => {
            try {
              await zoho({
                kind: "update_task_details",
                task_id: task.id,
                version: task.version,
                changes,
              });
            } catch (error) {
              await review.refetch();
              throw error;
            }
            await Promise.all([
              client.invalidateQueries({ queryKey: ["workspace"] }),
              client.invalidateQueries({ queryKey: ["zoho-tasks"] }),
            ]);
            notify(hasChanges ? "Updated Zoho task" : "Task details synced");
            close();
          }}
        >
          {hasChanges ? (
            <div className="zoho-workspace-results">
              <table className="zoho-diff" aria-label="Changed task fields">
                <thead>
                  <tr>
                    <th scope="col">Field</th>
                    <th scope="col">In Zoho</th>
                    <th scope="col">In Open Work</th>
                  </tr>
                </thead>
                <tbody>
                  {changes
                    .filter(({ before, after }) => before !== after)
                    .map(({ field, before, after }) => (
                      <tr key={field}>
                        <th scope="row">{labels[field] ?? field}</th>
                        <td>{before || "—"}</td>
                        <td>{after || "—"}</td>
                      </tr>
                    ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="hint">The Zoho ticket already matches.</p>
          )}
        </Form>
      )}
    </section>
  );
}

export function ZohoTimeReview({
  task,
  destination,
  snapshot,
  close,
  notify,
  openIntegrations,
}: {
  task: Task;
  destination: { connection: Connection } | { account: ZohoAccount };
  snapshot: Snapshot;
  close?: () => void;
  notify: (message: string) => void;
  openIntegrations: () => void;
}) {
  const [date, setDate] = useState("");
  const [project, setProject] = useState<Connection>();
  const [name, setName] = useState(task.title);
  const generalAccount =
    "account" in destination ? destination.account : undefined;
  const connection =
    "connection" in destination ? destination.connection : project;
  const client = useQueryClient();
  const queryKey = ["zoho-task-time", task.id];
  const time = useQuery({
    queryKey: [...queryKey, snapshot.state.meta.version],
    placeholderData: keepPreviousData,
    queryFn: async () =>
      (await zoho({ kind: "task_time", task_id: task.id })).zoho_time ?? [],
    retry: false,
  });
  const entry = time.data?.find((day) => day.date === date) ?? time.data?.[0];
  const accountId = generalAccount?.id ?? connection?.direct_zoho?.account_id;
  const sourceIds = new Set(
    snapshot.state.segments
      .filter((segment) => segment.activity.task_id === task.id)
      .map((segment) => segment.id),
  );
  const history = snapshot.state.allocations
    .filter(
      (allocation) =>
        allocation.state !== "confirmed_unsubmitted" &&
        snapshot.state.connections.some(
          (project) =>
            project.id === allocation.connection_id &&
            project.direct_zoho?.account_id === accountId,
        ) &&
        (allocation.source_task_id === task.id ||
          allocation.segment_ids.some((id) => sourceIds.has(id)) ||
          (!allocation.general &&
            allocation.connection_id === connection?.id &&
            allocation.target === task.external?.task_id)),
    )
    .sort((a, b) => b.date.localeCompare(a.date));
  const total = snapshot.task_times[task.id];
  const recorded =
    (total?.confirmed_millis ?? 0) + (total?.approximate_millis ?? 0);
  const send = useMutation({
    mutationFn: async (
      request:
        | { allocation: Allocation }
        | { entry: ZohoTimeDay; minutes: number; billing: string },
    ) => {
      try {
        if ("allocation" in request) {
          await call({
            kind: "integration",
            connection_id: request.allocation.connection_id,
            operation: "sync",
            allocation_ids: [request.allocation.id],
          });
        } else {
          if (!connection) throw new Error("Choose a Zoho project.");
          await zoho({
            kind: "upload_task_time",
            task_id: task.id,
            date: request.entry.date,
            segment_ids: request.entry.segment_ids,
            minutes: request.minutes,
            billing: request.billing,
            general: generalAccount
              ? { connection_id: connection.id, name: name.trim() }
              : undefined,
          });
        }
        notify("Time uploaded to Zoho");
      } finally {
        await Promise.all([
          client.invalidateQueries({ queryKey: ["workspace"] }),
          client.invalidateQueries({ queryKey }),
          client.invalidateQueries({ queryKey: ["zoho-time-summary"] }),
        ]);
      }
    },
  });

  return (
    <section className="zoho-time-review" aria-label="Review recorded time">
      {close && (
        <button type="button" className="button" onClick={close}>
          <ArrowLeft size={14} /> Back to tasks
        </button>
      )}
      <h3>{task.title}</h3>
      <p className="hint">{sessionDuration(recorded)} recorded in Open Work</p>
      {time.error && (
        <p role="alert" className="form-error">
          {time.error.message}
        </p>
      )}
      {send.error && (
        <p role="alert" className="form-error">
          {send.error.message}
        </p>
      )}
      {time.isPending && <p className="hint">Loading recorded time…</p>}
      {entry ? (
        <>
          {generalAccount && (
            <>
              <ZohoProjectField
                account={generalAccount}
                selected={project}
                select={setProject}
                disabled={send.isPending}
              />
              <label>
                Time entry name
                <input
                  value={name}
                  disabled={send.isPending}
                  maxLength={1000}
                  onChange={(event) => setName(event.target.value)}
                />
              </label>
            </>
          )}
          <label>
            Work date
            <select
              value={entry.date}
              disabled={send.isPending}
              onChange={(event) => setDate(event.target.value)}
            >
              {time.data?.map((day) => (
                <option key={day.date} value={day.date}>
                  {day.date} · {sessionDuration(day.millis)}
                </option>
              ))}
            </select>
          </label>
          <TimeUploadForm
            key={entry.date}
            entry={entry}
            disabled={
              send.isPending ||
              time.isPlaceholderData ||
              !connection ||
              (!!generalAccount && !name.trim())
            }
            send={(minutes, billing) =>
              send.mutateAsync({ entry, minutes, billing }).catch(() => {})
            }
          />
        </>
      ) : (
        time.data && <p className="hint">No confirmed time ready to upload.</p>
      )}
      {history.length > 0 && (
        <section className="zoho-time-history" aria-label="Upload history">
          <h4>Upload history</h4>
          {history.map((a) => (
            <div key={a.id} className="zoho-time-history-row">
              <span>
                {a.date} · {duration(a.minutes * 60)}
                {(a.general || a.connection_id !== connection?.id) && (
                  <small>
                    {a.general ? "General time · " : ""}
                    {
                      snapshot.state.connections.find(
                        (project) => project.id === a.connection_id,
                      )?.direct_zoho?.project_name
                    }
                  </small>
                )}
              </span>
              {a.state === "ready" &&
              snapshot.state.connections.some(
                (connection) =>
                  connection.id === a.connection_id && !connection.retired,
              ) ? (
                <button
                  type="button"
                  className="button"
                  disabled={send.isPending}
                  onClick={() => send.mutate({ allocation: a })}
                >
                  Upload prepared time
                </button>
              ) : a.state === "submitted" || a.state === "user_reconciled" ? (
                <span className="hint">Uploaded</span>
              ) : a.state === "submitting" ? (
                <span className="hint">Uploading…</span>
              ) : (
                <button
                  type="button"
                  className="button"
                  onClick={openIntegrations}
                >
                  Review in Integrations
                </button>
              )}
            </div>
          ))}
        </section>
      )}
    </section>
  );
}

function TimeUploadForm({
  entry,
  disabled,
  send,
}: {
  entry: ZohoTimeDay;
  disabled: boolean;
  send: (minutes: number, billing: string) => Promise<void>;
}) {
  const [edited, setEdited] = useState<string | null>(null);
  const [billing, setBilling] = useState("Non Billable");
  const minutes =
    edited ??
    String(Math.max(1, Math.min(1440, Math.round(entry.millis / 60_000))));
  return (
    <Form
      label="Upload to Zoho"
      disabled={disabled}
      submit={() => send(Number(minutes), billing)}
    >
      <div className="form-row">
        <label>
          Minutes to upload
          <input
            type="number"
            required
            min={1}
            max={1440}
            step={1}
            value={minutes}
            onChange={(event) => setEdited(event.target.value)}
          />
        </label>
        <label>
          Billing
          <select
            value={billing}
            onChange={(event) => setBilling(event.target.value)}
          >
            <option value="Non Billable">Non-billable</option>
            <option value="Billable">Billable</option>
          </select>
        </label>
      </div>
    </Form>
  );
}
