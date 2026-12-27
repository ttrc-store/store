import crypto from 'crypto';
import { connectToDatabase } from '@/lib/mongodb/client';
import {
  CouponModel,
  LeaderboardPrizeModel,
  LeaderboardWinnerModel,
  AuditLogModel,
  ILeaderboardPrize,
} from '@/lib/mongodb/models';
import { sendLeaderboardWinnerEmail } from '@/lib/email/resend';
import {
  getHallOfMakersLeaderboard,
  getLeaderboardSettings,
  invalidateLeaderboardCache,
  AdminLeaderboardEntry,
} from './service';
import {
  getCurrentIstMonthBounds,
  getRecentMonthlyPeriods,
  parsePeriodKey,
  MonthlyPeriodBounds,
} from './periods';

export interface FinalizePeriodResult {
  periodKey: string;
  label: string;
  status: 'finalized' | 'already_finalized' | 'return_window_open' | 'no_qualifiers' | 'disabled';
  winnersCreated: number;
  couponsIssued: number;
  emailsSent: number;
}

function generateWinnerCouponCode(periodKey: string, rank: 1 | 2 | 3): string {
  const ym = periodKey.replace('-', '');
  const rand = crypto.randomBytes(2).toString('hex').toUpperCase();
  return `MAKERS${ym}R${rank}${rand}`;
}

/**
 * Idempotently finalizes a monthly leaderboard period:
 * - Waits until `periodEnd + return_window_days` unless `force === true`.
 * - Computes top 3 via `getHallOfMakersLeaderboard`.
 * - Creates single-use user-bound coupons in `CouponModel` for `coupon`/`voucher` prizes.
 * - Inserts `LeaderboardWinnerModel` rows (protected by unique `{ period_start, rank }`).
 * - Sends winner email via Resend (`P1`).
 */
