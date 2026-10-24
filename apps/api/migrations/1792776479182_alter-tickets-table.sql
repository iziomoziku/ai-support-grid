-- Up Migration

alter table tickets
add constraint tickets_status_check
check (status in ('received', 'processing', 'draft_ready', 'queued', 'failed'));

-- Down Migration