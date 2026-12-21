import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { queryOptions, useQuery } from "@tanstack/react-query";
import { call } from "./api";
import { useZohoAccount, ZohoProjectField } from "./DirectZoho";
import type { ExternalTask, Snapshot, Task, ZohoTask } from "./contracts";

export function zohoTasksQuery(connectionId: string) {
  return queryOptions({
    queryKey: ["zoho-tasks", connectionId],
    enabled: Boolean(connectionId),
    retry: false,
    staleTime: 60_000,
    refetchOnWindowFocus: false,
    queryFn: async () => {
      const reply = await call({
        kind: "integration",
        operation: "tasks",
        connection_id: connectionId,
        allocation_ids: [],
      });
      if (!reply.zoho_tasks) throw new Error("Zoho returned no task list.");
      return reply.zoho_tasks;
    },
  });
}

export function useZohoTasks(connectionId: string) {
  return useQuery(zohoTasksQuery(connectionId));
}

export function taskLink(
  connectionId: string,
  task: ZohoTask,
  at: number,
): ExternalTask {
  return {
    connection_id: connectionId,
    task_id: task.id,
    key: task.key,
    status: task.status,
    due_date: task.due_date,
    fetched_at: at,
    zoho_synced: { name: task.name, description: "", priority: "normal" },
  };
}

export function useZohoStatusFilter(tasks: ZohoTask[] = []) {
  const [selected, setStatus] = useState("active");
  const statuses = Array.from(
    new Set(tasks.flatMap(({ status }) => (status ? [status] : []))),
  ).sort((a, b) => a.localeCompare(b));
  const value =
    selected === "all" || statuses.some((name) => selected === `status:${name}`)
      ? selected
      : "active";
  const visibleTasks = tasks.filter(
    (task) =>
      value === "all" ||
      (value === "active" ? !task.closed : value === `status:${task.status}`),
  );
  return { value, setStatus, statuses, visibleTasks };
}

export function ZohoStatusSelect({
  value,
  setStatus,
  statuses,
}: Pick<
  ReturnType<typeof useZohoStatusFilter>,
  "value" | "setStatus" | "statuses"
>) {
  return (
    <select
      className="zoho-status-filter"
      aria-label="Zoho task status"
      value={value}
      onChange={(event) => setStatus(event.target.value)}
    >
      <option value="active">Active</option>
      <option value="all">All statuses</option>
      {statuses.map((name) => (
        <option key={name} value={`status:${name}`}>
          {name}
        </option>
      ))}
    </select>
  );
}

const pageSize = 50;

