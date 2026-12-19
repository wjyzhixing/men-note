import { afterEach, describe, expect, it, vi } from 'vitest';
import { loadMeetupNearby, meetupShareUrl } from '../src/services/meetupInvite';
import * as api from '../src/services/api';
import * as location from '../src/utils/location';

const center = {
  lat: 31.22, lng: 121.44, landmark: '静安寺', city: '上海市',
  source: 'gps' as const, district: '静安', address: '',
};
const response = { places: [], count: 0, center, page: 1, pageSize: 15, hasMore: false };

afterEach(() => vi.restoreAllMocks());

describe('meetup invitation', () => {
  it('creates a standalone link that round trips both query parameters', () => {
    const link = meetupShareUrl('https://noodle.example', 'mtp_1', 'a+b&c');
    expect(link.startsWith('https://noodle.example/?meetup=')).toBe(true);
    expect(new URL(link).searchParams.get('t')).toBe('a+b&c');
    expect(new URL(link).searchParams.get('meetup')).toBe('mtp_1');
  });

  it('uses the current manual search center without prompting for GPS', async () => {
    const gps = vi.spyOn(location, 'getCurrentGpsPosition');
    vi.spyOn(location, 'loadCachedNearbyState').mockReturnValue({
      ...response, savedAt: Date.now(), location: { ...center, source: 'manual' },
      presetId: 'ramen', submittedKeyword: '拉面', radius: 1000, sortBy: 'distance', totalCount: 0,
    });
    const search = vi.spyOn(api, 'apiNearbyPlaces').mockResolvedValue(response);
    await loadMeetupNearby();
    expect(gps).not.toHaveBeenCalled();
    expect(search).toHaveBeenCalledWith(expect.objectContaining({
      lat: 31.22, lng: 121.44, coordType: 'gcj02', keyword: '面馆',
    }));
  });

  it('resolves GPS before searching and preserves the search result', async () => {
    vi.spyOn(location, 'getCurrentGpsPosition').mockResolvedValue({ lat: 31.1, lng: 121.2 });
    const resolve = vi.spyOn(api, 'apiRegeoLocation').mockResolvedValue(center);
    vi.spyOn(api, 'apiNearbyPlaces').mockResolvedValue(response);
    const result = await loadMeetupNearby();
    expect(resolve).toHaveBeenCalledWith({ lat: 31.1, lng: 121.2, coordType: 'wgs84' });
    expect(result).toEqual({ location: center, places: [] });
  });

  it('falls back to city location if GPS is denied and exposes search errors for retry', async () => {
    vi.spyOn(location, 'getCurrentGpsPosition').mockRejectedValue(new Error('denied'));
    const resolve = vi.spyOn(api, 'apiRegeoLocation').mockResolvedValue({ ...center, source: 'ip' });
    vi.spyOn(api, 'apiNearbyPlaces').mockRejectedValue(new Error('查询失败'));
    await expect(loadMeetupNearby()).rejects.toThrow('查询失败');
    expect(resolve).toHaveBeenCalledWith();
  });
});
