-- Up Migration

alter table drafts
add review_status text not null default 'pending',
add reviewed_by uuid null,
add reviewed_at timestamptz null,
add review_notes text null,
add created_at timestamptz not null default now(),
add updated_at timestamptz not null default now(),
add CONSTRAINT fk_users
    foreign key (reviewed_by)
    references users(user_id)
    on delete set null;


-- Down Migration