export function ZohoTaskPicker({
  snapshot,
  openLinkedTask,
  pick,
}: {
  snapshot: Snapshot;
  openLinkedTask: (task: Task) => void;
  pick: (name: string, link: ExternalTask) => void;
}) {
  const accountQuery = useZohoAccount();
  const account = accountQuery.data;
  const direct = snapshot.state.connections.filter(
    (connection) =>
      !connection.retired &&
      !!account &&
      connection.direct_zoho?.account_id === account.id,
  );
  const [directId, setDirectId] = useState<string | null>(null);
  const connection =
    directId === null
      ? direct.at(-1)
      : direct.find(({ id }) => id === directId);
  const query = useZohoTasks(connection?.id ?? "");
  const statusFilter = useZohoStatusFilter(query.data?.tasks);
  const [search, setSearch] = useState("");
  const [limit, setLimit] = useState(pageSize);
  const searchField = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const more = useRef<HTMLButtonElement>(null);
  const focusMore = useRef<number | null>(null);
  useEffect(() => {
    searchField.current?.focus();
  }, []);
  useEffect(() => {
    if (focusMore.current !== null) {
      const rows = Array.from(
        list.current?.querySelectorAll<HTMLButtonElement>("button") ?? [],
      );
      (
        rows.slice(focusMore.current).find((row) => !row.disabled) ??
        more.current ??
        searchField.current
      )?.focus();
      focusMore.current = null;
    }
  }, [limit]);

  if (!account)
    return (
      <p>
        {accountQuery.isPending
          ? "Checking Zoho connection…"
          : "Connect Zoho in Integrations to browse tasks."}
      </p>
    );

  const packet = query.data;
  const searchTerms = search.toLowerCase().trim().split(/\s+/);
  const matches = statusFilter.visibleTasks.filter((task) => {
    const label = `${task.name} ${task.key ?? ""} ${task.id}`.toLowerCase();
    return searchTerms.every((term) => label.includes(term));
  });
  const linked = new Map(
    snapshot.state.tasks.flatMap((task) =>
      task.external && task.external.connection_id === connection?.id
        ? [[task.external.task_id, task] as const]
        : [],
    ),
  );
  const availableProjects = new Set(
    snapshot.state.projects
      .filter((project) => !project.archived)
      .map((project) => project.id),
  );

  function navigateResults(event: KeyboardEvent<HTMLElement>) {
    if (!["ArrowUp", "ArrowDown", "Enter"].includes(event.key)) return;
    const rows = Array.from(
      list.current?.querySelectorAll<HTMLButtonElement>(
        "button:not(:disabled)",
      ) ?? [],
    );
    const fromSearch = event.target === searchField.current;
    const index = rows.findIndex((row) => event.target === row);
    if ((!fromSearch && index === -1) || !rows.length) return;
    if (event.key === "Enter") {
      if (fromSearch) {
        event.preventDefault();
        rows[0].click();
      }
      return;
    }
    event.preventDefault();
    if (event.key === "ArrowUp") {
      (fromSearch
        ? rows.at(-1)
        : (rows[index - 1] ?? searchField.current)
      )?.focus();
    } else {
      (rows[index + 1] ?? more.current ?? searchField.current)?.focus();
    }
  }

  return (
    <section
      className="zoho-task-picker"
      aria-label="Browse Zoho tasks"
      onKeyDown={navigateResults}
    >
      <ZohoProjectField
        key={account.id}
        account={account}
        selected={connection}
        select={(project) => {
          setDirectId(project?.id ?? "");
          statusFilter.setStatus("active");
          setLimit(pageSize);
        }}
      />
      {connection && (
        <>
          <div className="zoho-task-search">
            <input
              ref={searchField}
              type="search"
              aria-label="Search Zoho tasks"
              placeholder="Search by name or key"
              value={search}
              onChange={(event) => {
                setSearch(event.target.value);
                setLimit(pageSize);
              }}
            />
            <ZohoStatusSelect
              {...statusFilter}
              setStatus={(value) => {
                statusFilter.setStatus(value);
                setLimit(pageSize);
              }}
            />
            <button
              type="button"
              className="button"
              disabled={query.isFetching}
              onClick={() => void query.refetch()}
            >
              Refresh
            </button>
          </div>
          {query.isFetching && (
            <p className="hint" role="status">
              Loading Zoho tasks…
            </p>
          )}
          {query.error && (
            <p className="form-error" role="alert">
              {query.error.message}
              {packet ? " Showing the last fetched list." : ""}
            </p>
          )}
          {packet && matches.length === 0 && (
            <p className="hint" role="status">
              {search.trim()
                ? "No matching tasks."
                : packet.tasks.length
                  ? "No active tasks."
                  : "No Zoho tasks in this project."}
            </p>
          )}
          {packet && matches.length > 0 && (
            <ul
              ref={list}
              className="zoho-task-results"
              aria-label="Zoho task results"
            >
              {matches.slice(0, limit).map((task) => {
                const existing = linked.get(task.id);
                const unavailable =
                  existing?.deleted_at != null
                    ? "Deleted in Open Work"
                    : existing && !availableProjects.has(existing.project_id)
                      ? "Archived project"
                      : "";
                return (
                  <li key={task.id}>
                    <button
                      type="button"
                      className="zoho-task-result"
                      disabled={Boolean(unavailable)}
                      onClick={() => {
                        if (existing) openLinkedTask(existing);
                        else
                          pick(
                            task.name,
                            taskLink(connection.id, task, packet.fetched_at),
                          );
                      }}
                    >
                      <span>
                        {task.name}
                        <small>{task.key ?? task.id}</small>
                      </span>
                      <small>
                        {unavailable ||
                          (existing ? "Open in Open Work" : task.status)}
                      </small>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
          {matches.length > limit && (
            <button
              ref={more}
              type="button"
              className="button"
              onClick={() => {
                focusMore.current = limit;
                setLimit(limit + pageSize);
              }}
            >
              Show more
            </button>
          )}
        </>
      )}
    </section>
  );
}
