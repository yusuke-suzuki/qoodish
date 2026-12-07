const FID = /^[\w-]{22}$/;

export default function pushRegistrationPath(fid: string): string | null {
  return FID.test(fid) ? `/me/push-registrations/${fid}` : null;
}
