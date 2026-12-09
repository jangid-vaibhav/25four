-- Marketing emails are opt-in. users.marketing_opt_in is the current choice;
-- marketing_consents keeps every change with the exact wording shown, as a
-- record of when and how each customer agreed or withdrew.
ALTER TABLE users ADD COLUMN marketing_opt_in INTEGER NOT NULL DEFAULT 0;

CREATE TABLE marketing_consents (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  opted_in   INTEGER NOT NULL,
  source     TEXT NOT NULL,
  wording    TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX marketing_consents_user ON marketing_consents(user_id);
