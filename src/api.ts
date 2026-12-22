import { invoke, isTauri } from "@tauri-apps/api/core";
import type {
  Request,
  Reply,
  Action,
  Snapshot,
  TaskImage,
  ProfileList,
} from "./contracts";

// Bind the page once, before loading workspace data or checking Zoho. A switch
// reloads the renderer so even delayed callbacks retain their original scope.
let profileId: string | undefined;
export async function loadProfiles(): Promise<ProfileList> {
  const { profiles } = await call({
    kind: "profiles",
    command: { kind: "list" },
  });
  if (!profiles || (profileId && profileId !== profiles.active_id))
    throw new Error("Could not load profiles. Reopen Open Work.");
  profileId = profiles.active_id;
  return profiles;
}

export function profilePreference(key: string) {
  // Keep the original Work keys for existing installations.
  return profileId && profileId !== "work"
    ? `open-work.ui.profiles.${profileId}.${key}`
    : `open-work.ui.${key}`;
}

export async function call(input: Request): Promise<Reply> {
  const request = { ...input, profile_id: profileId };
  const reply = isTauri()
    ? await invoke<Reply>("dispatch", { request })
    : await fetch("/__openwork", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(request),
      }).then((r): Promise<Reply> => r.json());
  if (reply.error) throw new Error(reply.error.message);
  return reply;
}
export async function mutate(
  action: Action,
  state: Snapshot,
  expected = state.state.meta.version,
  images?: TaskImage[],
): Promise<Reply> {
  return call({
    kind: "execute",
    operation: crypto.randomUUID(),
    expected,
    action,
    images,
  });
}
export async function instant(value: string): Promise<number> {
  const reply = await call({ kind: "local_instant", value });
  if (!reply.output) throw new Error("Invalid local date");
  return Number(reply.output);
}
export function localDate(
  at = Date.now(),
  timezone = Intl.DateTimeFormat().resolvedOptions().timeZone,
): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: timezone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(at);
}
export function localInput(at: number, timezone: string): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: timezone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(at);
  const p = (name: Intl.DateTimeFormatPartTypes) =>
    parts.find((p) => p.type === name)?.value ?? "";
  return `${p("year")}-${p("month")}-${p("day")}T${p("hour")}:${p("minute")}`;
}
export function duration(seconds: number): string {
  const minutes = Math.floor(Math.max(0, seconds) / 60);
  return minutes >= 60
    ? `${Math.floor(minutes / 60)}h ${String(minutes % 60).padStart(2, "0")}m`
    : `${minutes}m`;
}
export function sessionDuration(milliseconds: number): string {
  if (milliseconds > 0 && milliseconds < 1000) return "<1s";
  if (milliseconds < 60_000)
    return `${Math.floor(Math.max(0, milliseconds) / 1000)}s`;
  return duration(milliseconds / 1000);
}
export function clock(at: number, timezone: string, seconds = false): string {
  return new Intl.DateTimeFormat("en", {
    timeZone: timezone,
    hour: "2-digit",
    minute: "2-digit",
    second: seconds ? "2-digit" : undefined,
    hourCycle: "h23",
  }).format(at);
}
