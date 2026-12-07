'use server';

import type { DeviceRequestResult } from '../lib/devices.ts';
import { requestPushRegistration } from '../lib/pushRegistrations.ts';

export async function registerPushRegistration(
  fid: string
): Promise<DeviceRequestResult> {
  return requestPushRegistration(fid, 'PUT');
}

export async function unregisterPushRegistration(
  fid: string
): Promise<DeviceRequestResult> {
  return requestPushRegistration(fid, 'DELETE');
}
