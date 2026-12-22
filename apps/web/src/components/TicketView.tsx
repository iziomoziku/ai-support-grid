import { useEffect, useState } from "react";
import { getTicket, type TicketDetail, type TicketStatus } from "../api.ts";
import { fullDate, initials, isFinished } from "../format.ts";
import { useLatest, useNow } from "../hooks.ts";
import { findFailure, stageStates, timings } from "../pipeline.ts";
import { Icon } from "./Icons.tsx";
import { Pipeline } from "./Pipeline.tsx";
import { StatusBadge } from "./StatusBadge.tsx";

const POLL_MS = 1200;

// Stored chunks start with "Title > Section", which the summary already shows
const chunkBody = (content: string, title: string | null, section: string | null) => {
  const heading = `${title} > ${section}`;
  return content.startsWith(heading) ? content.slice(heading.length).trim() : content;
};
const SLOW_QUEUE_MS = 20_000;

const STATUS_NOTE: Record<TicketStatus, string> = {
  received: "Saved, but not in the queue yet.",
  queued: "Waiting for a worker to pick it up.",
  processing: "The AI service is finding policies and writing a draft.",
  draft_ready: "The draft is saved. Nothing was sent to the customer.",
  failed: "The ticket could not be processed.",
};

export const TicketView = ({
  ticketId,
  onStatusChange,
}: {
  ticketId: string;
  onStatusChange: (ticketId: string, status: TicketStatus) => void;
}) => {
  const [detail, setDetail] = useState<TicketDetail | null>(null);
  const [missing, setMissing] = useState(false);
  const [unreachable, setUnreachable] = useState(false);
  const statusChanged = useLatest(onStatusChange);

  // Polls until the ticket finishes
  useEffect(() => {
    setDetail(null);
    setMissing(false);
    setUnreachable(false);
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;

    const load = async () => {
      try {
        const data = await getTicket(ticketId, controller.signal);
        if (controller.signal.aborted) return;
        setUnreachable(false);
        if (!data) {
          setMissing(true);
          return;
        }
        setDetail(data);
        statusChanged.current(ticketId, data.ticket.status);
        if (isFinished(data.ticket.status)) return;
      } catch {
        if (controller.signal.aborted) return;
        setUnreachable(true);
      }
      timer = setTimeout(load, POLL_MS);
    };

    load();
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [ticketId, statusChanged]);

  const live = detail !== null && !isFinished(detail.ticket.status);
  const now = useNow(live ? 100 : null);

  if (missing) {
    return (
      <div className="empty-state">
        <h1>Ticket not found</h1>
        <p>It may have been deleted, or the link is wrong.</p>
      </div>
    );
  }

  if (!detail) {
    return (
      <div className="ticket-view" aria-busy="true">
        {unreachable ? (
          <p className="inline-alert" role="status">Can't reach the API. Retrying…</p>
        ) : (
          <div className="skeleton-block" />
        )}
      </div>
    );
  }

  const { ticket, draft } = detail;
  const failure = findFailure(detail);
  const queuedFor = live && ticket.status === "queued" ? timings(detail, now)[1]?.ms ?? 0 : 0;

  return (
    <article className="ticket-view">
      <header className="page-head ticket-head">
        <div>
          <p className="eyebrow">
            Ticket <span className="ticket-id">{ticket.ticket_id.slice(0, 8)}</span>
          </p>
          <h1>{ticket.subject}</h1>
        </div>
        <StatusBadge status={ticket.status} />
      </header>

      <section className="card" aria-labelledby="trip-heading">
        <div className="card-head">
          <h2 id="trip-heading" className="card-title">Path through the system</h2>
          <p className="card-note" role="status">
            {STATUS_NOTE[ticket.status]}
            {queuedFor > SLOW_QUEUE_MS && " This is taking a while. Is the worker running?"}
          </p>
        </div>
        <Pipeline states={stageStates(detail)} timings={timings(detail, now)} />
        {failure && (
          <div className="callout danger">
            <Icon name="alert" size={18} />
            <div>
              <strong>
                Failed{failure.attempts ? ` after ${failure.attempts} attempt${failure.attempts === 1 ? "" : "s"}` : ""}
              </strong>
              {failure.message && <code>{failure.message}</code>}
            </div>
          </div>
        )}
        {unreachable && <p className="inline-alert" role="status">Lost contact with the API. Retrying…</p>}
      </section>

      <div className="columns">
        <section className="card message-card" aria-labelledby="email-heading">
          <h2 id="email-heading" className="card-title">Customer email</h2>
          <div className="sender">
            <span className="avatar" aria-hidden="true">{initials(ticket.email)}</span>
            <div>
              <div className="sender-email">{ticket.email}</div>
              <time dateTime={ticket.created_at}>{fullDate(ticket.created_at)}</time>
            </div>
          </div>
          <p className="message-text">{ticket.message}</p>
        </section>

        <section className="card draft-card" aria-labelledby="draft-heading">
          <h2 id="draft-heading" className="card-title">AI draft</h2>

          {draft ? (
            <>
              <p className="message-text">{draft.draft}</p>

              {draft.missing_information.length > 0 && (
                <div className="callout warning">
                  <Icon name="alert" size={18} />
                  <div>
                    <strong>Not covered by the policies</strong>
                    <ul>
                      {draft.missing_information.map((item) => (
                        <li key={item}>{item}</li>
                      ))}
                    </ul>
                  </div>
                </div>
              )}

              <div className="sources">
                <h3>Cited policy sections</h3>
                {draft.sources.length === 0 ? (
                  <p className="muted">The draft cites no policy sections.</p>
                ) : (
                  <ul>
                    {draft.sources.map((source) => (
                      <li key={source.label}>
                        {source.content ? (
                          <details>
                            <summary>
                              <span className="source-title">{source.section}</span>
                              <span className="source-doc">{source.title}</span>
                            </summary>
                            <p>{chunkBody(source.content, source.title, source.section)}</p>
                          </details>
                        ) : (
                          <span className="source-missing">
                            {source.label} <span className="muted">(no longer in the knowledge base)</span>
                          </span>
                        )}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </>
          ) : failure ? (
            <p className="muted">No draft was written.</p>
          ) : (
            <div className="draft-pending">
              <span className="typing" aria-hidden="true"><i /><i /><i /></span>
              <p className="muted">The draft will appear here.</p>
            </div>
          )}
        </section>
      </div>
    </article>
  );
};
