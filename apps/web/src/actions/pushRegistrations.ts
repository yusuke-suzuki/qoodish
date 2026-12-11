'use server';

import {
  type PushRegistrationResult,
  requestPushRegistration
} from '../lib/pushRegistrations.ts';

export async function registerPushRegistration(
  fid: string
): Promise<PushRegistrationResult> {
  return requestPushRegistration(fid, 'PUT');
}

export async function unregisterPushRegistration(
  fid: string
): Promise<PushRegistrationResult> {
  return requestPushRegistration(fid, 'DELETE');
}
