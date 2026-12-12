import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';
import {
  TTRC_STANDARD_HANDLING_FEE_PAISE,
  DEFAULT_COURIER_FALLBACK_FREIGHT_PAISE,
} from '@/lib/shipping/constants';

const mockCheckPincodeServiceability = vi.fn();
const mockLookupCityStateFromShiprocket = vi.fn();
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

vi.mock('@/lib/shipping/shiprocket', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/shipping/shiprocket')>();
  return {
    ...actual,
    isShiprocketConfigured: () => true,
    checkPincodeServiceability: (...args: unknown[]) => mockCheckPincodeServiceability(...args),
    lookupCityStateFromShiprocket: (...args: unknown[]) => mockLookupCityStateFromShiprocket(...args),
  };
});

describe('Combined Prepaid Shipping Fee (Shiprocket Freight + ₹60 Handling Fee)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockPincodeFindOne.mockReturnValue({
      lean: vi.fn().mockResolvedValue(null),
    });
    mockLookupCityStateFromShiprocket.mockResolvedValue({
      city: 'Pudukkottai',
      state: 'Tamil Nadu',
    });
  });

  it('defines ₹60 (6000 paise) standard handling fee and ₹59 (5900 paise) fallback freight', () => {
    expect(TTRC_STANDARD_HANDLING_FEE_PAISE).toBe(6000);
    expect(DEFAULT_COURIER_FALLBACK_FREIGHT_PAISE).toBe(5900);
  });

  it('computes combinedShippingPaise = freightChargePaise + 6000 using summed cart weight and forces codAvailable: false', async () => {
    const id1 = '65f1a2b3c4d5e6f7a8b9c0d1';
    const id2 = '65f1a2b3c4d5e6f7a8b9c0d2';
    mockProductFind.mockReturnValue({
      select: vi.fn().mockReturnValue({
        lean: vi.fn().mockResolvedValue([
          { _id: id1, weight_grams: 450, contains_battery: false },
          { _id: id2, weight_grams: 200, contains_battery: false },
        ]),
      }),
    });

    mockCheckPincodeServiceability.mockResolvedValue({
      pincode: '622002',
      isServiceable: true,
      city: 'Pudukkottai',
      state: 'Tamil Nadu',
      estimatedDays: 'Estimated 2 Days Transit',
      courierName: 'Delhivery Air',
      freightChargePaise: 6272,
      codAvailable: false,
      surfaceOnly: false,
    });

    const { GET } = await import('@/app/api/pincode/check/route');
    const req = new NextRequest(
      `https://www.ttrc.store/api/pincode/check?pincode=622002&items=${id1}:2,${id2}:1`
    );
    const res = await GET(req);
    expect(res.status).toBe(200);

    const data = await res.json();
    // Total weight = 2 * 450 + 1 * 200 = 1100g (>= 500g minimum), prepaid (cod=false), no battery
    expect(mockCheckPincodeServiceability).toHaveBeenCalledWith('622002', 1100, false, false);
    expect(data.freightChargePaise).toBe(6272);
    expect(data.combinedShippingPaise).toBe(12272); // 6272 + 6000
    expect(data.codAvailable).toBe(false);
    expect(data.courierName).toBe('Delhivery Air');
  });

  it('enforces 500g minimum weight when cart items weigh less than 500g', async () => {
    const lightId = '65f1a2b3c4d5e6f7a8b9c0d3';
    mockProductFind.mockReturnValue({
      select: vi.fn().mockReturnValue({
        lean: vi.fn().mockResolvedValue([
          { _id: lightId, weight_grams: 100, contains_battery: false },
        ]),
      }),
    });

    mockCheckPincodeServiceability.mockResolvedValue({
      pincode: '600001',
      isServiceable: true,
      city: 'Chennai',
      state: 'Tamil Nadu',
      estimatedDays: 'Estimated 2 Days Transit',
      courierName: 'Blue Dart Air',
      freightChargePaise: 5900,
      codAvailable: false,
      surfaceOnly: false,
    });

    const { GET } = await import('@/app/api/pincode/check/route');
    const req = new NextRequest(
      `https://www.ttrc.store/api/pincode/check?pincode=600001&items=${lightId}:1`
    );
    const res = await GET(req);
    expect(res.status).toBe(200);

    const data = await res.json();
    expect(mockCheckPincodeServiceability).toHaveBeenCalledWith('600001', 500, false, false);
    expect(data.combinedShippingPaise).toBe(11900); // 5900 + 6000
    expect(data.codAvailable).toBe(false);
  });
});

