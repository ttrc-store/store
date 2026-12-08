import { NextRequest, NextResponse } from 'next/server';
import crypto from 'crypto';
import { revalidatePath } from 'next/cache';
import { connectToDatabase } from '@/lib/mongodb/client';
import { AuditLogModel, OrderModel } from '@/lib/mongodb/models';
import { mapShiprocketStatusToOrderStatus } from '@/lib/shipping/shiprocket';
import { sendOrderStatusUpdate } from '@/lib/email/resend';

export const dynamic = 'force-dynamic';

export async function GET() {
  return NextResponse.json({
    ok: true,
    endpoint: 'delivery-webhook',
    message: 'Send POST requests with x-api-key or Authorization token header.',
  });
}

function timingSafeMatch(incoming: string, expected: string): boolean {
  const a = Buffer.from(incoming, 'utf8');
  const b = Buffer.from(expected, 'utf8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

function extractIncomingToken(req: NextRequest): string {
  const apiKey = req.headers.get('x-api-key');
  if (apiKey && apiKey.trim()) {
    return apiKey.trim();
  }

  const authHeader = req.headers.get('authorization');
  if (authHeader && authHeader.trim()) {
    const cleaned = authHeader.trim();
    if (/^bearer\s+/i.test(cleaned)) {
      return cleaned.replace(/^bearer\s+/i, '').trim();
    }
    return cleaned;
  }

  return '';
}

export async function POST(req: NextRequest) {
  try {
    const webhookSecret = process.env.SHIPPING_WEBHOOK_SECRET?.trim();
    if (!webhookSecret) {
      console.warn('[Delivery Webhook] SHIPPING_WEBHOOK_SECRET is not configured.');
      return NextResponse.json(
        { error: 'Delivery webhook secret is not configured on the server.' },
        { status: 500 }
      );
    }

    const incomingToken = extractIncomingToken(req);
    if (!incomingToken || !timingSafeMatch(incomingToken, webhookSecret)) {
      console.warn('[Delivery Webhook] Rejected request: invalid or missing token header.');
      return NextResponse.json(
        { error: 'Unauthorized: Invalid webhook token.' },
        { status: 401 }
      );
    }

    // Parse body gracefully (Shiprocket's "Test Webhook" button may send an empty body or dummy payload)
    const rawBody = await req.text().catch(() => '');
    if (!rawBody || rawBody.trim() === '') {
      return NextResponse.json({
        ok: true,
        received: true,
        test: true,
        message: 'Delivery webhook endpoint verified successfully.',
      });
    }

    let payload: Record<string, unknown>;
    try {
      payload = JSON.parse(rawBody) as Record<string, unknown>;
    } catch {
      return NextResponse.json({ error: 'Invalid JSON payload' }, { status: 400 });
    }

    const awb = typeof payload.awb === 'string' ? payload.awb.trim() : '';
    const orderNumberRef =
      typeof payload.order_id === 'string'
        ? payload.order_id.trim()
        : typeof payload.channel_order_id === 'string'
        ? payload.channel_order_id.trim()
        : '';
    const srOrderId =
      typeof payload.sr_order_id === 'number'
        ? payload.sr_order_id
        : typeof payload.order_id === 'number'
        ? payload.order_id
        : undefined;
    const shipmentId =
      typeof payload.shipment_id === 'number' ? payload.shipment_id : undefined;

    const currentStatusRaw =
      (typeof payload.current_status === 'string' && payload.current_status) ||
      (typeof payload.shipment_status === 'string' && payload.shipment_status) ||
      '';
    const currentStatusId =
      typeof payload.current_status_id === 'number'
        ? payload.current_status_id
        : typeof payload.shipment_status_id === 'number'
        ? payload.shipment_status_id
        : undefined;
    const courierName =
      typeof payload.courier_name === 'string' ? payload.courier_name.trim() : undefined;

    // If payload has no order/AWB identifiers at all, acknowledge as a test ping
    if (!awb && !orderNumberRef && !srOrderId && !shipmentId) {
      return NextResponse.json({
        ok: true,
        received: true,
        test: true,
        message: 'Delivery webhook test ping accepted.',
      });
    }

    await connectToDatabase();

    const orConditions: Array<Record<string, unknown>> = [];
    if (awb) orConditions.push({ tracking_number: awb });
    if (orderNumberRef) orConditions.push({ order_number: orderNumberRef });
    if (srOrderId) orConditions.push({ shiprocket_order_id: srOrderId });
    if (shipmentId) orConditions.push({ shiprocket_shipment_id: shipmentId });

    const order = await OrderModel.findOne({ $or: orConditions });

    // Shiprocket "Test Webhook" uses dummy IDs/AWBs not in MongoDB — return 200 OK so test validation passes
    if (!order) {
      console.log(
        `[Delivery Webhook] Sample/unmatched event acknowledged (order_id=${orderNumberRef || srOrderId || 'none'}, awb=${awb || 'none'}).`
      );
      return NextResponse.json({
        ok: true,
        received: true,
        matched: false,
        message: 'No matching local order found (sample/test webhook acknowledged).',
      });
    }

    const oldStatus = order.status;
    const mappedStatus = mapShiprocketStatusToOrderStatus(currentStatusRaw, currentStatusId);

    // Protect terminal states from unexpected regressions
    const isTerminal = oldStatus === 'cancelled' || oldStatus === 'refunded';
    const canTransition =
      Boolean(mappedStatus) &&
      !isTerminal &&
      !(oldStatus === 'delivered' && mappedStatus !== 'returned');

    if (awb && !order.tracking_number) {
      order.tracking_number = awb;
      order.tracking_url = `https://shiprocket.co/tracking/${encodeURIComponent(awb)}`;
    }
    if (courierName) {
      order.courier_name = courierName;
    }

    let statusChanged = false;
    if (canTransition && mappedStatus && mappedStatus !== oldStatus) {
      order.status = mappedStatus;
      statusChanged = true;
    }

    if (currentStatusRaw) {
      const noteLine = `[Carrier Webhook ${new Date().toLocaleString('en-IN')}]: ${currentStatusRaw}${awb ? ` (AWB: ${awb})` : ''}`;
      order.notes = order.notes ? `${order.notes}\n${noteLine}` : noteLine;
    }

    await order.save();

    await AuditLogModel.create({
      actor_id: 'webhook:courier',
      action: `webhook.delivery.${(currentStatusRaw || 'update').toLowerCase().replace(/\s+/g, '_')}`,
      entity: 'order',
      entity_id: order._id.toString(),
      metadata: {
        orderNumber: order.order_number,
        awb: awb || order.tracking_number,
        courierStatus: currentStatusRaw,
        oldStatus,
        newStatus: order.status,
      },
    });

    // Notify customer automatically when carrier marks shipment picked up / shipped
    if (statusChanged && order.status === 'shipped' && !order.shipment_email_sent) {
      const recipientEmail =
        (order.shipping_address?.email as string | undefined) || order.guest_email;
      if (recipientEmail) {
        try {
          await sendOrderStatusUpdate({
            toEmail: recipientEmail,
            customerName: (order.shipping_address?.fullName as string | undefined) || 'Customer',
            orderNumber: order.order_number,
            status: 'shipped',
            courierName: courierName || order.courier_name || 'Shiprocket',
            trackingNumber: awb || order.tracking_number,
            trackingUrl: order.tracking_url,
          });
          order.shipment_email_sent = true;
          order.shipment_email_sent_at = new Date();
          await order.save();
        } catch (emailErr) {
          console.warn('[Delivery Webhook] Shipment email failed:', emailErr);
        }
      }
    }

    try {
      revalidatePath('/admin/orders');
      revalidatePath(`/admin/orders/${order._id.toString()}`);
      revalidatePath(`/orders/${order.order_number}`);
    } catch {
      // Safe fallback outside request store
    }

    return NextResponse.json({
      ok: true,
      received: true,
      matched: true,
      orderNumber: order.order_number,
      status: order.status,
    });
  } catch (err: unknown) {
    console.error('[Delivery Webhook Error]', err);
    return NextResponse.json(
      { error: 'Internal server error processing delivery webhook.' },
      { status: 500 }
    );
  }
}
