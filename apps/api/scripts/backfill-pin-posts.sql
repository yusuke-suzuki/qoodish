INSERT INTO posts (body, created_at, pin_id, status, updated_at, user_id)
SELECT pins.comment, pins.created_at, pins.id, pins.status, pins.updated_at, pins.user_id
FROM pins
WHERE NOT EXISTS (
  SELECT 1 FROM posts WHERE posts.pin_id = pins.id AND posts.user_id = pins.user_id
);

INSERT INTO post_revisions (body, created_at, post_id, status, updated_at, user_id)
SELECT pin_revisions.comment, pin_revisions.created_at, posts.id, pin_revisions.status, pin_revisions.updated_at, posts.user_id
FROM posts
JOIN pins ON pins.id = posts.pin_id AND pins.user_id = posts.user_id
JOIN pin_revisions ON pin_revisions.pin_id = pins.id
WHERE posts.current_revision_id IS NULL
  AND NOT EXISTS (SELECT 1 FROM post_revisions WHERE post_revisions.post_id = posts.id)
ORDER BY posts.id, pin_revisions.id;

INSERT INTO post_revisions (body, created_at, post_id, status, updated_at, user_id)
SELECT posts.body, posts.updated_at, posts.id, posts.status, posts.updated_at, posts.user_id
FROM posts
WHERE posts.current_revision_id IS NULL
  AND NOT EXISTS (SELECT 1 FROM post_revisions WHERE post_revisions.post_id = posts.id);

INSERT OR IGNORE INTO post_revision_images (created_at, image_id, post_revision_id, updated_at)
SELECT pin_revision_images.created_at, pin_revision_images.image_id, post_revisions.id, pin_revision_images.updated_at
FROM post_revisions
JOIN posts ON posts.id = post_revisions.post_id
JOIN pins ON pins.id = posts.pin_id AND pins.user_id = posts.user_id
JOIN pin_revisions ON pin_revisions.pin_id = pins.id
  AND pin_revisions.created_at = post_revisions.created_at
  AND pin_revisions.updated_at = post_revisions.updated_at
  AND pin_revisions.comment = post_revisions.body
  AND pin_revisions.status = post_revisions.status
JOIN pin_revision_images ON pin_revision_images.pin_revision_id = pin_revisions.id;

UPDATE posts
SET current_revision_id = (
  SELECT MAX(post_revisions.id) FROM post_revisions WHERE post_revisions.post_id = posts.id
)
WHERE current_revision_id IS NULL;
