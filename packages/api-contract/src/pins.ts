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
  comment: string;
  images: Image[];
  property_option_ids: number[];
  map: MapRef;
  likes_count: number;
  created_at: IsoTimestamp;
  updated_at: IsoTimestamp;
};

type PostAttributes = {
  id: number;
  body: string;
  images: Image[];
  likes_count: number;
  created_at: IsoTimestamp;
  updated_at: IsoTimestamp;
};

export type Post = PostAttributes & {
  author: PostAuthor;
  comments: PinComment[];
  editable: boolean;
  liked: boolean;
};

export type GuestPost = PostAttributes & {
  author: UserSummary;
  comments: GuestPinComment[];
};

export type PinRef = Pick<
  PinAttributes,
  'id' | 'name' | 'latitude' | 'longitude' | 'property_option_ids' | 'map'
>;

export type PostWithPin = Post & { pin: PinRef };

export type GuestPostWithPin = GuestPost & { pin: PinRef };

export type Pin = PinAttributes & {
  author: PostAuthor;
  comments: PinComment[];
  editable: boolean;
  deletable: boolean;
  liked: boolean;
  posts: Post[];
};

export type GuestPin = PinAttributes & {
  author: UserSummary;
  comments: GuestPinComment[];
  posts: GuestPost[];
};
