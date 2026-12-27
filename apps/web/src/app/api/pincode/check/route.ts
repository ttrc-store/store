import { NextRequest, NextResponse } from 'next/server';
import { connectToDatabase } from '@/lib/mongodb/client';
import { PincodeModel, ProductModel } from '@/lib/mongodb/models';

const INVALID_GEO_LABELS = new Set(['india', 'na', 'n/a', 'unknown', '']);

function isValidGeoLabel(val?: string | null): val is string {
  if (!val) return false;
  return !INVALID_GEO_LABELS.has(val.trim().toLowerCase());
}

/**
 * Resolves real Indian city & state via the free public India Post API (zero Shiprocket dependency).
 */
async function lookupIndiaPostCityState(
  pincode: string
): Promise<{ city: string; state: string } | null> {
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 3000);
    const res = await fetch(`https://api.postalpincode.in/pincode/${pincode}`, {
      signal: controller.signal,
      headers: { Accept: 'application/json' },
    }).finally(() => clearTimeout(timer));

    if (!res.ok) return null;
    const json = (await res.json()) as Array<{
      Status?: string;
      PostOffice?: Array<{ District?: string; Division?: string; State?: string }>;
    }>;

    const first = Array.isArray(json) ? json[0] : null;
    if (!first || first.Status !== 'Success' || !first.PostOffice?.length) {
      return null;
    }

    const po = first.PostOffice[0];
    const city = isValidGeoLabel(po.District)
      ? po.District.trim()
      : isValidGeoLabel(po.Division)
      ? po.Division.trim()
      : '';
    const state = isValidGeoLabel(po.State) ? po.State.trim() : '';

    if (!city || !state) return null;
    return { city, state };
  } catch {
    return null;
  }
}

export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const pincode = searchParams.get('pincode')?.trim() || '';
  const itemsParam = searchParams.get('items')?.trim() || '';

  if (!pincode || !/^\d{6}$/.test(pincode)) {
    return NextResponse.json(
      { error: 'Please enter a valid 6-digit Indian delivery pincode.' },
      { status: 400 }
    );
  }

  try {
    await connectToDatabase();

    // Check if cart items include LiPo/Li-ion battery requiring surface courier
    let surfaceOnly = false;
    if (itemsParam) {
      const ids = itemsParam
        .split(',')
        .map((entry) => entry.split(':')[0]?.trim())
        .filter((id): id is string => Boolean(id && /^[0-9a-fA-F]{24}$/.test(id)));

      if (ids.length > 0) {
        const products = await ProductModel.find({ _id: { $in: ids } })
          .select('contains_battery')
          .lean();
        surfaceOnly = products.some((p) => Boolean((p as { contains_battery?: boolean }).contains_battery));
      }
    }

    // 1. Check custom database rules in MongoDB
    const dbPincode = await PincodeModel.findOne({ pincode }).lean();

    if (dbPincode) {
      return NextResponse.json({
        pincode,
        isServiceable: dbPincode.is_serviceable,
        city: dbPincode.city,
        state: dbPincode.state,
        estimatedDays: 'Dispatch within 10 days (2–4 Days Transit)',
        courierName: surfaceOnly ? 'Surface Courier (Battery Safe)' : 'BlueDart Air / ST Courier / DTDC',
        codAvailable: false,
        surfaceOnly,
      });
    }

    // 2. Authoritative pan-India postal zone resolution (Origin: Tamil Nadu)
    const prefix = pincode.substring(0, 2);
    const prefixNum = parseInt(prefix, 10);

    let state = 'Tamil Nadu';
    let city = 'Major Hub';
    let estimatedDays = 'Dispatch within 10 days (3–5 Days Transit)';
    const courierName = surfaceOnly
      ? 'Surface Courier (Battery Safe)'
      : 'BlueDart Air / ST Courier / DTDC';

    if (prefixNum >= 60 && prefixNum <= 64) {
      state = 'Tamil Nadu';
      city = prefixNum === 64 ? 'Coimbatore Region' : prefixNum === 60 ? 'Chennai Metro' : 'Tamil Nadu';
      estimatedDays = 'Dispatch within 10 days (1–2 Days Express Transit)';
    } else if (prefixNum >= 56 && prefixNum <= 59) {
      state = 'Karnataka';
      city = prefixNum === 56 ? 'Bengaluru Metro' : 'Karnataka';
      estimatedDays = 'Dispatch within 10 days (2–3 Days Transit)';
    } else if (prefixNum >= 67 && prefixNum <= 69) {
      state = 'Kerala';
      city = 'Kerala Region';
      estimatedDays = 'Dispatch within 10 days (2–3 Days Transit)';
    } else if (prefixNum >= 50 && prefixNum <= 53) {
      state = prefixNum <= 50 ? 'Telangana' : 'Andhra Pradesh';
      city = prefixNum === 50 ? 'Hyderabad Metro' : 'Andhra Pradesh';
      estimatedDays = 'Dispatch within 10 days (2–4 Days Transit)';
    } else if (prefixNum >= 40 && prefixNum <= 44) {
      state = 'Maharashtra';
      city = prefixNum === 40 ? 'Mumbai Metro' : 'Maharashtra';
      estimatedDays = 'Dispatch within 10 days (3–4 Days Transit)';
    } else if (prefixNum >= 11 && prefixNum <= 13) {
      state = prefixNum === 11 ? 'Delhi NCR' : 'Haryana';
      city = 'Delhi NCR';
      estimatedDays = 'Dispatch within 10 days (3–4 Days Transit)';
    } else if (prefixNum >= 36 && prefixNum <= 39) {
      state = 'Gujarat';
      city = 'Gujarat';
    } else if (prefixNum >= 70 && prefixNum <= 74) {
      state = 'West Bengal';
      city = prefixNum === 70 ? 'Kolkata' : 'West Bengal';
    } else if (prefixNum >= 20 && prefixNum <= 28) {
      state = 'Uttar Pradesh';
      city = 'Uttar Pradesh';
    } else {
      city = 'Regional Hub';
    }

    // Upgrade city & state via India Post public lookup when available
    const indiaPost = await lookupIndiaPostCityState(pincode);
    if (indiaPost) {
      city = indiaPost.city;
      state = indiaPost.state;
    }

    return NextResponse.json({
      pincode,
      isServiceable: true,
      city,
      state,
      estimatedDays,
      courierName,
      codAvailable: false,
      surfaceOnly,
    });
  } catch (err: unknown) {
    console.error('[Pincode Check API Error]', err);
    return NextResponse.json(
      { error: 'Failed to verify pincode serviceability.' },
      { status: 500 }
    );
  }
}
