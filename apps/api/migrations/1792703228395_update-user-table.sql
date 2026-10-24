-- Up Migration

alter table users alter column user_id drop identity;
alter table users alter column user_id type uuid using gen_random_uuid();
alter table users alter column user_id set default gen_random_uuid();

-- Down Migration