import type { TicketSummary } from "../api.ts";
import { initials, timeAgo } from "../format.ts";
import { useNow } from "../hooks.ts";
import { StatusBadge } from "./StatusBadge.tsx";

export const Inbox = ({
  tickets,
  unreachable,
  selectedId,
  onSelect,
}: {
  tickets: TicketSummary[] | null;
  unreachable: boolean;
  selectedId: string | null;
  onSelect: (ticketId: string) => void;
}) => {
  const now = useNow(30_000);

  return (
    <aside className="inbox" aria-label="Inbox">
      <div className="inbox-head">
        <h2>Inbox</h2>
        {tickets && <span className="count">{tickets.length}</span>}
      </div>

      {unreachable && (
        <p className="inline-alert" role="status">
          Can't reach the API. Retrying…
        </p>
      )}

      {tickets === null ? (
        !unreachable && (
          <ul className="ticket-list" aria-busy="true" aria-label="Loading tickets">
            {[0, 1, 2, 3].map((key) => (
              <li key={key} className="ticket-skeleton" />
            ))}
          </ul>
        )
      ) : tickets.length === 0 ? (
        <p className="inbox-empty">No emails yet. Send one to watch it go through the system.</p>
      ) : (
        <ul className="ticket-list">
          {tickets.map((ticket) => (
            <li key={ticket.ticket_id}>
              <button
                type="button"
                className="ticket-row"
                aria-current={ticket.ticket_id === selectedId ? "true" : undefined}
                onClick={() => onSelect(ticket.ticket_id)}
              >
                <span className="avatar" aria-hidden="true">
                  {initials(ticket.email)}
                </span>
                <span className="row-body">
                  <span className="row-top">
                    <span className="row-from">{ticket.email}</span>
                    <time dateTime={ticket.created_at}>{timeAgo(ticket.created_at, now)}</time>
                  </span>
                  <span className="row-subject">{ticket.subject}</span>
                  <span className="row-preview">{ticket.preview}</span>
                  <StatusBadge status={ticket.status} />
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </aside>
  );
};
