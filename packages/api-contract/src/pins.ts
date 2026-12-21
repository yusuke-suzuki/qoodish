import type { GuestPinComment, PinComment } from './comments.ts';
import type { Image } from './images.ts';
import type { MapRef } from './maps.ts';
import type { IsoTimestamp } from './scalars.ts';
import type { PostAuthor, UserSummary } from './users.ts';

type PinAttributes = {
  id: number;
  name: string;
  latitude: number;
  longitude: number;
  google_place_id: string | null;
  property_option_ids: number[];
  map: MapRef;
  created_at: IsoTimestamp;
  updated_at: IsoTimestamp;
};

type NoteAttributes = {
  id: number;
  body: string;
  images: Image[];
  likes_count: number;
  created_at: IsoTimestamp;
  updated_at: IsoTimestamp;
};

export type Note = NoteAttributes & {
  author: PostAuthor;
  comments: PinComment[];
  editable: boolean;
  deletable: boolean;
  liked: boolean;
};

export type GuestNote = NoteAttributes & {
  author: UserSummary;
  comments: GuestPinComment[];
};

export type PinRef = Pick<
  PinAttributes,
  | 'id'
  | 'name'
  | 'latitude'
  | 'longitude'
  | 'google_place_id'
  | 'property_option_ids'
  | 'map'
>;

export type NoteWithPin = Note & { pin: PinRef };

export type GuestNoteWithPin = GuestNote & { pin: PinRef };

export type Pin = PinAttributes & {
  editable: boolean;
  deletable: boolean;
  reportable: boolean;
  has_notes: boolean;
  notes: Note[];
};

export type GuestPin = PinAttributes & {
  notes: GuestNote[];
};
