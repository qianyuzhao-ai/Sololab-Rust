CREATE TABLE pages (
  id TEXT PRIMARY KEY,
  parent_id TEXT REFERENCES pages(id),
  day TEXT UNIQUE,
  revision INTEGER NOT NULL,
  meta TEXT NOT NULL,
  search TEXT NOT NULL,
  trashed_by TEXT,
  CHECK(parent_id IS NULL OR parent_id <> id)
);
CREATE INDEX pages_parent ON pages(parent_id);
CREATE TABLE blocks (
  page_id TEXT NOT NULL REFERENCES pages(id),
  id TEXT NOT NULL,
  parent TEXT,
  position INTEGER NOT NULL,
  body TEXT NOT NULL,
  plain TEXT NOT NULL,
  checked INTEGER,
  completed_at TEXT,
  PRIMARY KEY(page_id, id)
);
CREATE INDEX blocks_order ON blocks(page_id,position);
CREATE INDEX tasks ON blocks(page_id,position) WHERE checked IS NOT NULL;
CREATE TABLE links (
  page_id TEXT NOT NULL REFERENCES pages(id),
  target TEXT NOT NULL,
  PRIMARY KEY(page_id,target)
);
CREATE INDEX links_target ON links(target);
CREATE TABLE versions (
  page_id TEXT NOT NULL REFERENCES pages(id),
  revision INTEGER NOT NULL,
  title TEXT NOT NULL,
  author TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  document TEXT NOT NULL,
  PRIMARY KEY(page_id,revision)
);
CREATE TABLE requests (
  id TEXT PRIMARY KEY,
  fingerprint BLOB NOT NULL,
  result TEXT NOT NULL
);
CREATE TABLE memory_suggestions (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  preview TEXT NOT NULL,
  author TEXT NOT NULL,
  document TEXT NOT NULL
);
CREATE TABLE preferences(key TEXT PRIMARY KEY, value TEXT NOT NULL);
-- Block properties only store a stable content ID. History and copied pages share the same bytes.
CREATE TABLE images (
  id TEXT PRIMARY KEY,
  mime TEXT NOT NULL,
  data BLOB NOT NULL
);
PRAGMA user_version=1;
