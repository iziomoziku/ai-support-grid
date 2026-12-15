-- Up Migration

create extension if not exists vector;

create table if not exists kb_documents (
    document_id text primary key,
    tenant_id text not null default 'default',
    title text not null,
    source_path text not null,
    content_hash text not null,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now()
);

create table if not exists kb_chunks (
    chunk_id uuid primary key default gen_random_uuid(),
    document_id text not null references kb_documents(document_id) on delete cascade,
    tenant_id text not null,
    chunk_index int not null,
    section text not null,
    content text not null,
    content_hash text not null,
    embedding vector(768) not null,
    embedding_model text not null,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now(),
    unique (document_id, chunk_index)
);

create index if not exists idx_kb_chunks_tenant on kb_chunks(tenant_id);
create index if not exists idx_kb_chunks_embedding on kb_chunks using hnsw (embedding vector_cosine_ops);

-- Down Migration

drop table if exists kb_chunks;
drop table if exists kb_documents;
