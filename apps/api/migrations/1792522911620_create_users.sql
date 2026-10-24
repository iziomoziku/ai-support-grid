create table if not exists users (
user_id int generated always as identity primary key,
username varchar(50) not null UNIQUE,
email varchar(255) not null UNIQUE
);