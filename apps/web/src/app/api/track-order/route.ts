import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { connectToDatabase } from '@/lib/mongodb/client';
import { PrintRequestModel, OrderModel, UserModel } from '@/lib/mongodb/models';
import { checkRateLimit } from '@/lib/security/rate-limiter';

export const dynamic = 'force-dynamic';

const TrackLookupSchema = z.object({
  referenceNumber: z
    .string()
    .trim()
    .min(3, 'Please enter your Order ID or 3D Print Reference (e.g. TTRC-3DP-2026-0001).')
    .max(100),
  contact: z
    .string()
    .trim()
    .min(5, 'Please enter the Email address or 10-digit Mobile number used for your request.')
    .max(120),
});

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export async function POST(req: NextRequest) {
  try {
    const json = await req.json();
    const parsed = TrackLookupSchema.safeParse(json);

    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.errors[0]?.message || 'Invalid tracking lookup inputs.' },
        { status: 400 }
      );
    }

    const ref = parsed.data.referenceNumber.trim();
    const rawContact = parsed.data.contact.trim();
    const cleanEmail = rawContact.toLowerCase();
    const digitsOnly = rawContact.replace(/\D/g, '');
    const cleanPhone10 = digitsOnly.length >= 10 ? digitsOnly.slice(-10) : '';

    if (!rawContact.includes('@') && cleanPhone10.length !== 10) {
      return NextResponse.json(
        { error: 'Please enter a valid Email address or 10-digit Indian Mobile number.' },
        { status: 400 }
      );
    }

    const clientIp =
      req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ||
      req.headers.get('x-real-ip') ||
      'unknown';

    const rateLimit = await checkRateLimit({
      key: `track-order:${clientIp}`,
      limit: 20,
      windowMs: 5 * 60 * 1000,
    });

    if (!rateLimit.success) {
      return NextResponse.json(
        { error: 'Too many tracking attempts. Please wait a few minutes and try again.' },
        { status: 429 }
      );
    }

    await connectToDatabase();

    const isObjectId = /^[0-9a-fA-F]{24}$/.test(ref);
    const refRegex = new RegExp(`^${escapeRegex(ref)}$`, 'i');

    // 1. Check 3D Print Requests (e.g. TTRC-3DP-2026-0001 or ObjectId)
    const printRequest = await PrintRequestModel.findOne({
      $and: [
        {
          $or: [
            { request_number: refRegex },
            ...(isObjectId ? [{ _id: ref }] : []),
          ],
        },
        {
          $or: [
            { 'customer.email': cleanEmail },
            ...(cleanPhone10 ? [{ 'customer.mobile': { $regex: `${cleanPhone10}$` } }] : []),
          ],
        },
      ],
    }).lean();

    if (printRequest) {
      const requestId = printRequest._id.toString();
      return NextResponse.json({
        found: true,
        kind: 'print_request',
        result: {
          id: requestId,
          referenceNumber: printRequest.request_number,
          quotationStatus: printRequest.quotation_status,
          productionStatus: printRequest.production_status,
          filename: printRequest.file.original_filename,
          format: printRequest.file.format,
          material: printRequest.configuration.material,
          color: printRequest.configuration.color,
          quantity: printRequest.configuration.quantity,
          city: printRequest.customer.city,
          createdAt: printRequest.created_at,
          trackingUrl: `/3d-printing/quote/${requestId}`,
        },
      });
    }

    // 2. Check Store Orders (e.g. TTRC/25-26/000123 or ORD-... or ObjectId)
    const orderCandidate = await OrderModel.findOne({
      $or: [
        { order_number: refRegex },
        ...(isObjectId ? [{ _id: ref }] : []),
      ],
    }).lean();

    if (orderCandidate) {
      const guestEmailMatches =
        orderCandidate.guest_email &&
        orderCandidate.guest_email.toLowerCase() === cleanEmail;

      const shipPhone = String(orderCandidate.shipping_address?.phone || '').replace(/\D/g, '');
      const phoneMatches =
        cleanPhone10.length === 10 &&
        shipPhone.length >= 10 &&
        shipPhone.slice(-10) === cleanPhone10;

      let accountOwnerMatches = false;
      if (!guestEmailMatches && !phoneMatches && orderCandidate.user_id) {
        const owner = await UserModel.findById(orderCandidate.user_id).lean();
        if (owner) {
          const ownerEmailMatches = owner.email?.toLowerCase() === cleanEmail;
          const ownerPhone = String(owner.phone || '').replace(/\D/g, '');
          const ownerPhoneMatches =
            cleanPhone10.length === 10 &&
            ownerPhone.length >= 10 &&
            ownerPhone.slice(-10) === cleanPhone10;
          accountOwnerMatches = ownerEmailMatches || ownerPhoneMatches;
        }
      }

      if (guestEmailMatches || phoneMatches || accountOwnerMatches) {
        const contactQueryParam = rawContact.includes('@')
          ? `email=${encodeURIComponent(cleanEmail)}`
          : `phone=${encodeURIComponent(cleanPhone10)}`;

        return NextResponse.json({
          found: true,
          kind: 'store_order',
          result: {
            id: orderCandidate._id.toString(),
            referenceNumber: orderCandidate.order_number,
            status: orderCandidate.status,
            paymentStatus: orderCandidate.payment_status,
            paymentMethod: orderCandidate.payment_method,
            totalPaise: orderCandidate.total,
            itemCount: (orderCandidate.items || []).reduce(
              (sum: number, item: { quantity?: number }) => sum + (item.quantity || 1),
              0
            ),
            trackingNumber: orderCandidate.tracking_number,
            courierTrackingUrl: orderCandidate.tracking_url,
            createdAt: orderCandidate.created_at,
            trackingUrl: `/orders/${encodeURIComponent(orderCandidate.order_number)}?${contactQueryParam}`,
          },
        });
      }
    }

    return NextResponse.json(
      {
        error:
          'No matching order or 3D print request found. Please verify your Reference Number and Email/Mobile.',
      },
      { status: 404 }
    );
  } catch (err: unknown) {
    console.error('[Track Order API Error]', err);
    return NextResponse.json(
      { error: 'Unable to look up tracking details right now. Please try again.' },
      { status: 500 }
    );
  }
}

