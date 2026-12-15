-- Up Migration

-- Knowledge base chunk labels (e.g. 'refund-policy#1') the AI draft relied on,
-- already checked by the ai-service against what was retrieved. Existing drafts get '{}'.
alter table drafts
add column sources text[] not null default '{}';

-- Down Migration

alter table drafts
drop column sources;
