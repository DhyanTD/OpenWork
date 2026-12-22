import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import {
  BriefcaseBusiness,
  Check,
  House,
  Layers,
  Pencil,
  Plus,
} from "lucide-react";
import { call } from "./api";
import { Dialog, Form } from "./components";
import type {
  Profile,
  ProfileCommand,
  ProfileList,
  Snapshot,
} from "./contracts";

export function ProfileDialog({
  profiles,
  snapshot,
  saving,
  close,
}: {
  profiles: ProfileList;
  snapshot: Snapshot;
  saving: boolean;
  close: () => void;
}) {
  const client = useQueryClient();
  const [edit, setEdit] = useState<Profile | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const blocked = snapshot.state.meta.recovery_required
    ? "Review the timer gap before switching profiles."
    : snapshot.active
      ? "Pause or stop the timer before switching profiles."
      : saving
        ? "Wait for your changes to save."
        : "";

  function showEditor(item: Profile | null) {
    setError("");
    setEdit(item);
  }

  async function change(command: ProfileCommand) {
    setBusy(true);
    setError("");
    try {
      const { profiles: next } = await call({ kind: "profiles", command });
      if (!next) throw new Error("Could not update profiles.");
      if (next.active_id !== profiles.active_id) {
        window.location.reload();
        return;
      }
      client.setQueryData(["profiles"], next);
      showEditor(null);
      setBusy(false);
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : "Could not update profiles.",
      );
      setBusy(false);
    }
  }

  const dismiss = () => {
    if (!busy) close();
  };
  const message = (error || blocked) && (
    <p className="form-error" role="alert">
      {error || blocked}
    </p>
  );

  if (edit) {
    const creating = !edit.id;
    const back = () => {
      if (!busy) showEditor(null);
    };
    return (
      <Dialog
        key="edit"
        title={creating ? "New profile" : "Rename profile"}
        close={dismiss}
        cancel={back}
      >
        {creating && (
          <p>Tasks, calendars, reports and integrations stay separate.</p>
        )}
        <Form
          label={creating ? "Create & switch" : "Save name"}
          disabled={busy || !edit.name.trim() || (creating && !!blocked)}
          footer={
            <button
              type="button"
              className="button"
              disabled={busy}
              onClick={back}
            >
              Cancel
            </button>
          }
          submit={() =>
            change(
              creating
                ? { kind: "create", name: edit.name }
                : { kind: "rename", ...edit },
            )
          }
        >
          <label>
            Profile name
            <input
              required
              maxLength={40}
              autoComplete="off"
              placeholder={creating ? "e.g. Freelance" : undefined}
              value={edit.name}
              disabled={busy}
              onChange={(event) =>
                showEditor({ ...edit, name: event.target.value })
              }
            />
          </label>
          {(creating || error) && message}
        </Form>
      </Dialog>
    );
  }

  return (
    <Dialog key="list" title="Profiles" close={dismiss}>
      <div className="profile-list">
        {profiles.items.map((item) => {
          const active = profiles.active_id === item.id;
          const Icon =
            item.id === "work"
              ? BriefcaseBusiness
              : item.id === "personal"
                ? House
                : Layers;
          return (
            <div
              key={item.id}
              className={`profile-row ${active ? "current" : ""}`}
            >
              <button
                className="profile-choice"
                aria-current={active || undefined}
                disabled={active || busy || !!blocked}
                onClick={() => void change({ kind: "switch", id: item.id })}
              >
                <Icon size={17} aria-hidden="true" />
                <span>{item.name}</span>
                {active && <Check size={16} aria-hidden="true" />}
              </button>
              <button
                className="icon-button"
                aria-label={`Rename ${item.name}`}
                title="Rename profile"
                disabled={busy}
                onClick={() => showEditor(item)}
              >
                <Pencil size={14} />
              </button>
            </div>
          );
        })}
      </div>
      <button
        className="profile-choice profile-add"
        disabled={busy || !!blocked}
        onClick={() => showEditor({ id: "", name: "" })}
      >
        <Plus size={17} /> New profile
      </button>
      {message}
    </Dialog>
  );
}
