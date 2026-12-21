import { useEffect, useRef, useState } from "react";
import { isTauri } from "@tauri-apps/api/core";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { call } from "./api";
import { Dialog, Form } from "./components";
import type {
  Connection,
  ZohoAccount,
  ZohoCommand,
  ZohoLogin,
} from "./contracts";

export function zoho(command: ZohoCommand) {
  return call({ kind: "zoho", command });
}

export function useZohoAccount(enabled = true) {
  return useQuery({
    queryKey: ["zoho-account"],
    enabled,
    queryFn: async () => (await zoho({ kind: "account" })).zoho_account,
    staleTime: Infinity,
    retry: false,
  });
}

export function ZohoConnectionForm({ close }: { close: () => void }) {
  const [broker, setBroker] = useState("http://127.0.0.1:8787");
  const [remember, setRemember] = useState(true);
  const [login, setLogin] = useState<ZohoLogin | null>(null);
  const [error, setError] = useState("");
  const closing = useRef(false);
  const queryClient = useQueryClient();

  function dismiss() {
    closing.current = true;
    if (login) void zoho({ kind: "cancel", id: login.id }).catch(() => {});
    close();
  }

  useEffect(() => {
    if (!login) return;
    const timer = window.setTimeout(async () => {
      try {
        const result = await zoho({ kind: "poll", id: login.id });
        if (closing.current) return;
        if (result.zoho_account) {
          queryClient.setQueryData(["zoho-account"], result.zoho_account);
          await queryClient.invalidateQueries({ queryKey: ["zoho-tasks"] });
          close();
        } else {
          setLogin(result.zoho_login);
        }
      } catch (error) {
        if (closing.current) return;
        setError(
          error instanceof Error ? error.message : "Zoho sign-in failed.",
        );
      }
    }, login.poll_ms);
    return () => window.clearTimeout(timer);
  }, [login, queryClient, close]);

  return (
    <Dialog title="Connect Zoho" close={dismiss}>
      {login ? (
        <div className="zoho-login">
          <p>Enter this code in your browser to connect.</p>
          <div className="form-row">
            <code>{login.code}</code>
            <button
              type="button"
              className="button"
              onClick={() => {
                void navigator.clipboard
                  .writeText(login.code)
                  .catch(() => setError("Select the code to copy it."));
              }}
            >
              Copy code
            </button>
          </div>
          {isTauri() ? (
            <button
              className="button primary"
              type="button"
              onClick={() => {
                void zoho({ kind: "open_verification", id: login.id }).catch(
                  (error: Error) => setError(error.message),
                );
              }}
            >
              Open Zoho sign-in
            </button>
          ) : (
            <a
              className="button primary"
              href={login.url}
              target="_blank"
              rel="noopener noreferrer"
            >
              Open Zoho sign-in
            </a>
          )}
          {error ? (
            <>
              <p role="alert" className="form-error">
                {error}
              </p>
              <button
                type="button"
                className="button"
                onClick={() => {
                  void zoho({ kind: "cancel", id: login.id }).catch(() => {});
                  setLogin(null);
                  setError("");
                }}
              >
                Start again
              </button>
            </>
          ) : (
            <p className="hint" role="status">
              Waiting for Zoho authorization…
            </p>
          )}
        </div>
      ) : (
        <Form
          label="Continue to Zoho"
          submit={async () => {
            const { zoho_login } = await zoho({
              kind: "begin",
              broker,
              remember,
            });
            if (closing.current && zoho_login) {
              await zoho({ kind: "cancel", id: zoho_login.id });
            } else {
              setLogin(zoho_login);
            }
          }}
        >
          <label>
            Broker URL
            <input
              type="url"
              required
              value={broker}
              onChange={(event) => setBroker(event.target.value)}
            />
          </label>
          <label className="checkbox">
            <input
              type="checkbox"
              checked={remember}
              onChange={(event) => setRemember(event.target.checked)}
            />
            Keep me signed in
          </label>
        </Form>
      )}
    </Dialog>
  );
}

export function ZohoProjectField({
  account,
  selected,
  select,
  disabled = false,
}: {
  account: ZohoAccount;
  selected?: Connection;
  select: (project?: Connection) => void;
  disabled?: boolean;
}) {
  const [portalId, setPortalId] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const queryClient = useQueryClient();
  const portals = useQuery({
    queryKey: ["zoho-portals", account.id],
    queryFn: async () => (await zoho({ kind: "portals" })).zoho_choices ?? [],
    retry: false,
    staleTime: 60_000,
  });
  const portal =
    portals.data?.find(({ id }) => id === (portalId || selected?.portal)) ??
    portals.data?.[0];
  const projects = useQuery({
    queryKey: ["zoho-projects", account.id, portal?.id],
    enabled: !!portal,
    queryFn: async () => {
      if (!portal) return [];
      return (
        (await zoho({ kind: "projects", portal: portal.id })).zoho_choices ?? []
      );
    },
    retry: false,
    staleTime: 60_000,
  });

  async function choose(project: string) {
    if (!portal || !project) return;
    // Clear the previous destination while the new project is being verified.
    setPortalId(portal.id);
    select(undefined);
    setError("");
    setPending(true);
    try {
      const reply = await zoho({
        kind: "select_project",
        portal: portal.id,
        project,
      });
      if (!reply.zoho_project)
        throw new Error("Zoho did not return a project.");
      await queryClient.invalidateQueries({ queryKey: ["workspace"] });
      select(reply.zoho_project);
    } catch (error) {
      setError(
        error instanceof Error
          ? error.message
          : "Could not select the project.",
      );
    } finally {
      setPending(false);
    }
  }

  const queryError = portals.error ?? projects.error;
  return (
    <div className="zoho-project-fields">
      {(portals.data?.length ?? 0) > 1 && (
        <label>
          Zoho portal
          <select
            value={portal?.id}
            disabled={pending || disabled}
            onChange={(event) => {
              setPortalId(event.target.value);
              setError("");
              select(undefined);
            }}
          >
            {portals.data?.map(({ id, name }) => (
              <option value={id} key={id}>
                {name}
              </option>
            ))}
          </select>
        </label>
      )}
      <label>
        Zoho project
        <select
          disabled={
            disabled ||
            pending ||
            portals.isFetching ||
            projects.isFetching ||
            !projects.data?.length
          }
          value={
            selected?.portal === portal?.id ? (selected?.project ?? "") : ""
          }
          onChange={(event) => void choose(event.target.value)}
        >
          <option value="" disabled>
            {pending || portals.isFetching || projects.isFetching
              ? "Loading projects…"
              : projects.data?.length
                ? "Choose a project"
                : "No projects available"}
          </option>
          {projects.data?.map(({ id, name }) => (
            <option value={id} key={id}>
              {name}
            </option>
          ))}
        </select>
      </label>
      {(error || queryError) && (
        <div className="actions">
          <p role="alert" className="form-error">
            {error || queryError?.message}
          </p>
          {queryError && (
            <button
              className="button"
              type="button"
              onClick={() => {
                void (portals.error ? portals.refetch() : projects.refetch());
              }}
            >
              Retry
            </button>
          )}
        </div>
      )}
    </div>
  );
}
