import type {
  ModeratableType,
  ModerationOutcome,
  ReportCategory,
  ReportStatus
} from './reports.ts';
import type { IsoTimestamp } from './scalars.ts';

export type Report = {
  id: number;
  category: ReportCategory;
  moderatable_type: ModeratableType;
  moderatable_id: number;
  reporter: { id: number; name: string | null } | null;
  created_at: IsoTimestamp;
};

export type Decision = {
  id: number;
  outcome: ModerationOutcome;
  reason: string;
  moderator_email: string | null;
  created_at: IsoTimestamp;
};

export type ReviewedDecision = Decision & {
  reviewed_as_filed: boolean;
};

export type ModeratableParent = {
  type: 'Pin' | 'Chapter' | 'User';
  id: number;
};

export type ReportedContent = {
  body: string;
  image_urls: string[];
};

export type ModerationObjection = {
  id: number;
  decision_id: number;
  report_id: number | null;
  moderatable_type: ModeratableType;
  moderatable_id: number;
  details: string;
  recorded_by: string;
  created_at: IsoTimestamp;
};

export type ReportDetail = Report & {
  status: ReportStatus;
  locale: string;
  details: string | null;
  content_snapshot: string | null;
  reported_content: ReportedContent | null;
  target_available: boolean;
  moderatable_parent: ModeratableParent | null;
  target_author_id: number | null;
  target_map_id: number | null;
  edited_since_filed: boolean;
  decisions: ReviewedDecision[];
  other_pending_reports: Report[];
  pending_objection: ModerationObjection | null;
};

export type StaffRole = {
  id: number;
  name: string;
};

export type StaffMember = {
  id: number;
  email: string;
  revoked_at: IsoTimestamp | null;
  roles: StaffRole[];
};

export type Role = StaffRole & {
  description: string | null;
  permissions: string[];
};
