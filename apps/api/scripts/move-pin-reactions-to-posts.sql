DELETE FROM votes
WHERE votes.votable_type = 'Pin'
  AND EXISTS (
    SELECT 1
    FROM posts
    JOIN pins ON pins.id = posts.pin_id AND pins.user_id = posts.user_id
    JOIN votes AS moved ON moved.votable_type = 'Post'
      AND moved.votable_id = posts.id
      AND moved.voter_type = votes.voter_type
      AND moved.voter_id = votes.voter_id
    WHERE pins.id = votes.votable_id
  );

UPDATE votes
SET votable_type = 'Post', votable_id = posts.id
FROM posts
JOIN pins ON pins.id = posts.pin_id AND pins.user_id = posts.user_id
WHERE votes.votable_type = 'Pin' AND pins.id = votes.votable_id;

UPDATE comments
SET commentable_type = 'Post', commentable_id = posts.id
FROM posts
JOIN pins ON pins.id = posts.pin_id AND pins.user_id = posts.user_id
WHERE comments.commentable_type = 'Pin' AND pins.id = comments.commentable_id;

UPDATE notifications
SET notifiable_type = 'Post', notifiable_id = posts.id
FROM posts
JOIN pins ON pins.id = posts.pin_id AND pins.user_id = posts.user_id
WHERE notifications.notifiable_type = 'Pin' AND pins.id = notifications.notifiable_id;
