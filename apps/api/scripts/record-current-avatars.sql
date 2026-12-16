UPDATE user_revisions
SET image_id = (
  SELECT users.image_id FROM users WHERE users.current_revision_id = user_revisions.id
)
WHERE image_id IS NULL
  AND id IN (
    SELECT current_revision_id FROM users
    WHERE current_revision_id IS NOT NULL AND image_id IS NOT NULL
  );
