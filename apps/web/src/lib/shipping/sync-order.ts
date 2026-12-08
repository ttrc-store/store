import { AuditLogModel, IOrder } from '@/lib/mongodb/models';
import {
  assignShiprocketAwb,
  createShiprocketOrder,
  generateShiprocketLabel,
  isShiprocketConfigured,
} from './shiprocket';

export interface SyncOrderResult {
  synced: boolean;
  skipped?: boolean;
  shiprocketOrderId?: number;
  shipmentId?: number;
  awbCode?: string;
  courierName?: string;
  labelUrl?: string;
  error?: string;
}

/**
 * Idempotently creates a Shiprocket adhoc order for an Order document,
 * and optionally assigns AWB + generates a shipping label PDF.
 */
export async function syncOrderToShiprocket(
  order: IOrder,
  options: { actorId?: string; assignAwbAndLabel?: boolean } = {}
): Promise<SyncOrderResult> {
  if (!isShiprocketConfigured()) {
    return {
      synced: false,
      skipped: true,
      error: 'Shiprocket API credentials (SHIPROCKET_EMAIL / SHIPROCKET_PASSWORD) are not configured.',
    };
  }

  let shiprocketOrderId = order.shiprocket_order_id;
  let shipmentId = order.shiprocket_shipment_id;
  let awbCode = order.tracking_number;
  let courierName = order.courier_name;
  let labelUrl = order.shipping_label_url;

  // 1. Push order to Shiprocket if not pushed yet
  if (!shiprocketOrderId) {
    const created = await createShiprocketOrder({
      orderNumber: order.order_number,
      createdAt: order.created_at || new Date(),
      paymentMethod: order.payment_method,
      subtotalPaise: order.subtotal,
      discountPaise: order.discount_total,
      shippingAddress: order.shipping_address || {},
      billingAddress: order.billing_address || order.shipping_address || {},
      guestEmail: order.guest_email,
      items: (order.items || []).map((item) => ({
        product_name: item.product_name,
        sku: item.sku,
        quantity: item.quantity,
        unit_price: item.unit_price,
        hsn_code: item.hsn_code,
      })),
    });

    if (!created.success) {
      return { synced: false, error: created.error };
    }

    shiprocketOrderId = created.shiprocketOrderId;
    shipmentId = created.shipmentId;
    awbCode = created.awbCode || awbCode;
    courierName = created.courierName || courierName;

    order.shiprocket_order_id = shiprocketOrderId;
    order.shiprocket_shipment_id = shipmentId;
    if (courierName) order.courier_name = courierName;
    if (awbCode) {
      order.tracking_number = awbCode;
      order.tracking_url = `https://shiprocket.co/tracking/${encodeURIComponent(awbCode)}`;
    }
    await order.save();
  }

  // 2. Optionally assign courier AWB & generate label PDF (used from Admin dispatch)
  if (options.assignAwbAndLabel && shipmentId) {
    if (!awbCode) {
      const awbRes = await assignShiprocketAwb(shipmentId);
      if (!awbRes.success) {
        await AuditLogModel.create({
          actor_id: options.actorId || 'system',
          action: 'shipping.shiprocket_order_created',
          entity: 'order',
          entity_id: order._id.toString(),
          metadata: {
            orderNumber: order.order_number,
            shiprocketOrderId,
            shipmentId,
            awbWarning: awbRes.error,
          },
        });
        return {
          synced: true,
          shiprocketOrderId,
          shipmentId,
          error: `Order created in Shiprocket (ID: ${shiprocketOrderId}), but AWB assignment returned: ${awbRes.error}`,
        };
      }

      awbCode = awbRes.awbCode;
      courierName = awbRes.courierName || courierName;
      if (awbCode) {
        order.tracking_number = awbCode;
        order.tracking_url = `https://shiprocket.co/tracking/${encodeURIComponent(awbCode)}`;
      }
      if (courierName) order.courier_name = courierName;
    }

    if (!labelUrl) {
      const labelRes = await generateShiprocketLabel(shipmentId);
      if (labelRes.success && labelRes.labelUrl) {
        labelUrl = labelRes.labelUrl;
        order.shipping_label_url = labelUrl;
      }
    }

    await order.save();
  }

  await AuditLogModel.create({
    actor_id: options.actorId || 'system',
    action: 'shipping.shiprocket_synced',
    entity: 'order',
    entity_id: order._id.toString(),
    metadata: {
      orderNumber: order.order_number,
      shiprocketOrderId,
      shipmentId,
      awbCode,
      courierName,
      labelUrl,
    },
  });

  return {
    synced: true,
    shiprocketOrderId,
    shipmentId,
    awbCode,
    courierName,
    labelUrl,
  };
}

