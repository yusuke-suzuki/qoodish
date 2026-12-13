import type { MapPermission } from '@qoodish/api-contract';

export function mapPermits(
  map: { permissions: readonly MapPermission[] } | null | undefined,
  permission: MapPermission
): boolean {
  return map?.permissions.includes(permission) ?? false;
}
