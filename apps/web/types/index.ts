import type {
  Chapter as ApiChapter,
  ChapterDetail as ApiChapterDetail,
  GuestChapter as ApiGuestChapter,
  GuestChapterDetail as ApiGuestChapterDetail,
  Comment,
  GuestComment,
  GuestNoteWithPin,
  NoteWithPin,
  ViewerRelation
} from '@qoodish/api-contract';
import type { SerializedEditorState } from 'lexical';

export type {
  ApiCursorPage,
  ApiError,
  AppMap,
  BlockedAccount,
  ChapterAuthor,
  ChapterComment,
  ChapterStatus,
  Coauthor,
  CoauthorshipInvitation,
  CoauthorshipInvitationStatus,
  Comment,
  CountedMap,
  GuestChapterAuthor,
  GuestCoauthor,
  GuestComment,
  GuestMap,
  GuestNoteWithPin,
  GuestPin,
  GuestPinComment,
  GuestUserProfile,
  Image,
  ImageUpload,
  ImageVariants,
  Journal,
  JournalRef,
  Journey,
  JourneyCheckin,
  JourneySummary,
  MapFeature,
  MapFeatureCollection,
  MapFeatureProperties,
  MapRef,
  Milestone,
  ModeratableType,
  MutedAccount,
  Note,
  NoteWithPin,
  Notifiable,
  NotifiableType,
  NotificationGroup as Notification,
  NotificationKey,
  Pin,
  PinComment,
  PinProperty,
  PinPropertyOption,
  PinRef,
  PointGeometry,
  PostAuthor,
  PreferencesUpdate,
  Profile,
  PublicUser,
  ReportCategory,
  ReportReceipt,
  Spot,
  UserProfile,
  UserSummary,
  ViewerRelation,
  WebPushPreferences
} from '@qoodish/api-contract';

export type Chapter = ApiChapter<SerializedEditorState>;

export type ChapterDetail = ApiChapterDetail<SerializedEditorState>;

export type GuestChapter = ApiGuestChapter<SerializedEditorState>;

export type GuestChapterDetail = ApiGuestChapterDetail<SerializedEditorState>;

export type CommentItem = GuestComment &
  Partial<Pick<Comment, 'liked' | 'deletable'>>;

export type NoteItem = GuestNoteWithPin &
  Partial<Pick<NoteWithPin, 'liked' | 'editable' | 'deletable'>> & {
    author: Partial<ViewerRelation>;
  };

export type AutocompleteOption = {
  label: string;
  value: string;
};

export type ContentRef =
  | { type: 'chapter'; id: number }
  | { type: 'note'; id: number; pinId: number };

export type SearchResultType = 'map' | 'chapter' | 'pin' | 'user';

export type SearchResult = {
  type: SearchResultType;
  id: number;
  name: string;
  detail: string | null;
  avatar: string | undefined;
  href: string;
};

export type JourneyPathPoint = {
  latitude: number;
  longitude: number;
};

export type CursorPage<T> = {
  items: T[];
  nextCursor: string | null;
};
