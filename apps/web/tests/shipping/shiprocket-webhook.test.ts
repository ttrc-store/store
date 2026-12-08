import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { NextRequest } from 'next/server';
import { mapShiprocketStatusToOrderStatus } from '@/lib/shipping/shiprocket';

const mockOrderStore: Record<string, any> = {};
const mockAuditLogs: any[] = [];

vi.mock('@/lib/mongodb/client', () => ({
  connectToDatabase: vi.fn().mockResolvedValue({}),
}));

vi.mock('@/lib/email/resend', () => ({
  sendOrderStatusUpdate: vi.fn().mockResolvedValue({ success: true }),
}));

vi.mock('next/cache', () => ({
  revalidatePath: vi.fn(),
}));

vi.mock('@/lib/mongodb/models', () => ({
  OrderModel: {
    findOne: vi.fn().mockImplementation(async (query: any) => {
      const orList: Array<Record<string, unknown>> = query.$or || [];
      for (const cond of orList) {
        for (const order of Object.values(mockOrderStore)) {
          if (cond.order_number && order.order_number === cond.order_number) return order;
          if (cond.tracking_number && order.tracking_number === cond.tracking_number) return order;
          if (cond.shiprocket_order_id && order.shiprocket_order_id === cond.shiprocket_order_id) {
            return order;
          }
          if (
            cond.shiprocket_shipment_id &&
            order.shiprocket_shipment_id === cond.shiprocket_shipment_id
          ) {
            return order;
          }
        }
      }
      return null;
    }),
  },
  AuditLogModel: {
    create: vi.fn().mockImplementation(async (entry) => {
      mockAuditLogs.push(entry);
      return entry;
    }),
  },
}));

describe('Shiprocket Integration & Delivery Webhook (/api/webhooks/delivery)', () => {
  const ORIGINAL_ENV = { ...process.env };

  beforeEach(() => {
    vi.clearAllMocks();
    process.env.SHIPPING_WEBHOOK_SECRET = 'ttrc_wh_test_secret_9876543210abcdef';
    for (const k of Object.keys(mockOrderStore)) delete mockOrderStore[k];
    mockAuditLogs.length = 0;
  });

  afterEach(() => {
    process.env = { ...ORIGINAL_ENV };
  });

  it('maps Shiprocket courier statuses accurately to TTRC order statuses', () => {
    expect(mapShiprocketStatusToOrderStatus('PICKED UP')).toBe('shipped');
    expect(mapShiprocketStatusToOrderStatus('IN TRANSIT')).toBe('shipped');
    expect(mapShiprocketStatusToOrderStatus('OUT FOR DELIVERY')).toBe('shipped');
    expect(mapShiprocketStatusToOrderStatus('DELIVERED', 7)).toBe('delivered');
    expect(mapShiprocketStatusToOrderStatus('CANCELED', 8)).toBe('cancelled');
    expect(mapShiprocketStatusToOrderStatus('RTO DELIVERED')).toBe('returned');
    expect(mapShiprocketStatusToOrderStatus('READY TO SHIP')).toBe('processing');
  });

  it('rejects requests when token header is missing or invalid (401)', async () => {
    const { POST } = await import('@/app/api/webhooks/delivery/route');

    const reqMissing = new NextRequest('https://www.ttrc.store/api/webhooks/delivery', {
      method: 'POST',
      body: JSON.stringify({ awb: 'SR123' }),
    });
    const resMissing = await POST(reqMissing);
    expect(resMissing.status).toBe(401);

    const reqInvalid = new NextRequest('https://www.ttrc.store/api/webhooks/delivery', {
      method: 'POST',
      headers: { 'x-api-key': 'wrong_token_value' },
      body: JSON.stringify({ awb: 'SR123' }),
    });
    const resInvalid = await POST(reqInvalid);
    expect(resInvalid.status).toBe(401);
  });

  it('returns 500 if SHIPPING_WEBHOOK_SECRET is not configured', async () => {
    delete process.env.SHIPPING_WEBHOOK_SECRET;
    const { POST } = await import('@/app/api/webhooks/delivery/route');

    const req = new NextRequest('https://www.ttrc.store/api/webhooks/delivery', {
      method: 'POST',
      headers: { 'x-api-key': 'anything' },
      body: JSON.stringify({}),
    });
    const res = await POST(req);
    expect(res.status).toBe(500);
  });

  it('returns 200 OK for Shiprocket Test Webhook empty/dummy payloads with valid x-api-key or Authorization', async () => {
    const { POST } = await import('@/app/api/webhooks/delivery/route');

    // Empty body test ping
    const reqEmpty = new NextRequest('https://www.ttrc.store/api/webhooks/delivery', {
      method: 'POST',
      headers: { 'x-api-key': 'ttrc_wh_test_secret_9876543210abcdef' },
    });
    const resEmpty = await POST(reqEmpty);
    expect(resEmpty.status).toBe(200);
    const jsonEmpty = await resEmpty.json();
    expect(jsonEmpty.ok).toBe(true);

    // Sample dummy order test payload via Authorization header
    const reqDummy = new NextRequest('https://www.ttrc.store/api/webhooks/delivery', {
      method: 'POST',
      headers: { Authorization: 'ttrc_wh_test_secret_9876543210abcdef' },
      body: JSON.stringify({
        awb: 'TESTAWB999',
        order_id: 'TEST-SAMPLE-001',
        current_status: 'IN TRANSIT',
      }),
    });
    const resDummy = await POST(reqDummy);
    expect(resDummy.status).toBe(200);
    const jsonDummy = await resDummy.json();
    expect(jsonDummy.ok).toBe(true);
    expect(jsonDummy.matched).toBe(false);
  });

  it('updates matching order status, AWB, courier, and triggers shipment email on PICKED UP', async () => {
    const { POST } = await import('@/app/api/webhooks/delivery/route');
    const { sendOrderStatusUpdate } = await import('@/lib/email/resend');

    const fakeOrder: any = {
      _id: 'ord_123',
      order_number: 'TTRC/26-27/000042',
      status: 'processing',
      tracking_number: undefined,
      tracking_url: undefined,
      courier_name: undefined,
      shipment_email_sent: false,
      guest_email: 'maker@example.com',
      shipping_address: { fullName: 'Arun Kumar', email: 'maker@example.com' },
      save: vi.fn().mockResolvedValue(true),
    };
    mockOrderStore['TTRC/26-27/000042'] = fakeOrder;

    const req = new NextRequest('https://www.ttrc.store/api/webhooks/delivery', {
      method: 'POST',
      headers: { 'x-api-key': 'ttrc_wh_test_secret_9876543210abcdef' },
      body: JSON.stringify({
        order_id: 'TTRC/26-27/000042',
        awb: 'AWB888777666',
        courier_name: 'Delhivery Surface',
        current_status: 'PICKED UP',
      }),
    });

    const res = await POST(req);
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.matched).toBe(true);
    expect(json.status).toBe('shipped');

    expect(fakeOrder.status).toBe('shipped');
    expect(fakeOrder.tracking_number).toBe('AWB888777666');
    expect(fakeOrder.tracking_url).toBe('https://shiprocket.co/tracking/AWB888777666');
    expect(fakeOrder.courier_name).toBe('Delhivery Surface');
    expect(fakeOrder.shipment_email_sent).toBe(true);
    expect(sendOrderStatusUpdate).toHaveBeenCalledTimes(1);
    expect(mockAuditLogs.length).toBe(1);
  });
});

