import crypto from 'crypto';
import { NextRequest, NextResponse } from 'next/server';
import { runDailyLeaderboardFinalization } from '@/lib/leaderboard/finalize';

export const dynamic = 'force-dynamic';

function isAuthorizedCron(req: NextRequest): boolean {
  const secret = process.env.CRON_SECRET?.trim();
  if (!secret) return false;

  const authHeader = req.headers.get('authorization') || '';
  const bearer = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  const xSecret = req.headers.get('x-cron-secret')?.trim() || '';
  const provided = bearer || xSecret;
  if (!provided) return false;

  const expectedBuf = Buffer.from(secret, 'utf8');
  const providedBuf = Buffer.from(provided, 'utf8');
  if (expectedBuf.length !== providedBuf.length) return false;
  return crypto.timingSafeEqual(expectedBuf, providedBuf);
}

async function handleCron(req: NextRequest) {
  if (!process.env.CRON_SECRET?.trim()) {
    console.error('[Hall of Makers Cron] CRON_SECRET is not configured.');
    return NextResponse.json({ error: 'CRON_SECRET not configured' }, { status: 500 });
  }

  if (!isAuthorizedCron(req)) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  try {
    const results = await runDailyLeaderboardFinalization('cron:daily');
    return NextResponse.json({ ok: true, results });
  } catch (err) {
    console.error('[Hall of Makers Cron Error]', err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Cron finalization failed' },
      { status: 500 }
    );
  }
}

export async function GET(req: NextRequest) {
  return handleCron(req);
}

export async function POST(req: NextRequest) {
  return handleCron(req);
}