export async function finalizeLeaderboardPeriod(options: {
  periodKey: string;
  force?: boolean;
  actorId?: string;
}): Promise<FinalizePeriodResult> {
  await connectToDatabase();
  const settings = await getLeaderboardSettings();
  const bounds = parsePeriodKey(options.periodKey);
  if (!bounds) {
    throw new Error(`Invalid period key "${options.periodKey}". Expected YYYY-MM.`);
  }

  if (!settings.is_enabled && !options.force) {
    return {
      periodKey: bounds.periodKey,
      label: bounds.label,
      status: 'disabled',
      winnersCreated: 0,
      couponsIssued: 0,
      emailsSent: 0,
    };
  }

  const now = new Date();
  const unlockAtMs =
    bounds.periodEnd.getTime() + settings.return_window_days * 24 * 60 * 60 * 1000;
  if (!options.force && now.getTime() < unlockAtMs) {
    return {
      periodKey: bounds.periodKey,
      label: bounds.label,
      status: 'return_window_open',
      winnersCreated: 0,
      couponsIssued: 0,
      emailsSent: 0,
    };
  }

  // Idempotency guard: already finalized?
  const existingCount = await LeaderboardWinnerModel.countDocuments({
    period_start: bounds.periodStart,
  });
  if (existingCount > 0) {
    return {
      periodKey: bounds.periodKey,
      label: bounds.label,
      status: 'already_finalized',
      winnersCreated: 0,
      couponsIssued: 0,
      emailsSent: 0,
    };
  }

  const top3 = (await getHallOfMakersLeaderboard(bounds.periodStart, bounds.periodEnd, 3, {
    includePii: true,
  })) as AdminLeaderboardEntry[];

  if (top3.length === 0) {
    return {
      periodKey: bounds.periodKey,
      label: bounds.label,
      status: 'no_qualifiers',
      winnersCreated: 0,
      couponsIssued: 0,
      emailsSent: 0,
    };
  }

  const activePrizes = await LeaderboardPrizeModel.find({ active: true })
    .sort({ rank: 1, updated_at: -1 })
    .lean();
  const prizeByRank = new Map<number, ILeaderboardPrize>();
  for (const p of activePrizes) {
    if (!prizeByRank.has(p.rank)) {
      prizeByRank.set(p.rank, p as unknown as ILeaderboardPrize);
    }
  }

  let winnersCreated = 0;
  let couponsIssued = 0;
  let emailsSent = 0;

  for (const entry of top3) {
    const rank = entry.rank as 1 | 2 | 3;
    const prize = prizeByRank.get(rank);

    const prizeSnapshot = prize
      ? {
          prize_type: prize.prize_type,
          discount_mode: prize.discount_mode || 'fixed',
          value: prize.value,
          description: prize.description,
          image_url: prize.image_url,
        }
      : {
          prize_type: 'gift' as const,
          discount_mode: 'fixed' as const,
          value: 0,
          description: `Hall of Makers Rank #${rank} Recognition`,
          image_url: undefined,
        };

    let couponCode: string | null = null;
    let initialStatus: 'pending' | 'issued' = 'pending';

    // Issue unique single-use coupon for coupon / voucher prizes
    if (prize && (prize.prize_type === 'coupon' || prize.prize_type === 'voucher') && prize.value > 0) {
      const code = generateWinnerCouponCode(bounds.periodKey, rank);
      const expiresAt = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000);
      await CouponModel.create({
        code,
        discount_type: prize.discount_mode === 'percentage' ? 'percentage' : 'fixed',
        discount_value: prize.value,
        min_order_value_paise: 0,
        usage_limit: 1,
        per_user_limit: 1,
        assigned_user_id: entry.user_id,
        expires_at: expiresAt,
        is_active: true,
        usage_count: 0,
      });
      couponCode = code;
      initialStatus = 'issued';
      couponsIssued++;
    }

    try {
      const winnerDoc = await LeaderboardWinnerModel.create({
        period_start: bounds.periodStart,
        period_end: bounds.periodEnd,
        user_id: entry.user_id,
        public_customer_id: entry.public_customer_id,
        city: entry.city || 'India',
        rank,
        total_purchase_value: entry.total_purchase_value,
        prize_id: prize ? prize._id.toString() : 'unassigned',
        prize_snapshot: prizeSnapshot,
        coupon_code: couponCode,
        status: initialStatus,
      });
      winnersCreated++;

      if (entry.email) {
        const emailRes = await sendLeaderboardWinnerEmail({
          toEmail: entry.email,
          customerName: entry.full_name,
          publicCustomerId: entry.public_customer_id,
          periodLabel: bounds.label,
          rank,
          totalPurchasePaise: entry.total_purchase_value,
          prizeType: prizeSnapshot.prize_type,
          discountMode: prizeSnapshot.discount_mode,
          prizeValue: prizeSnapshot.value,
          prizeDescription: prizeSnapshot.description,
          couponCode,
        });
        if (emailRes.success) {
          winnerDoc.notification_sent_at = new Date();
          await winnerDoc.save();
          emailsSent++;
        }
      }
    } catch (err: unknown) {
      // Unique index E11000 guard ensures safe idempotency under parallel cron calls
      const errCode =
        typeof err === 'object' && err !== null && 'code' in err
          ? (err as { code?: number }).code
          : undefined;
      if (errCode === 11000) {
        continue;
      }
      throw err;
    }
  }

  await AuditLogModel.create({
    actor_id: options.actorId || 'cron:hall-of-makers',
    action: 'leaderboard.period_finalized',
    entity: 'leaderboard_winner',
    entity_id: bounds.periodKey,
    metadata: {
      periodKey: bounds.periodKey,
      winnersCreated,
      couponsIssued,
      emailsSent,
      forced: Boolean(options.force),
    },
  });

  invalidateLeaderboardCache();

  return {
    periodKey: bounds.periodKey,
    label: bounds.label,
    status: winnersCreated > 0 ? 'finalized' : 'already_finalized',
    winnersCreated,
    couponsIssued,
    emailsSent,
  };
}

/**
 * Daily scheduled runner: scans recent completed months (excluding current open month)
 * and finalizes any period whose return window has elapsed.
 */
export async function runDailyLeaderboardFinalization(actorId: string = 'cron:daily'): Promise<FinalizePeriodResult[]> {
  await connectToDatabase();
  const settings = await getLeaderboardSettings();
  const current: MonthlyPeriodBounds = getCurrentIstMonthBounds();
  if (!settings.is_enabled) {
    return [];
  }

  const recent = getRecentMonthlyPeriods(6).filter((p) => p.periodKey !== current.periodKey);
  const results: FinalizePeriodResult[] = [];
  for (const period of recent) {
    const res = await finalizeLeaderboardPeriod({
      periodKey: period.periodKey,
      force: false,
      actorId,
    });
    results.push(res);
  }
  return results;
}

