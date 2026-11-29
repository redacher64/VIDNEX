-- Migration 0011: Blog photos metadata columns & D1 blog_media WebP storage (no R2 binding required)

CREATE TABLE IF NOT EXISTS blog_media (
  id TEXT PRIMARY KEY,
  mime_type TEXT NOT NULL DEFAULT 'image/webp',
  width INTEGER NOT NULL,
  height INTEGER NOT NULL,
  size_bytes INTEGER NOT NULL,
  alt TEXT NOT NULL DEFAULT '',
  data BLOB NOT NULL,
  created_by TEXT NOT NULL,
  created_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_blog_media_created_at ON blog_media(created_at DESC);

ALTER TABLE blog_articles ADD COLUMN featured_photo TEXT;
ALTER TABLE blog_articles ADD COLUMN featured_image_json TEXT;
ALTER TABLE blog_articles ADD COLUMN primary_platform TEXT;
ALTER TABLE blog_articles ADD COLUMN featured INTEGER NOT NULL DEFAULT 0;
ALTER TABLE blog_articles ADD COLUMN related_article_ids TEXT NOT NULL DEFAULT '[]';
