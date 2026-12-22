import type { TicketStatus } from "../api.ts";
import { STATUS_LABEL } from "../format.ts";

export const StatusBadge = ({ status }: { status: TicketStatus }) => (
  <span className="badge" data-status={status}>
    <span className="badge-dot" aria-hidden="true" />
    {STATUS_LABEL[status] ?? status}
  </span>
);
