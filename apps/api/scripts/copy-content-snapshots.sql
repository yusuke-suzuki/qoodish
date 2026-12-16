INSERT INTO report_content_snapshots (report_id, body)
SELECT id, content_snapshot FROM reports
WHERE content_snapshot IS NOT NULL
ON CONFLICT DO NOTHING;

INSERT INTO moderation_decision_content_snapshots (moderation_decision_id, body)
SELECT id, content_snapshot FROM moderation_decisions
WHERE content_snapshot IS NOT NULL
ON CONFLICT DO NOTHING;
