import { NextRequest, NextResponse } from 'next/server';
import { getAuthenticatedUser } from '@/lib/auth-helpers';
import {
  getCustomerLatestWinnerBanner,
  getCustomerRankSummary,
  getPublicHallOfMakersPayload,
} from '@/lib/leaderboard/service';
import { getCurrentIstMonthBounds, parsePeriodKey } from '@/lib/leaderboard/periods';

export const dynamic = 'force-dynamic';

/**
 * Public API endpoint for `/hall-of-makers`.
 * Never exposes PII (names, emails, phones, addresses, internal user IDs) in public entries.
 * If authenticated, returns only the requester's own rank summary & personal winner banner.
 */
export async function GET(req: NextRequest) {
  try {
    const periodParam = req.nextUrl.searchParams.get('period') || undefined;
    const publicPayload = await getPublicHallOfMakersPayload(periodParam);

    const auth = await getAuthenticatedUser();
    let myRank = null;
    let winnerBanner = null;

    if (!('error' in auth)) {
      const bounds =
        (periodParam ? parsePeriodKey(periodParam) : null) || getCurrentIstMonthBounds();
      const [rankSummary, banner] = await Promise.all([
        getCustomerRankSummary(auth.user.id, bounds.periodStart, bounds.periodEnd),
        getCustomerLatestWinnerBanner(auth.user.id),
      ]);
      myRank = rankSummary;
      winnerBanner = banner;
    }

    return NextResponse.json({
      ...publicPayload,
      myRank,
      winnerBanner,
    });
  } catch (err) {
    console.error('[Hall of Makers Public API Error]', err);
    return NextResponse.json(
      { error: 'Failed to load Hall of Makers leaderboard.' },
      { status: 500 }
    );
  }
}

