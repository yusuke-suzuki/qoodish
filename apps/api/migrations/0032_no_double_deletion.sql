CREATE TRIGGER `journey_deletions_not_while_deleted` BEFORE INSERT ON `journey_deletions`
WHEN EXISTS (
  SELECT 1 FROM `journey_deletions`
  WHERE `journey_deletions`.`journey_id` = new.`journey_id`
    AND NOT EXISTS (
      SELECT 1 FROM `journey_restorations`
      WHERE `journey_restorations`.`journey_deletion_id` = `journey_deletions`.`id`
    )
)
BEGIN
  SELECT RAISE(ABORT, 'journey_deletions: already deleted');
END;--> statement-breakpoint
CREATE TRIGGER `milestone_deletions_not_while_deleted` BEFORE INSERT ON `milestone_deletions`
WHEN EXISTS (
  SELECT 1 FROM `milestone_deletions`
  WHERE `milestone_deletions`.`milestone_id` = new.`milestone_id`
    AND NOT EXISTS (
      SELECT 1 FROM `milestone_restorations`
      WHERE `milestone_restorations`.`milestone_deletion_id` = `milestone_deletions`.`id`
    )
)
BEGIN
  SELECT RAISE(ABORT, 'milestone_deletions: already deleted');
END;--> statement-breakpoint
CREATE TRIGGER `journey_checkin_deletions_not_while_deleted` BEFORE INSERT ON `journey_checkin_deletions`
WHEN EXISTS (
  SELECT 1 FROM `journey_checkin_deletions`
  WHERE `journey_checkin_deletions`.`journey_checkin_id` = new.`journey_checkin_id`
    AND NOT EXISTS (
      SELECT 1 FROM `journey_checkin_restorations`
      WHERE `journey_checkin_restorations`.`journey_checkin_deletion_id` = `journey_checkin_deletions`.`id`
    )
)
BEGIN
  SELECT RAISE(ABORT, 'journey_checkin_deletions: already deleted');
END;
