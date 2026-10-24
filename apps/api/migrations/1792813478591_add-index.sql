create INDEX if not EXISTS idx_ticket_events on ticket_events(ticket_id);
create INDEX if not EXISTS idx_drafts on drafts(ticket_id);