-- Reactions (reserved range 0300-0399).
-- One row per visitor keeps a reaction from being counted twice.
-- reaction_counts is the rollup GET reads, so a post view does not scan
-- the reactions table. Free-tier D1 reads are metered.

CREATE TABLE reactions (
  target_type TEXT NOT NULL,
  target_id TEXT NOT NULL,
  kind TEXT NOT NULL,
  visitor_hash TEXT NOT NULL,
  created_at TEXT NOT NULL,
  PRIMARY KEY (target_type, target_id, kind, visitor_hash),
  CHECK (target_type IN ('post', 'comment')),
  CHECK (kind IN ('like', 'love', 'celebrate', 'insight'))
);

CREATE TABLE reaction_counts (
  target_type TEXT NOT NULL,
  target_id TEXT NOT NULL,
  kind TEXT NOT NULL,
  count INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (target_type, target_id, kind),
  CHECK (target_type IN ('post', 'comment')),
  CHECK (kind IN ('like', 'love', 'celebrate', 'insight')),
  CHECK (count >= 0)
);

-- kindsForVisitor filters on visitor_hash, which is not a prefix of the
-- primary key. This index covers that lookup.
CREATE INDEX idx_reactions_visitor ON reactions (
  target_type,
  target_id,
  visitor_hash,
  kind
);
