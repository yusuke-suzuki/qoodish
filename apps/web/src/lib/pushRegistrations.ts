import pushRegistrationPath from '../utils/pushRegistrationPath.ts';
import { type ApiResult, apiFetch } from './api.ts';
import type { DeviceRequestResult } from './devices.ts';

type PushRegistrationFetch = (
  path: string,
  options: { method: 'PUT' | 'DELETE' }
) => Promise<ApiResult<unknown>>;

export async function requestPushRegistration(
  fid: string,
  method: 'PUT' | 'DELETE',
  fetchApi: PushRegistrationFetch = apiFetch
): Promise<DeviceRequestResult> {
  const path = pushRegistrationPath(fid);

  if (!path) {
    return { success: false, error: 'Invalid FID' };
  }

  const { error } = await fetchApi(path, { method });

  if (error) {
    return { success: false, error };
  }

  return { success: true };
}
