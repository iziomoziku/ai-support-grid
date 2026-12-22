import { useCallback, useEffect, useState } from "react";
import { listTickets, type TicketStatus, type TicketSummary } from "./api.ts";
import { Compose } from "./components/Compose.tsx";
import { Icon } from "./components/Icons.tsx";
import { Inbox } from "./components/Inbox.tsx";
import { Overview } from "./components/Overview.tsx";
import { TicketView } from "./components/TicketView.tsx";
import type { Example } from "./examples.ts";

const LIST_POLL_MS = 4000;

type View =
  | { kind: "overview" }
  | { kind: "compose"; example?: Example; key: number }
  | { kind: "ticket"; ticketId: string };

// The view lives in the URL, so a ticket can be linked to and the back button works
const viewFromUrl = (): View => {
  const params = new URLSearchParams(window.location.search);
  const ticketId = params.get("ticket");
  if (ticketId) return { kind: "ticket", ticketId };
  if (params.has("compose")) return { kind: "compose", key: Date.now() };
  return { kind: "overview" };
};

const urlFor = (view: View) =>
  view.kind === "ticket"
    ? `?ticket=${encodeURIComponent(view.ticketId)}`
    : view.kind === "compose"
      ? "?compose"
      : window.location.pathname;

export const App = () => {
  const [view, setView] = useState<View>(viewFromUrl);
  const [tickets, setTickets] = useState<TicketSummary[] | null>(null);
  const [listUnreachable, setListUnreachable] = useState(false);
  const [listVersion, setListVersion] = useState(0);

  const navigate = useCallback((next: View) => {
    window.history.pushState(null, "", urlFor(next));
    setView(next);
    window.scrollTo({ top: 0 });
  }, []);

  useEffect(() => {
    const onPop = () => setView(viewFromUrl());
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);

  // Keeps the inbox fresh. listVersion forces an immediate reload.
  useEffect(() => {
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const load = async () => {
      try {
        const data = await listTickets(controller.signal);
        if (controller.signal.aborted) return;
        setTickets(data);
        setListUnreachable(false);
      } catch {
        if (controller.signal.aborted) return;
        setListUnreachable(true);
      }
      timer = setTimeout(load, LIST_POLL_MS);
    };
    load();
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [listVersion]);

  // The open ticket updates faster than the inbox, so copy its status across
  const onStatusChange = useCallback((ticketId: string, status: TicketStatus) => {
    setTickets((current) =>
      current?.some((ticket) => ticket.ticket_id === ticketId && ticket.status !== status)
        ? current.map((ticket) => (ticket.ticket_id === ticketId ? { ...ticket, status } : ticket))
        : current,
    );
  }, []);

  const compose = (example?: Example) => navigate({ kind: "compose", example, key: Date.now() });

  const onSent = (ticketId: string) => {
    setListVersion((version) => version + 1);
    navigate({ kind: "ticket", ticketId });
  };

  return (
    <div className="app">
      <header className="topbar">
        <button type="button" className="brand" onClick={() => navigate({ kind: "overview" })}>
          <span className="brand-mark" aria-hidden="true">
            <i /><i /><i /><i />
          </span>
          <span className="brand-name">Support Grid</span>
        </button>
        <span className="topbar-tag">Draft-only · no emails are sent</span>
        <button type="button" className="button primary small" onClick={() => compose()}>
          <Icon name="plus" size={16} />
          New email
        </button>
      </header>

      <div className="workspace" data-view={view.kind}>
        <Inbox
          tickets={tickets}
          unreachable={listUnreachable}
          selectedId={view.kind === "ticket" ? view.ticketId : null}
          onSelect={(ticketId) => navigate({ kind: "ticket", ticketId })}
        />
        <main className="main">
          {view.kind !== "overview" && (
            <button type="button" className="back-link" onClick={() => navigate({ kind: "overview" })}>
              <Icon name="back" size={16} />
              Overview
            </button>
          )}
          {view.kind === "overview" && <Overview onCompose={compose} />}
          {view.kind === "compose" && <Compose key={view.key} example={view.example} onSent={onSent} />}
          {view.kind === "ticket" && (
            <TicketView key={view.ticketId} ticketId={view.ticketId} onStatusChange={onStatusChange} />
          )}
        </main>
      </div>
    </div>
  );
};
