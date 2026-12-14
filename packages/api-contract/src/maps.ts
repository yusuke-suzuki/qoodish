import type { ImageVariants } from './images.ts';
import type { IsoTimestamp } from './scalars.ts';
import type { PostAuthor, UserSummary } from './users.ts';

export type MapRef = {
  id: number;
  name: string;
  private: boolean;
};

type MapAttributes = {
  id: number;
  name: string;
  description: string;
  latitude: number;
  longitude: number;
  private: boolean;
  image: ImageVariants | null;
  image_url: string;
  created_at: IsoTimestamp;
  updated_at: IsoTimestamp;
};

export type MapPermission =
  | 'edit_map'
  | 'change_visibility'
  | 'delete_map'
  | 'invite_coauthors'
  | 'remove_coauthors'
  | 'delete_pin'
  | 'delete_pins_with_notes'
  | 'delete_others_notes';

export type AppMap = MapAttributes & {
  author: PostAuthor;
  bookmarking: boolean;
  editable: boolean;
  bookmarkable: boolean;
  permissions: MapPermission[];
};

export type CountedMap = AppMap & {
  pins_count: number;
};

export type GuestMap = MapAttributes & {
  author: UserSummary;
  bookmarking: false;
  editable: false;
  bookmarkable: false;
  permissions: [];
};
