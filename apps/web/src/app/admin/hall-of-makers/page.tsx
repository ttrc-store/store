import * as React from 'react';
import { redirect } from 'next/navigation';
import { requireAdmin } from '@/lib/auth-helpers';
import { getAdminHallOfMakersOverviewAction } from '@/actions/leaderboard';
import { AdminHallOfMakersClient } from './_components/admin-hall-of-makers-client';

export const dynamic = 'force-dynamic';

export default async function AdminHallOfMakersPage() {
  const auth = await requireAdmin();
  if ('error' in auth) {
    redirect('/login?redirectTo=/admin/hall-of-makers');
  }

  const overview = await getAdminHallOfMakersOverviewAction();
  if ('error' in overview && typeof overview.error === 'string') {
    return (
      <div className="p-6 rounded-2xl bg-red-50 border border-red-200 text-red-700 text-sm font-semibold">
        {overview.error}
      </div>
    );
  }
  if (!overview.settings) {
    return null;
  }

  return <AdminHallOfMakersClient initialData={overview} />;
}

