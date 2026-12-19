import type { NearbyPlace, ResolvedLocation } from '../types/noodle';
import { getCurrentGpsPosition, loadCachedNearbyState } from '../utils/location';
import { apiNearbyPlaces, apiRegeoLocation } from './api';

export function meetupShareUrl(origin: string, eventId: string, shareToken: string): string {
  const url = new URL('/', origin);
  url.searchParams.set('meetup', eventId);
  url.searchParams.set('t', shareToken);
  return url.href;
}

async function resolveMeetupLocation(): Promise<ResolvedLocation> {
  const cached = loadCachedNearbyState<NearbyPlace, ResolvedLocation>()?.location;
  if (cached && Number.isFinite(cached.lat) && Number.isFinite(cached.lng)) return cached;

  try {
    const gps = await getCurrentGpsPosition(8000);
    return await apiRegeoLocation({ ...gps, coordType: 'wgs84' });
  } catch {
    // As on the Nearby page, use approximate city location when GPS is unavailable.
    return apiRegeoLocation();
  }
}

export async function loadMeetupNearby() {
  const location = await resolveMeetupLocation();
  const { places } = await apiNearbyPlaces({
    lat: location.lat, lng: location.lng, coordType: 'gcj02',
    keyword: '面馆', mode: 'noodle', radius: 2000, page: 1, pageSize: 15,
  });
  return { location, places };
}
