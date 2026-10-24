CREATE TABLE if not exists tickets (
  email VARCHAR(255) NOT NULL,
  subject VARCHAR(255) NOT NULL,
  message TEXT NOT NULL,
  ticket_id UUID NOT NULL UNIQUE PRIMARY KEY
);
