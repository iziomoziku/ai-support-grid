-- Up Migration

-- What the customer asked about that the knowledge base does not cover, so the
-- reviewer can see where the draft needs checking. Existing drafts get '{}'.
alter table drafts
add column missing_information text[] not null default '{}';

-- Down Migration

alter table drafts
drop column missing_information;
