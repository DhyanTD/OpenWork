import { useCallback, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Copy,
  Download,
  FileText,
  FileSpreadsheet,
  Plug,
  ArrowUpRight,
  History,
  CheckCircle2,
} from "lucide-react";
import type {
  Snapshot,
  Report,
  ReportFile,
  Segment,
  Connection,
  Interruption,
} from "./contracts";
import { call, clock, duration } from "./api";
import { timerDisplay } from "./timer-display";
import {
  useZohoAccount,
  ZohoConnectionForm,
  ZohoProjectField,
  zoho,
} from "./DirectZoho";
import {
  taskLink,
  useZohoTasks,
  useZohoStatusFilter,
  ZohoStatusSelect,
} from "./ZohoTasks";
import { type Act, Dialog, Empty, Form } from "./components";
export function ReportsPage({
  snapshot,
  scope,
  chooseProject,
  date,
  act,
  notify,
}: {
  snapshot: Snapshot;
  scope: string | null;
  chooseProject: (id: string | null) => void;
  date: string;
  act: Act;
  notify: (message: string) => void;
}) {
  const report = useQuery({
    queryKey: ["report", date, scope, snapshot.state.meta.version],
    queryFn: async () =>
      (await call({ kind: "report", date, project_id: scope ?? undefined }))
        .report,
  });
  const [editor, setEditor] = useState<{
    date: string;
    source: Report;
    draft: string;
    saved: boolean;
  } | null>(null);
  const [exporting, setExporting] = useState(false);
  const editing =
    editor?.date === date && (editor.source.project_id ?? null) === scope
      ? editor
      : null;
  const source = editing?.source ?? report.data;
  const draft = editing?.draft ?? source?.text ?? "";
  const savedReports = snapshot.state.reports.filter(
    (r) => (r.project_id ?? null) === scope,
  );

  async function exportReport(file: ReportFile) {
    if (!source) return;
    const label = file.format === "excel" ? "Excel" : "Markdown";
    setExporting(true);
    try {
      const { artifact, report_download: download } = await call({
        kind: "export_report",
        date: source.date,
        project_id: source.project_id ?? undefined,
        file,
      });
      if (artifact) {
        notify(`${label} report saved`);
      }
      if (download) {
        const url = URL.createObjectURL(
          new Blob([Uint8Array.from(download.bytes)], {
            type:
              file.format === "excel"
                ? "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
                : "text/markdown;charset=utf-8",
          }),
        );
        const link = document.createElement("a");
        link.href = url;
        link.download = download.name;
        link.click();
        window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      }
    } catch (error) {
      notify(error instanceof Error ? error.message : `${label} export failed`);
    } finally {
      setExporting(false);
    }
  }
  return (
    <div className="report-grid">
      <section className="panel padded report-editor">
        <div className="section-heading">
          <div>
            <span className="eyebrow">READY WHEN YOU ARE</span>
            <h2>
              {editing?.saved
                ? `Saved report · ${source?.date}`
                : "Your daily update"}
            </h2>
          </div>
          <label className="report-project">
            Project
            <select
              value={scope ?? ""}
              onChange={(event) => chooseProject(event.target.value || null)}
            >
              <option value="">All projects</option>
              {snapshot.state.projects.map((project) => (
                <option key={project.id} value={project.id}>
                  {project.name}
                  {project.archived ? " (archived)" : ""}
                </option>
              ))}
            </select>
          </label>
        </div>
        <p className="hint">
          Review the wording before sharing. Private requester details and notes
          are excluded. Nothing is sent automatically.
        </p>
        <textarea
          aria-label="Manager report"
          value={draft}
          onChange={(e) => {
            if (source)
              setEditor({
                date,
                source,
                draft: e.target.value,
                saved: editing?.saved ?? false,
              });
          }}
          rows={27}
        />
        <div className="actions">
          <button
            className="button primary"
            disabled={!source || exporting}
            onClick={() =>
              void exportReport({
                format: "excel",
                text: editing ? draft : null,
              })
            }
          >
            <FileSpreadsheet size={15} />
            Export Excel
          </button>
          <button
            className="button"
            disabled={!source}
            onClick={() => {
              void navigator.clipboard
                .writeText(draft)
                .then(() => notify("Report copied"))
                .catch(() =>
                  notify("Clipboard unavailable. Select and copy the text."),
                );
            }}
          >
            <Copy size={15} />
            Copy report
          </button>
          <button
            className="button"
            disabled={!source}
            onClick={() => {
              if (source)
                void act({
                  kind: "save_report",
                  report: { ...source, text: draft },
                }).then(() => notify("Report snapshot saved"));
            }}
          >
            Save snapshot
          </button>
          <button
            className="button"
            disabled={!source || exporting}
            onClick={() =>
              void exportReport({ format: "markdown", text: draft })
            }
          >
            <Download size={15} />
            Export Markdown
          </button>
          {editing && (
            <button className="button" onClick={() => setEditor(null)}>
              {editing.saved ? "Current report" : "Discard edits"}
            </button>
          )}
        </div>
        {editing && <p className="hint">Excel exports the text shown here.</p>}
      </section>
      <aside>
        <section className="panel padded">
          <span className="eyebrow">THE DAY IN NUMBERS</span>
          <h2>Recorded time</h2>
          {source?.totals.map((t) => (
            <div className="stat-row" key={t.category}>
              <span>{t.category}</span>
              <strong>{duration(t.seconds)}</strong>
            </div>
          ))}
          {!source?.totals.length && (
            <p className="hint">Your actual work will appear here.</p>
          )}
        </section>
        <section className="panel padded">
          <h2>Saved reports</h2>
          {savedReports.length ? (
            savedReports.reverse().map((r) => (
              <button
                className="history-link"
                key={r.id}
                onClick={() => {
                  setEditor({ date, source: r, draft: r.text, saved: true });
                }}
              >
                <FileText size={16} />
                <span>
                  {r.date}
                  <small>Workspace revision {r.version}</small>
                </span>
                <ArrowUpRight size={14} />
              </button>
            ))
          ) : (
            <p className="hint">
              Save a snapshot to keep an exact copy of what you shared.
            </p>
          )}
        </section>
      </aside>
    </div>
  );
}
export function ActivityPage({
  snapshot,
  projectId,
  act,
  correct,
}: {
  snapshot: Snapshot;
  projectId?: string;
  correct: (segment: Segment) => void;
  act: Act;
}) {
  const [incident, setIncident] = useState<Interruption | null>(null);
  const segments = projectId
    ? snapshot.state.segments.filter((s) => s.activity.project_id === projectId)
    : snapshot.state.segments;
  let interruptions = snapshot.state.interruptions;
  if (projectId) {
    const recordedIds = new Set(segments.map((s) => s.interruption_id));
    const taskIds = new Set(
      snapshot.state.tasks
        .filter((t) => t.project_id === projectId)
        .map((t) => t.id),
    );
    interruptions = interruptions.filter(
      (i) =>
        recordedIds.has(i.id) ||
        (i.displaced_task_id && taskIds.has(i.displaced_task_id)),
    );
  }
  return (
    <div className="activity-grid">
      <section className="panel padded">
        <div className="section-heading">
          <h2>Recorded work</h2>
          <History size={20} />
        </div>
        {segments.length ? (
          [...segments].reverse().map((s) => (
            <button
              className="activity-row"
              key={s.id}
              onClick={() => {
                if (s.end) correct(s);
              }}
            >
              <span className={`activity-dot ${s.activity.category}`} />
              <span>
                <strong>{s.activity.title}</strong>
                <small>
                  {s.activity.category} · {s.status}
                  {s.source === "manual" && " · added manually"}
                </small>
              </span>
              <span className="mono">
                {clock(s.start, s.timezone)}
                <small>
                  {s.end
                    ? duration((s.end - s.start) / 1000)
                    : timerDisplay(s, snapshot).label}
                </small>
              </span>
            </button>
          ))
        ) : (
          <Empty
            title={
              projectId
                ? "No recorded work for this project"
                : "An honest record starts here"
            }
            text="Task work and the interruptions between it will appear as you track them."
          />
        )}
      </section>
      <section className="panel padded">
        <h2>Interruption context</h2>
        <p className="hint">
          Revise the reason, private requester or estimate without changing
          recorded time.
        </p>
        {interruptions.map((i) => (
          <button
            className="history-link"
            key={i.id}
            onClick={() => setIncident(i)}
          >
            <span>
              <strong>{i.title}</strong>
              <small>
                {i.reason} · estimate {duration(i.estimated_seconds)}
              </small>
            </span>
          </button>
        ))}
        <h2>{projectId ? "Workspace change history" : "Change history"}</h2>
        <p className="hint">
          Corrections preserve the earlier records. This history is locally
          auditable; it is not tamper-proof evidence.
        </p>
        {[...snapshot.state.audit].reverse().map((a) => (
          <details className="audit-row" key={a.id}>
            <summary>
              <span className="audit-number">{a.sequence}</span>
              <span>
                {a.reason || a.kind.replaceAll("_", " ")}
                <small>{new Date(a.at).toLocaleString()}</small>
              </span>
            </summary>
            <pre>
              {JSON.stringify(
                { kind: a.kind, before: a.before, after: a.after },
                null,
                2,
              )}
            </pre>
          </details>
        ))}
      </section>
      {incident && (
        <InterruptionEditor
          incident={incident}
          act={act}
          close={() => setIncident(null)}
        />
      )}
    </div>
  );
}
function InterruptionEditor({
  incident,
  act,
  close,
}: {
  incident: Interruption;
  act: Act;
  close: () => void;
}) {
  const [reason, setReason] = useState(incident.reason);
  const [requester, setRequester] = useState(incident.requester);
  const [minutes, setMinutes] = useState(incident.estimated_seconds / 60);
  return (
    <Dialog title="Revise interruption context" close={close}>
      <Form
        submit={async () => {
          await act({
            kind: "edit_interruption",
            id: incident.id,
            reason,
            requester,
            estimated_seconds: Math.round(minutes * 60),
          });
          close();
        }}
      >
        <p>{incident.title}</p>
        <label>
          Reason
          <textarea
            required
            value={reason}
            onChange={(e) => setReason(e.target.value)}
          />
        </label>
        <label>
          Private requester
          <input
            value={requester}
            onChange={(e) => setRequester(e.target.value)}
          />
        </label>
        <label>
          Estimated minutes
          <input
            type="number"
            min="1"
            required
            value={minutes}
            onChange={(e) => setMinutes(Number(e.target.value))}
          />
        </label>
      </Form>
    </Dialog>
  );
}
export function IntegrationsPage({
  snapshot,
  date,
  act,
  notify,
  refresh,
}: {
  snapshot: Snapshot;
  date: string;
  act: Act;
  notify: (message: string) => void;
  refresh: () => void;
}) {
  const [connectZoho, setConnectZoho] = useState(false);
  const closeZoho = useCallback(() => setConnectZoho(false), []);
  const [selectedZohoProject, setSelectedZohoProject] = useState<Connection>();
  const accountQuery = useZohoAccount();
  const account = accountQuery.data;
  const queryClient = useQueryClient();
  const [output, setOutput] = useState("");
  const [prepare, setPrepare] = useState<Connection | null>(null);
  const [busy, setBusy] = useState(false);
  const [taskConnection, setTaskConnection] = useState<Connection | null>(null);
  async function operate(
    connection: Connection,
    operation: string,
    allocation_ids: string[] = [],
  ) {
    setBusy(true);
    try {
      const reply = await call({
        kind: "integration",
        connection_id: connection.id,
        operation,
        allocation_ids,
      });
      setOutput(reply.output ?? "Done");
      setTaskConnection(null);
      refresh();
    } catch (e) {
      notify(e instanceof Error ? e.message : "Zoho operation failed");
      refresh();
    } finally {
      setBusy(false);
    }
  }
  async function disconnectZoho() {
    setBusy(true);
    try {
      await zoho({ kind: "disconnect" });
      queryClient.setQueryData(["zoho-account"], null);
      queryClient.removeQueries({ queryKey: ["zoho-tasks"] });
      setSelectedZohoProject(undefined);
      setTaskConnection(null);
      notify("Disconnected Zoho");
    } catch (error) {
      notify(
        error instanceof Error ? error.message : "Could not disconnect Zoho",
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="integration-layout">
      <section className="panel padded integration-intro">
        <span className="integration-logo">
          <Plug size={29} />
        </span>
        <div>
          <h2>Zoho Projects</h2>
          <p>
            {account
              ? `Signed in as ${account.name}${account.session_only ? " (this session)" : ""}`
              : "Browse tasks and submit reviewed time."}
          </p>
        </div>
        <div className="actions">
          <button
            className="button primary"
            disabled={busy}
            onClick={() => setConnectZoho(true)}
          >
            <Plug size={16} /> {account ? "Reconnect Zoho" : "Connect Zoho"}
          </button>
          {account && (
            <button
              className="text-button"
              disabled={busy}
              type="button"
              onClick={() => void disconnectZoho()}
            >
              Sign out of Zoho
            </button>
          )}
        </div>
      </section>
      {account && (
        <section className="panel padded">
          <ZohoProjectField
            key={account.id}
            account={account}
            selected={
              selectedZohoProject?.direct_zoho?.account_id === account.id
                ? selectedZohoProject
                : undefined
            }
            select={(project) => {
              setSelectedZohoProject(project);
              setTaskConnection(project ?? null);
            }}
          />
        </section>
      )}
      {snapshot.state.connections
        .filter(
          (c) =>
            !c.retired ||
            snapshot.state.allocations.some(
              (allocation) => allocation.connection_id === c.id,
            ) ||
            snapshot.state.tasks.some(
              (task) => task.external?.connection_id === c.id,
            ),
        )
        .map((c) => {
          const canUse =
            !c.retired && !!account && c.direct_zoho?.account_id === account.id;
          return (
            <section className="panel padded" key={c.id}>
              <div className="section-heading">
                <div>
                  <span className="eyebrow">{c.account}</span>
                  <h2>
                    {c.direct_zoho?.project_name ??
                      `Previous project · ${c.project}`}
                  </h2>
                </div>
                <span className="badge">
                  {c.retired ? "Disconnected" : canUse ? "Zoho" : "Signed out"}
                </span>
              </div>
              {canUse && (
                <div className="actions">
                  <button
                    className="button"
                    disabled={busy}
                    onClick={() => void operate(c, "status")}
                  >
                    Check connection
                  </button>
                  <button
                    className="button"
                    disabled={busy || !canUse}
                    onClick={() => {
                      setOutput("");
                      setTaskConnection(c);
                    }}
                  >
                    Read project tasks
                  </button>
                  <button
                    className="button"
                    disabled={busy || !canUse}
                    onClick={() => setPrepare(c)}
                  >
                    Prepare time export
                  </button>
                </div>
              )}
              {snapshot.state.allocations
                .filter((a) => a.connection_id === c.id)
                .map((a) => (
                  <div className="allocation-row" key={a.id}>
                    <span>
                      <strong>{a.target}</strong>
                      <small>
                        {a.date} · {a.minutes}m · {a.billing}
                      </small>
                    </span>
                    <span className={`status ${a.state}`}>
                      {a.state.replaceAll("_", " ")}
                    </span>
                    {a.zoho_id && <code>{a.zoho_id}</code>}
                    {a.error && <p className="form-error">{a.error}</p>}
                    {a.state !== "submitted" &&
                      a.state !== "submitting" &&
                      a.state !== "user_reconciled" &&
                      (a.state !== "ready" || !c.direct_zoho) && (
                        <Reconciliation id={a.id} act={act} />
                      )}
                  </div>
                ))}
              {canUse && (
                <div className="actions">
                  <button
                    className="button primary"
                    disabled={
                      busy ||
                      !snapshot.state.allocations.some(
                        (a) => a.connection_id === c.id && a.state === "ready",
                      )
                    }
                    onClick={() => {
                      const ids = snapshot.state.allocations
                        .filter(
                          (a) =>
                            a.connection_id === c.id && a.state === "ready",
                        )
                        .map((a) => a.id);
                      if (
                        window.confirm(
                          `Submit these ${ids.length} reviewed allocations to Zoho? This creates remote time logs.`,
                        )
                      )
                        void operate(c, "sync", ids);
                    }}
                  >
                    Submit reviewed allocations
                  </button>
                  <button
                    className="text-button"
                    hidden={c.retired}
                    onClick={() => {
                      if (
                        window.confirm(
                          "Disconnect this project? Open Work will keep the submission history.",
                        )
                      )
                        void act({ kind: "retire_connection", id: c.id });
                    }}
                  >
                    Disconnect
                  </button>
                </div>
              )}
            </section>
          );
        })}
      {taskConnection &&
        snapshot.state.connections.some(
          (c) => c.id === taskConnection.id && !c.retired,
        ) && (
          <RemoteTasks
            key={taskConnection.id}
            connection={taskConnection}
            snapshot={snapshot}
            act={act}
            notify={notify}
          />
        )}{" "}
      {output && (
        <section className="panel padded">
          <h2>Connection response</h2>
          <pre className="output">{output}</pre>
        </section>
      )}
      <section className="panel padded">
        <h2>Prefer a manual handoff?</h2>
        <p>
          Export actual work for your own timesheet process. Planned hours and
          forecast delays are never exported as work.
        </p>
        <div className="actions">
          {["csv", "json"].map((format) => (
            <button
              className="button"
              key={format}
              onClick={() => {
                void call({ kind: "export", format, date })
                  .then((r) => notify(`Export saved: ${r.artifact}`))
                  .catch((e: Error) => notify(e.message));
              }}
            >
              <Download size={15} />
              Export {format.toUpperCase()}
            </button>
          ))}
        </div>
        <p className="hint">
          JSON includes private work notes. Review the file before sharing it.
        </p>
      </section>
      {connectZoho && <ZohoConnectionForm close={closeZoho} />}
      {prepare && (
        <ExportForm
          connection={prepare}
          snapshot={snapshot}
          date={date}
          act={act}
          close={() => setPrepare(null)}
        />
      )}
    </div>
  );
}
function ExportForm({
  connection,
  snapshot,
  date,
  act,
  close,
}: {
  connection: Connection;
  snapshot: Snapshot;
  date: string;
  act: Act;
  close: () => void;
}) {
  const [ids, setIds] = useState<string[]>([]);
  const [target, setTarget] = useState("");
  const [general, setGeneral] = useState(false);
  const [billing, setBilling] = useState("Non Billable");
  const [notes, setNotes] = useState("");
  const remote = useZohoTasks(
    connection.direct_zoho && !general ? connection.id : "",
  );
  const available = snapshot.state.segments.filter(
    (s) =>
      s.end &&
      s.status === "confirmed" &&
      !snapshot.state.allocations.some(
        (a) =>
          a.date === date &&
          a.state !== "confirmed_unsubmitted" &&
          a.segment_ids.includes(s.id),
      ),
  );
  const preview = useQuery({
    queryKey: ["export-preview", date, ids, snapshot.state.meta.version],
    queryFn: async () =>
      (await call({ kind: "export_preview", date, segment_ids: ids }))
        .allocation_preview,
  });
  const seconds = preview.data?.seconds ?? 0;
  const linkedTargets = new Set(
    available
      .filter((segment) => ids.includes(segment.id))
      .flatMap((segment) => {
        const link = snapshot.state.tasks.find(
          (task) => task.id === segment.activity.task_id,
        )?.external;
        return link?.connection_id === connection.id ? [link.task_id] : [];
      }),
  );
  const suggested =
    linkedTargets.size === 1
      ? remote.data?.tasks.find((task) => linkedTargets.has(task.id))?.id
      : undefined;
  const selectedTarget = target || suggested || "";
  return (
    <Dialog title="Review actual work for export" close={close}>
      <Form
        label="Prepare allocation"
        submit={async () => {
          await act({
            kind: "prepare_export",
            connection_id: connection.id,
            segment_ids: ids,
            target:
              connection.direct_zoho && !general ? selectedTarget : target,
            general,
            date,
            billing,
            notes,
          });
          close();
        }}
      >
        <p className="hint">
          {date} ·{" "}
          {connection.direct_zoho?.project_name ??
            `project ${connection.project}`}
          . Select only work belonging to this remote target.
        </p>
        {available.map((s) => (
          <label className="checkbox segment-choice" key={s.id}>
            <input
              type="checkbox"
              checked={ids.includes(s.id)}
              onChange={(e) =>
                setIds(
                  e.target.checked
                    ? [...ids, s.id]
                    : ids.filter((i) => i !== s.id),
                )
              }
            />
            <span>
              {s.activity.title}
              <small>{duration(((s.end ?? s.start) - s.start) / 1000)}</small>
            </span>
          </label>
        ))}
        {!available.length && (
          <p>No reviewed, unallocated closed work for this day.</p>
        )}
        <label className="checkbox">
          <input
            type="checkbox"
            checked={general}
            onChange={(e) => {
              setGeneral(e.target.checked);
              if (connection.direct_zoho) setTarget("");
            }}
          />
          Use a general activity instead of a task
        </label>
        {connection.direct_zoho && !general ? (
          <label>
            Zoho task
            <select
              required
              value={selectedTarget}
              onChange={(event) => setTarget(event.target.value)}
            >
              <option value="" disabled>
                {remote.isFetching ? "Loading tasks…" : "Choose a task"}
              </option>
              {remote.data?.tasks.map((task) => (
                <option value={task.id} key={task.id}>
                  {task.key ? `${task.key} · ` : ""}
                  {task.name}
                </option>
              ))}
            </select>
            {remote.error && (
              <span role="alert" className="form-error">
                {remote.error.message}
              </span>
            )}
          </label>
        ) : (
          <label>
            {general ? "General activity name" : "Exact Zoho task ID"}
            <input
              required
              value={target}
              onChange={(e) => setTarget(e.target.value)}
            />
          </label>
        )}
        <label>
          Billing
          <select value={billing} onChange={(e) => setBilling(e.target.value)}>
            <option>Non Billable</option>
            <option>Billable</option>
          </select>
        </label>
        <label>
          Notes to send · shareable
          <input
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            maxLength={9500}
          />
        </label>
        <div className="export-total">
          <CheckCircle2 size={19} />
          <strong>{Math.floor((seconds + 30) / 60)} minutes to export</strong>
          <span>{Math.round(seconds)} actual seconds, rounded once</span>
        </div>
        <p className="hint">
          This prepares local data. A separate submission action creates Zoho
          time logs.
        </p>
      </Form>
    </Dialog>
  );
}
function Reconciliation({ id, act }: { id: string; act: Act }) {
  const [remote, setRemote] = useState("");
  const [reason, setReason] = useState("");
  const [absent, setAbsent] = useState(false);
  return (
    <details>
      <summary>Record a manual reconciliation</summary>
      <Form
        label="Save evidence"
        submit={async () => {
          await act({
            kind: "reconcile",
            id,
            zoho_id: remote || null,
            confirmed_absent: absent,
            reason,
          });
        }}
      >
        <label>
          Observed Zoho log ID
          <input value={remote} onChange={(e) => setRemote(e.target.value)} />
        </label>
        <label className="checkbox">
          <input
            type="checkbox"
            checked={absent}
            onChange={(e) => setAbsent(e.target.checked)}
          />
          I checked Zoho and confirmed this work was not submitted
        </label>
        <label>
          Evidence / reason
          <input
            required
            value={reason}
            onChange={(e) => setReason(e.target.value)}
          />
        </label>
      </Form>
    </details>
  );
}

function RemoteTasks({
  connection,
  snapshot,
  act,
  notify,
}: {
  connection: Connection;
  snapshot: Snapshot;
  act: Act;
  notify: (s: string) => void;
}) {
  const [project, setProject] = useState(
    snapshot.state.projects.find((p) => !p.archived)?.id ?? "",
  );
  const [minutes, setMinutes] = useState("60");
  const query = useZohoTasks(connection.id);
  const packet = query.data;
  const statusFilter = useZohoStatusFilter(packet?.tasks);
  const linked = new Set(
    snapshot.state.tasks.flatMap((task) =>
      task.external?.connection_id === connection.id
        ? [task.external.task_id]
        : [],
    ),
  );
  return (
    <section className="panel padded">
      <div className="section-heading">
        <h2>Import project tasks</h2>
        <ZohoStatusSelect {...statusFilter} />
        <button
          className="button"
          disabled={query.isFetching}
          onClick={() => void query.refetch()}
        >
          Refresh
        </button>
      </div>
      {query.isFetching && <p role="status">Loading Zoho tasks…</p>}
      {query.error && (
        <p role="alert" className="form-error">
          {query.error.message}
          {query.data ? " Showing the last fetched list." : ""}
        </p>
      )}
      {packet && !packet.tasks.length && (
        <p className="hint">No Zoho tasks in this project.</p>
      )}
      {packet &&
        packet.tasks.length > 0 &&
        !statusFilter.visibleTasks.length && (
          <p className="hint">No active tasks.</p>
        )}
      {packet && statusFilter.visibleTasks.length > 0 && (
        <>
          <div className="form-row">
            <label>
              Local project
              <select
                value={project}
                onChange={(e) => setProject(e.target.value)}
              >
                {snapshot.state.projects
                  .filter((p) => !p.archived)
                  .map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
              </select>
            </label>
            <label>
              Initial remaining estimate · minutes
              <input
                type="number"
                min="1"
                value={minutes}
                onChange={(e) => setMinutes(e.target.value)}
              />
            </label>
          </div>
          {statusFilter.visibleTasks.map((t) => (
            <div className="allocation-row" key={t.id}>
              <span>
                <strong>{t.name}</strong>
                <small>
                  {t.key ?? t.id} · {t.status ?? "Status unavailable"} ·
                  imported due date: {t.due_date ?? "not set"}
                </small>
              </span>
              <button
                className="button small"
                disabled={
                  !snapshot.state.projects.some(
                    (p) => p.id === project && !p.archived,
                  ) || linked.has(t.id)
                }
                onClick={() => {
                  void act({
                    kind: "import_task",
                    project_id: project,
                    title: t.name,
                    estimate_seconds: Number(minutes) * 60,
                    external: taskLink(connection.id, t, packet.fetched_at),
                  })
                    .then(() => notify("Task imported"))
                    .catch((e: Error) => notify(e.message));
                }}
              >
                Import task
              </button>
            </div>
          ))}
        </>
      )}
    </section>
  );
}
