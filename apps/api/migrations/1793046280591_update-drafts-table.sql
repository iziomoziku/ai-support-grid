alter table drafts
add column if not exists job_id text null;

update drafts set job_id = draft_id::text where job_id is null;

alter table drafts
alter column job_id set not null;

create UNIQUE index if not exists idx_drafts_ticketid_jobid on drafts(ticket_id, job_id);

drop index if exists idx_drafts;
