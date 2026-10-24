-- Up Migration

create table if not EXISTS ticket_events (
    event_id uuid PRIMARY key default gen_random_uuid(),
    ticket_id uuid not null,
    event_type text not null,
    from_status text null,
    to_status text null,
    details jsonb null,
    created_at timestamptz not null default now(),
    CONSTRAINT fk_tickets
        FOREIGN key (ticket_id)
        references tickets(ticket_id)
);

-- Down Migration