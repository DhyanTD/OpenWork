import { useState } from "react";
import { Dialog, Form } from "./components";
import { zoho } from "./DirectZoho";
import { useZohoPublication, type ZohoSyncError } from "./useZohoPublication";
import type { Connection, Task, ZohoAccount } from "./contracts";

export function PublishZohoTask({
  task,
  connections,
  account,
  close,
  notify,
  embedded = false,
  syncError,
}: {
  task: Task;
  connections: Connection[];
  account: ZohoAccount;
  close: () => void;
  notify: (message: string) => void;
  embedded?: boolean;
  syncError?: ZohoSyncError;
}) {
  const [remoteId, setRemoteId] = useState("");
  const [absent, setAbsent] = useState(false);
  const pending = task.zoho_create;
  const pendingProject = connections.find(
    ({ id }) => id === pending?.connection_id,
  );

  const { fields, destination, publish, remember, refresh } =
    useZohoPublication(account, connections, !pending, syncError?.destination);
  const title = pending ? "Review Zoho task" : "Add to Zoho";
  const content = (
    <>
      <p>
        <strong>{pending?.title ?? task.title}</strong>
      </p>
      {syncError && (
        <p className="form-error" role="alert">
          Saved in Open Work. {syncError.message}
        </p>
      )}
      {pending ? (
        <Form
          key="review"
          label={absent ? "Allow retry" : "Link Zoho task"}
          submit={async () => {
            await zoho({
              kind: "review_task_publication",
              task_id: task.id,
              remote_id: absent ? null : remoteId.trim(),
            });
            if (!absent) remember(pending);
            await refresh();
            notify(
              absent
                ? "Task is ready to add to Zoho again"
                : "Linked Zoho task",
            );
            close();
          }}
        >
          <p className="hint">
            Check{" "}
            {pendingProject?.direct_zoho?.project_name ?? "the Zoho project"}{" "}
            for this ticket.
          </p>
          {!absent && (
            <label>
              Zoho task ID
              <input
                required
                inputMode="numeric"
                pattern="[0-9]+"
                value={remoteId}
                onChange={(event) => setRemoteId(event.target.value)}
              />
            </label>
          )}
          <label className="checkbox">
            <input
              type="checkbox"
              checked={absent}
              onChange={(event) => setAbsent(event.target.checked)}
            />
            I checked Zoho and found no ticket
          </label>
        </Form>
      ) : (
        <Form
          key="publish"
          label="Create in Zoho"
          disabled={!destination}
          submit={async () => {
            if (!destination) return;
            await publish(task, destination);
            notify("Created and linked Zoho task");
            close();
          }}
        >
          {task.description && (
            <div className="zoho-task-description">{task.description}</div>
          )}
          {fields}
        </Form>
      )}
    </>
  );
  return embedded ? (
    <section aria-label={title}>
      <button type="button" className="button" onClick={close}>
        Back to tasks
      </button>
      <h3>{title}</h3>
      {content}
    </section>
  ) : (
    <Dialog title={title} close={close}>
      {content}
    </Dialog>
  );
}
