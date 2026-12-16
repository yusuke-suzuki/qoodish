INSERT INTO journey_checkin_deletions (journey_checkin_id, created_at)
SELECT journey_checkins.id, journey_checkins.updated_at
FROM journey_checkins
WHERE journey_checkins.status = 'deleted'
  AND NOT EXISTS (
    SELECT 1
    FROM journey_checkin_deletions
    WHERE journey_checkin_deletions.journey_checkin_id = journey_checkins.id
      AND NOT EXISTS (
        SELECT 1
        FROM journey_checkin_restorations
        WHERE journey_checkin_restorations.journey_checkin_deletion_id = journey_checkin_deletions.id
      )
  );
INSERT INTO journey_checkin_restorations (journey_checkin_deletion_id, created_at)
SELECT journey_checkin_deletions.id, journey_checkins.updated_at
FROM journey_checkin_deletions
INNER JOIN journey_checkins
  ON journey_checkins.id = journey_checkin_deletions.journey_checkin_id
WHERE journey_checkins.status = 'recorded'
  AND NOT EXISTS (
    SELECT 1
    FROM journey_checkin_restorations
    WHERE journey_checkin_restorations.journey_checkin_deletion_id = journey_checkin_deletions.id
  );
