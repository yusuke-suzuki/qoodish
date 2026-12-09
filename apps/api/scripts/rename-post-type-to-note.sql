UPDATE comments SET commentable_type = 'Note' WHERE commentable_type = 'Post';

UPDATE votes SET votable_type = 'Note' WHERE votable_type = 'Post';

UPDATE notifications SET notifiable_type = 'Note' WHERE notifiable_type = 'Post';

UPDATE reports SET moderatable_type = 'Note' WHERE moderatable_type = 'Post';

UPDATE moderation_decisions SET moderatable_type = 'Note' WHERE moderatable_type = 'Post';
