CREATE VIRTUAL TABLE `notes_fts` USING fts5(`body`, content='notes', content_rowid='id', tokenize='trigram remove_diacritics 1');--> statement-breakpoint
CREATE TRIGGER `notes_fts_ai` AFTER INSERT ON `notes` BEGIN
  INSERT INTO `notes_fts`(`rowid`, `body`) VALUES (new.`id`, new.`body`);
END;--> statement-breakpoint
CREATE TRIGGER `notes_fts_ad` AFTER DELETE ON `notes` BEGIN
  INSERT INTO `notes_fts`(`notes_fts`, `rowid`, `body`) VALUES ('delete', old.`id`, old.`body`);
END;--> statement-breakpoint
CREATE TRIGGER `notes_fts_au` AFTER UPDATE OF `body` ON `notes` BEGIN
  INSERT INTO `notes_fts`(`notes_fts`, `rowid`, `body`) VALUES ('delete', old.`id`, old.`body`);
  INSERT INTO `notes_fts`(`rowid`, `body`) VALUES (new.`id`, new.`body`);
END;--> statement-breakpoint
INSERT INTO `notes_fts`(`notes_fts`) VALUES ('rebuild');
