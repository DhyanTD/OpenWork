import { useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ZohoProjectField, zoho } from "./DirectZoho";
import { profilePreference } from "./api";
import type { Connection, Task, ZohoAccount, ZohoCreate } from "./contracts";

type PublicationDestination = Pick<ZohoCreate, "connection_id" | "tasklist">;

export type ZohoSyncError = {
  message: string;
  destination: PublicationDestination;
};

function readDestination(key: string): PublicationDestination | undefined {
  try {
    const saved = JSON.parse(localStorage.getItem(key) ?? "null");
    if (
      typeof saved?.connection_id === "string" &&
      typeof saved.tasklist === "string"
    ) {
      return { connection_id: saved.connection_id, tasklist: saved.tasklist };
    }
  } catch {
    // The dialog can still be used when local preferences are unavailable.
  }
}

export function useZohoPublication(
  account: ZohoAccount | null | undefined,
  connections: Connection[],
  enabled: boolean,
  initial?: PublicationDestination,
) {
  const queryClient = useQueryClient();
  const preferenceKey =
    account && profilePreference(`zoho-publication.${account.id}`);
  const saved = useMemo(
    () => (preferenceKey ? readDestination(preferenceKey) : undefined),
    [preferenceKey],
  );
  const [selection, setSelection] = useState<
    PublicationDestination | null | undefined
  >(initial);
  const choice = selection === undefined ? saved : selection;
  const project =
    enabled && account
      ? connections.find(
          (candidate) =>
            candidate.id === choice?.connection_id &&
            !candidate.retired &&
            candidate.direct_zoho?.account_id === account.id,
        )
      : undefined;
  const lists = useQuery({
    queryKey: ["zoho-tasklists", project?.id],
    enabled: !!project,
    queryFn: async () => {
      if (!project) return [];
      return (
        (await zoho({ kind: "task_lists", connection_id: project.id }))
          .zoho_choices ?? []
      );
    },
    retry: false,
  });
  const options = lists.data ?? [];
  const preferredList =
    choice?.tasklist || (options.length === 1 ? options[0].id : "");
  const selectedList = options.some(({ id }) => id === preferredList)
    ? preferredList
    : "";

  function remember({ connection_id, tasklist }: PublicationDestination) {
    if (!preferenceKey) return;
    try {
      localStorage.setItem(
        preferenceKey,
        JSON.stringify({ connection_id, tasklist }),
      );
    } catch {
      // A storage failure does not affect a confirmed Zoho submission.
    }
  }

  async function refresh() {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ["workspace"] }),
      queryClient.invalidateQueries({ queryKey: ["zoho-tasks"] }),
    ]);
  }

  const destination =
    project && selectedList && !lists.isFetching && !lists.isError
      ? { connection_id: project.id, tasklist: selectedList }
      : undefined;

  async function publish(task: Task, target: PublicationDestination) {
    try {
      await zoho({
        kind: "publish_task",
        task_id: task.id,
        version: task.version,
        ...target,
      });
      remember(target);
    } finally {
      await refresh();
    }
  }

  const fields = enabled && account && (
    <>
      <ZohoProjectField
        account={account}
        selected={project}
        select={(next) =>
          setSelection(next ? { connection_id: next.id, tasklist: "" } : null)
        }
      />
      <label>
        Task list
        <select
          required
          disabled={!options.length || lists.isFetching || lists.isError}
          value={selectedList}
          onChange={(event) => {
            if (project)
              setSelection({
                connection_id: project.id,
                tasklist: event.target.value,
              });
          }}
        >
          <option value="" disabled>
            {lists.isFetching
              ? "Loading task lists…"
              : lists.data?.length === 0
                ? "No available task lists"
                : "Choose a task list"}
          </option>
          {options.map(({ id, name }) => (
            <option key={id} value={id}>
              {name}
            </option>
          ))}
        </select>
      </label>
      {lists.error && (
        <p role="alert" className="form-error">
          {lists.error.message}{" "}
          <button
            type="button"
            className="button"
            onClick={() => void lists.refetch()}
          >
            Retry
          </button>
        </p>
      )}
    </>
  );
  return { fields, destination, publish, remember, refresh };
}
