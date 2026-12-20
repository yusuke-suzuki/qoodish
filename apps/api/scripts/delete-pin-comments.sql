DELETE FROM votes
WHERE votable_type = 'Comment'
  AND votable_id IN (
    SELECT id FROM comments
    WHERE commentable_type = 'Pin'
      AND id NOT IN (
        SELECT moderatable_id FROM reports WHERE moderatable_type = 'Comment'
      )
  );
DELETE FROM notifications
WHERE notifiable_type = 'Comment'
  AND notifiable_id IN (
    SELECT id FROM comments
    WHERE commentable_type = 'Pin'
      AND id NOT IN (
        SELECT moderatable_id FROM reports WHERE moderatable_type = 'Comment'
      )
  );
DELETE FROM comment_revisions
WHERE comment_id IN (
    SELECT id FROM comments
    WHERE commentable_type = 'Pin'
      AND id NOT IN (
        SELECT moderatable_id FROM reports WHERE moderatable_type = 'Comment'
      )
  );
DELETE FROM comments
WHERE commentable_type = 'Pin'
  AND id NOT IN (
    SELECT moderatable_id FROM reports WHERE moderatable_type = 'Comment'
  );
DELETE FROM notifications WHERE notifiable_type = 'Pin';
