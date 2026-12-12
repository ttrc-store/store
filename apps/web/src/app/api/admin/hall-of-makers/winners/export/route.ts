import { NextRequest, NextResponse } from 'next/server';
import { connectToDatabase } from '@/lib/mongodb/client';
import { LeaderboardWinnerModel, UserModel } from '@/lib/mongodb/models';
import { requireAdmin } from '@/lib/auth-helpers';
import { getPeriodBoundsFromStartDate, parsePeriodKey } from '@/lib/leaderboard/periods';

export const dynamic = 'force-dynamic';

/**
 * Protects CSV cells against Excel/Sheets formula injection (`=`, `+`, `-`, `@`).
 */
function escapeCsvCell(raw: unknown): string {
  let str = String(raw ?? '').replace(/\r?\n/g, ' ');
  if (/^[=+\-@\t\r]/.test(str)) {
    str = `'${str}`;
  }
  return `"${str.replace(/"/g, '""')}"`;
}

export async function GET(req: NextRequest) {
  const auth = await requireAdmin();
  if ('error' in auth) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  try {
    await connectToDatabase();
    const periodParam = req.nextUrl.searchParams.get('period');
    const query: Record<string, unknown> = {};
    if (periodParam && periodParam !== 'all') {
      const bounds = parsePeriodKey(periodParam);
      if (bounds) {
        query.period_start = bounds.periodStart;
      }
    }

    const winners = await LeaderboardWinnerModel.find(query)
      .sort({ period_start: -1, rank: 1 })
      .lean();

    const userIds = Array.from(new Set(winners.map((w) => w.user_id)));
    const users =
      userIds.length > 0
        ? await UserModel.find({ _id: { $in: userIds } })
            .select('full_name email phone')
            .lean()
        : [];
    const userMap = new Map(users.map((u) => [u._id.toString(), u]));

    const header = [
      'Period Key',
      'Period Label',
      'Rank',
      'Public Customer ID',
      'Full Name',
      'Email',
      'Phone',
      'City',
      'Purchase Value (INR)',
      'Prize Type',
      'Prize Value',
      'Prize Description',
      'Coupon Code',
      'Status',
      'Finalized At',
    ]
      .map(escapeCsvCell)
      .join(',');

    const rows = winners.map((w) => {
      const u = userMap.get(w.user_id);
      const b = getPeriodBoundsFromStartDate(new Date(w.period_start));
      const inrValue = (w.total_purchase_value / 100).toFixed(2);
      const prizeValDisplay =
        w.prize_snapshot.discount_mode === 'percentage'
          ? `${w.prize_snapshot.value}%`
          : `INR ${(w.prize_snapshot.value / 100).toFixed(2)}`;

      return [
        b.periodKey,
        b.label,
        w.rank,
        w.public_customer_id,
        u?.full_name || 'Customer',
        u?.email || '',
        u?.phone || '',
        w.city || 'India',
        inrValue,
        w.prize_snapshot.prize_type,
        prizeValDisplay,
        w.prize_snapshot.description,
        w.coupon_code || '',
        w.status,
        new Date(w.created_at).toISOString(),
      ]
        .map(escapeCsvCell)
        .join(',');
    });

    const csv = [header, ...rows].join('\r\n');
    return new NextResponse(csv, {
      status: 200,
      headers: {
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': `attachment; filename="hall-of-makers-winners-${periodParam || 'all'}.csv"`,
        'Cache-Control': 'no-store',
      },
    });
  } catch (err) {
    console.error('[Hall of Makers Export CSV Error]', err);
    return NextResponse.json({ error: 'Failed to export winners CSV.' }, { status: 500 });
  }
}

