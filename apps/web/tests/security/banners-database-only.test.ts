import { describe, it, expect, vi, beforeEach } from 'vitest';
import React from 'react';
import { renderToString } from 'react-dom/server';
import { HeroBannerSlider } from '@/components/home/hero-banner-slider';

const mockFind = vi.fn();
const mockInsertMany = vi.fn();
const mockRequireAdmin = vi.fn();

vi.mock('@/lib/mongodb/client', () => ({
  connectToDatabase: vi.fn().mockResolvedValue(undefined),
}));

vi.mock('@/lib/mongodb/models', () => ({
  HeroBannerModel: {
    find: (...args: unknown[]) => mockFind(...args),
    insertMany: (...args: unknown[]) => mockInsertMany(...args),
    countDocuments: vi.fn().mockResolvedValue(0),
    create: vi.fn(),
    findByIdAndUpdate: vi.fn(),
    findByIdAndDelete: vi.fn(),
  },
}));

vi.mock('@/lib/auth-helpers', () => ({
  requireAdmin: () => mockRequireAdmin(),
}));

vi.mock('next/cache', () => ({
  revalidatePath: vi.fn(),
}));

import { getActiveHeroBannersAction, getAllHeroBannersAction } from '@/actions/banners';

describe('Hero Banners — Database & Admin Only (No Hardcoded Fallbacks)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockRequireAdmin.mockResolvedValue({ user: { id: 'admin-1', role: 'admin' } });
  });

  it('returns empty array and never auto-reseeds when active banners collection is empty', async () => {
    mockFind.mockReturnValue({
      sort: () => ({
        lean: vi.fn().mockResolvedValue([]),
      }),
    });

    const banners = await getActiveHeroBannersAction();

    expect(banners).toEqual([]);
    expect(mockInsertMany).not.toHaveBeenCalled();
  });

  it('returns empty array in admin listing and never auto-reseeds when database has 0 banners', async () => {
    mockFind.mockReturnValue({
      sort: () => ({
        lean: vi.fn().mockResolvedValue([]),
      }),
    });

    const res = await getAllHeroBannersAction();

    expect(res.error).toBeUndefined();
    expect(res.banners).toEqual([]);
    expect(mockInsertMany).not.toHaveBeenCalled();
  });

  it('returns only banners stored in MongoDB when configured via admin panel', async () => {
    mockFind.mockReturnValue({
      sort: () => ({
        lean: vi.fn().mockResolvedValue([
          {
            _id: 'banner_db_1',
            title: 'TTRC STORE',
            type: 'image',
            media_url: '/api/media/ttrc-banner.webp',
            link_url: '/search',
            rotation_seconds: 10,
            sort_order: 1,
            is_active: true,
          },
        ]),
      }),
    });

    const banners = await getActiveHeroBannersAction();

    expect(banners).toHaveLength(1);
    expect(banners[0]).toMatchObject({
      id: 'banner_db_1',
      title: 'TTRC STORE',
      mediaUrl: '/api/media/ttrc-banner.webp',
      rotationSeconds: 10,
      isActive: true,
    });
  });

  it('HeroBannerSlider renders nothing when banners are empty or undefined', () => {
    expect(renderToString(React.createElement(HeroBannerSlider, { banners: [] }))).toBe('');
    expect(renderToString(React.createElement(HeroBannerSlider, {}))).toBe('');
  });

  it('HeroBannerSlider renders database-supplied banner including external URLs', () => {
    const html = renderToString(
      React.createElement(HeroBannerSlider, {
        banners: [
          {
            id: 'banner_db_1',
            title: 'TTRC STORE',
            type: 'image',
            mediaUrl: 'https://cdn.example.com/ttrc-store.webp',
            linkUrl: '/search',
            rotationSeconds: 10,
            sortOrder: 1,
            isActive: true,
          },
        ],
      })
    );

    expect(html).toContain('TTRC STORE');
    expect(html).toContain('href="/search"');
    expect(html).not.toContain('special-offer');
    expect(html).not.toContain('DIWALI');
  });
});

