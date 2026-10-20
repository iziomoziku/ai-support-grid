create table if not exists users (
user_id int generated always as identity primary key,
username varchar(50) not null UNIQUE,
email varchar(255) not null UNIQUE
);


CREATE TABLE tickets (
  id INT GENERATED ALWAYS AS IDENTITY PRIMARY KEY, 
  email VARCHAR(255) NOT NULL,
  subject VARCHAR(255) NOT NULL,
  message TEXT NOT NULL,
  ticket_id UUID NOT NULL UNIQUE                 
);
