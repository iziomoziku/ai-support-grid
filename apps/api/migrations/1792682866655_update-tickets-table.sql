-- Up Migration

alter table tickets
add status text not null default 'received',
add updated_at timestamptz not null default now(),
add provider_message_id text not null unique;

-- Down Migration