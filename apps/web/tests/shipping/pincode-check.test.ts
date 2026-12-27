import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';

const mockPincodeFindOne = vi.fn();
const mockProductFind = vi.fn();

vi.mock('@/lib/mongodb/client', () => ({
  connectToDatabase: vi.fn().mockResolvedValue({}),
}));

vi.mock('@/lib/mongodb/models', () => ({
  PincodeModel: {
    findOne: (...args: unknown[]) => mockPincodeFindOne(...args),
  },
  ProductModel: {
    find: (...args: unknown[]) => mockProductFind(...args),
  },
}));

describe('Pincode Serviceability API (/api/pincode/check — Prepaid Only)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockPincodeFindOne.mockReturnValue({
      lean: vi.fn().mockResolvedValue(null),
    });
  });

  it('rejects malformed pincodes with 400', async () => {
    const { GET } = await import('@/app/api/pincode/check/route');
    const res = await GET(new NextRequest('https://www.ttrc.store/api/pincode/check?pincode=123'));
    expect(res.status).toBe(400);
  });

  it('resolves city and state cleanly via India Post API and enforces codAvailable: false', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce({
      ok: true,
      json: async () => [
        {
          Status: 'Success',
          PostOffice: [{ District: 'Pudukkottai', State: 'Tamil Nadu' }],
        },
      ],
    } as Response);

    const { GET } = await import('@/app/api/pincode/check/route');
    const res = await GET(
      new NextRequest('https://www.ttrc.store/api/pincode/check?pincode=622002')
    );
    expect(res.status).toBe(200);
    const data = await res.json();

    expect(data.city).toBe('Pudukkottai');
    expect(data.state).toBe('Tamil Nadu');
    expect(data.codAvailable).toBe(false);
    expect(data.isServiceable).toBe(true);
    fetchSpy.mockRestore();
  });

  it('falls back cleanly to regional Tamil Nadu hub without returning "India" when India Post fails', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockRejectedValueOnce(new Error('timeout'));

    const { GET } = await import('@/app/api/pincode/check/route');
    const res = await GET(
      new NextRequest('https://www.ttrc.store/api/pincode/check?pincode=641107')
    );
    expect(res.status).toBe(200);
    const data = await res.json();

    expect(data.city).toBe('Coimbatore Region');
    expect(data.state).toBe('Tamil Nadu');
    expect(data.codAvailable).toBe(false);
    fetchSpy.mockRestore();
  });
});

