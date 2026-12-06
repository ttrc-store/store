import React from 'react';
import type { Metadata } from 'next';
import { getCurrentUser } from '@/lib/auth-helpers';
import { connectToDatabase } from '@/lib/mongodb/client';
import { OrderModel, PrintRequestModel } from '@/lib/mongodb/models';
import {
  TrackOrderClient,
  RecentOrderSummary,
  RecentPrintSummary,
} from './_components/track-order-client';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Track Order & 3D Print Quote | TTRC Store',
  description:
    'Track your TTRC Store order or 3D printing quotation status in real time using your reference ID and email or mobile number.',
  alternates: {
    canonical: 'https://www.ttrc.store/track-order',
  },
};

export default async function TrackOrderPage({
  searchParams,
}: {
  searchParams: Promise<{ ref?: string }>;
}) {
  const { ref } = await searchParams;
  const user = await getCurrentUser();

  let recentPrintRequests: RecentPrintSummary[] = [];
  let recentOrders: RecentOrderSummary[] = [];

  if (user) {
    try {
      await connectToDatabase();
      const [prints, orders] = await Promise.all([
        PrintRequestModel.find({
          $or: [{ user_id: user.id }, { 'customer.email': user.email.toLowerCase() }],
        })
          .sort({ created_at: -1 })
          .limit(5)
          .lean(),
        OrderModel.find({ user_id: user.id })
          .sort({ created_at: -1 })
          .limit(5)
          .lean(),
      ]);

      recentPrintRequests = prints.map((p) => ({
        id: String(p._id),
        requestNumber: p.request_number,
        filename: p.file?.original_filename || 'CAD Model',
        material: p.configuration?.material || 'PLA',
        color: p.configuration?.color || 'TTRC Violet',
        quantity: p.configuration?.quantity || 1,
        quotationStatus: p.quotation_status,
        productionStatus: p.production_status,
        createdAt: p.created_at ? new Date(p.created_at).toISOString() : new Date().toISOString(),
      }));

      recentOrders = orders.map((o) => ({
        id: String(o._id),
        orderNumber: o.order_number,
        status: o.status,
        totalPaise: o.total,
        itemCount: (o.items || []).reduce(
          (sum: number, i: { quantity?: number }) => sum + (i.quantity || 1),
          0
        ),
        createdAt: o.created_at ? new Date(o.created_at).toISOString() : new Date().toISOString(),
      }));
    } catch (err) {
      console.warn('[TrackOrderPage] Failed to load account history:', err);
    }
  }

  return (
    <TrackOrderClient
      initialRef={ref || ''}
      userEmail={user?.email || null}
      recentPrintRequests={recentPrintRequests}
      recentOrders={recentOrders}
    />
  );
}

