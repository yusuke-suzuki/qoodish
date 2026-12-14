import type { MapPermission } from '@qoodish/api-contract';
import { and, eq, inArray, or, type SQL, sql } from 'drizzle-orm';
import { QueryBuilder } from 'drizzle-orm/sqlite-core';
import { coauthorships, maps } from './db/schema.ts';

export type MapRole = 'author' | 'coauthor';

const MAP_ROLE_PERMISSIONS: Record<MapRole, readonly MapPermission[]> = {
  author: [
    'edit_map',
    'change_visibility',
    'delete_map',
    'invite_coauthors',
    'remove_coauthors',
    'delete_pin',
    'delete_pins_with_notes',
    'delete_others_notes'
  ],
  coauthor: ['edit_map', 'delete_pin']
};

const qb = new QueryBuilder();

export function coauthoredBy(userId: number) {
  return qb
    .select({ id: coauthorships.mapId })
    .from(coauthorships)
    .where(eq(coauthorships.userId, userId));
}

export function mapRoleOf(
  map: { userId: number },
  userId: number,
  coauthoring: boolean
): MapRole | undefined {
  if (map.userId === userId) {
    return 'author';
  }

  return coauthoring ? 'coauthor' : undefined;
}

export function mapPermissionsOf(role: MapRole | undefined): MapPermission[] {
  return role === undefined ? [] : [...MAP_ROLE_PERMISSIONS[role]];
}

export function mapRolePermits(
  role: MapRole | undefined,
  permission: MapPermission
): boolean {
  return role !== undefined && MAP_ROLE_PERMISSIONS[role].includes(permission);
}

export function mapsPermitting(userId: number, permission: MapPermission): SQL {
  return (
    or(
      mapRolePermits('author', permission)
        ? eq(maps.userId, userId)
        : undefined,
      mapRolePermits('coauthor', permission)
        ? inArray(maps.id, coauthoredBy(userId))
        : undefined
    ) ?? sql`false`
  );
}

export function publishedMapPermitting(
  userId: number,
  permission: MapPermission
): SQL | undefined {
  return and(mapsPermitting(userId, permission), eq(maps.status, 'published'));
}
