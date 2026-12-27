import * as React from 'react';
import type { Metadata } from 'next';
import { getAuthenticatedUser } from '@/lib/auth-helpers';
import {
  getCustomerLatestWinnerBanner,
  getCustomerRankSummary,
  getPublicHallOfMakersPayload,
} from '@/lib/leaderboard/service';
import { getCurrentIstMonthBounds } from '@/lib/leaderboard/periods';
import { HallOfMakersClient } from '@/components/leaderboard/hall-of-makers-client';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Hall of Makers — Monthly Robotics & Electronics Leaderboard | TTRC Store',
  description:
    'Explore TTRC Store Hall of Makers: monthly rankings of top robotics and electronics builders across India, prizes, and verified order standings.',
};

export default async function HallOfMakersPage() {
  const payload = await getPublicHallOfMakersPayload();
  const auth = await getAuthenticatedUser();
  const isAuthenticated = !('error' in auth);

  let myRank = null;
  let winnerBanner = null;

  if (isAuthenticated) {
    const bounds = getCurrentIstMonthBounds();
    [myRank, winnerBanner] = await Promise.all([
      getCustomerRankSummary(auth.user.id, bounds.periodStart, bounds.periodEnd),
      getCustomerLatestWinnerBanner(auth.user.id),
    ]);
  }

  return (
    <HallOfMakersClient
      initialPayload={payload}
      initialMyRank={myRank}
      initialWinnerBanner={winnerBanner}
      isAuthenticated={isAuthenticated}
    />
  );
}

