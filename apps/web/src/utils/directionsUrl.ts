export function directionsUrl(
  { lat, lng }: google.maps.LatLngLiteral,
  googlePlaceId: string | null = null
): string {
  const url = new URL('https://www.google.com/maps/dir/');
  url.searchParams.set('api', '1');
  url.searchParams.set('destination', `${lat},${lng}`);

  if (googlePlaceId) {
    url.searchParams.set('destination_place_id', googlePlaceId);
  }

  return url.toString();
}
