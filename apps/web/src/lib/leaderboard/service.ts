import { connectToDatabase } from '@/lib/mongodb/client';
import {
  OrderModel,
  UserModel,
  LeaderboardSettingsModel,
  LeaderboardPrizeModel,
  LeaderboardWinnerModel,
  IUserAddress,
} from '@/lib/mongodb/models';
import { ensureUserPublicCustomerId } from '@/lib/mongodb/public-customer-id';
import {
  getCurrentIstMonthBounds,
  getPeriodBoundsFromStartDate,
  getRecentMonthlyPeriods,
  parsePeriodKey,
  MonthlyPeriodBounds,
} from './periods';
import { revalidatePath } from 'next/cache';

export interface LeaderboardSettingsDTO {
  period_type: 'monthly';
  min_qualifying_amount: number; // integer paise
  return_window_days: number;
  is_enabled: boolean;
}

export interface PublicLeaderboardEntry {
  rank: number;
  public_customer_id: string;
  city: string;
  total_purchase_value: number; // integer paise
}

export interface AdminLeaderboardEntry extends PublicLeaderboardEntry {
  user_id: string;
  customer_id?: string;
  full_name: string;
  email: string;
  phone: string;
  reached_at: string;
}

export interface PublicPrizeDTO {
  id: string;
  rank: 1 | 2 | 3;
  prize_type: 'coupon' | 'gift' | 'voucher';
  discount_mode: 'fixed' | 'percentage';
  value: number;
  description: string;
  image_url?: string;
}

export interface PublicPastWinnerEntry {
  rank: 1 | 2 | 3;
  public_customer_id: string;
  city: string;
  total_purchase_value: number;
  prize: {
    prize_type: 'coupon' | 'gift' | 'voucher';
    discount_mode: 'fixed' | 'percentage';
    value: number;
    description: string;
    image_url?: string;
  };
  status: string;
}

export interface CustomerRankSummary {
  public_customer_id: string;
  show_on_leaderboard: boolean;
  rank: number | null;
  total_purchase_value: number;
  gap_to_next_rank: number | null; // integer paise
  next_rank: number | null;
}

export interface WinnerBannerData {
  id: string;
  period_label: string;
  rank: 1 | 2 | 3;
  prize_type: 'coupon' | 'gift' | 'voucher';
  discount_mode: 'fixed' | 'percentage';
  value: number;
  description: string;
  coupon_code?: string | null;
  status: 'pending' | 'issued' | 'claimed' | 'dispatched';
}

export interface PublicHallOfMakersPayload {
  settings: LeaderboardSettingsDTO;
  activePeriod: {
    periodKey: string;
    label: string;
    periodStart: string;
    periodEnd: string;
    isFinalized: boolean;
    isCurrentMonth: boolean;
  };
  availablePeriods: Array<{
    periodKey: string;
    label: string;
    isFinalized: boolean;
    isCurrentMonth: boolean;
  }>;
  entries: PublicLeaderboardEntry[];
  pastWinners: PublicPastWinnerEntry[];
  prizes: PublicPrizeDTO[];
  cachedAt: string;
}

// 5-minute in-memory TTL cache for public leaderboard reads in production (always fresh in local dev)
const LEADERBOARD_CACHE_TTL_MS =
  process.env.NODE_ENV === 'production' ? 5 * 60 * 1000 : 0;
const publicCache = new Map<string, { expiresAt: number; payload: PublicHallOfMakersPayload }>();

export function invalidateLeaderboardCache(): void {
  publicCache.clear();
  try {
    revalidatePath('/hall-of-makers');
    revalidatePath('/');
  } catch {
    // Safe no-op outside Next.js request context (e.g. unit tests / scripts)
  }
}

export async function getLeaderboardSettings(): Promise<LeaderboardSettingsDTO> {
  await connectToDatabase();
  const doc = await LeaderboardSettingsModel.findOne({ key: 'default' }).lean();
  if (!doc) {
    return {
      period_type: 'monthly',
      min_qualifying_amount: 0,
      return_window_days: 7,
      is_enabled: true,
    };
  }
  return {
    period_type: 'monthly',
    min_qualifying_amount: Math.max(0, Number(doc.min_qualifying_amount || 0)),
    return_window_days: Math.max(0, Number(doc.return_window_days ?? 7)),
    is_enabled: doc.is_enabled !== false,
  };
}

function resolveUserCity(
  addresses?: IUserAddress[],
  fallbackOrderCity?: string | null
): string {
  const list = Array.isArray(addresses) ? addresses : [];
  const defaultAddr = list.find((a) => a.isDefault) || list[0];
  const candidate = defaultAddr?.city?.trim() || fallbackOrderCity?.trim() || '';
  if (!candidate || candidate.toLowerCase() === 'india') {
    return 'India';
  }
  return candidate;
}

/**
 * Core server-side MongoDB aggregation (`hall_of_makers_leaderboard` equivalent):
 * - Counts paid orders (`payment_status: 'paid'`) excluding `pending`, `cancelled`, `returned`, `refunded`.
 * - Subtracts any `refunded_amount_paise` recorded on an order.
 * - Excludes users where `show_on_leaderboard === false`.
 * - Enforces `leaderboard_settings.min_qualifying_amount`.
 * - Tie-breaks by earliest `reached_at` (the customer who reached the total first ranks higher).
 * - Never returns PII unless `includePii === true` (strictly admin-only).
 */
export async function getHallOfMakersLeaderboard(
  periodStart: Date,
  periodEnd: Date,
  limit: number = 10,
  options: { includePii?: boolean; ignoreMinQualifying?: boolean } = {}
): Promise<Array<PublicLeaderboardEntry | AdminLeaderboardEntry>> {
  await connectToDatabase();
  const settings = await getLeaderboardSettings();
  const minAmount = options.ignoreMinQualifying
    ? 1
    : Math.max(1, settings.min_qualifying_amount || 0);

  // Aggregate net paid order spend in MongoDB
  const aggregated: Array<{
    _id: string;
    total_purchase_value: number;
    reached_at: Date;
    last_order_city?: string;
  }> = await OrderModel.aggregate([
    {
      $match: {
        user_id: { $exists: true, $nin: [null, ''] },
        created_at: { $gte: periodStart, $lte: periodEnd },
        payment_status: 'paid',
        status: { $in: ['processing', 'shipped', 'delivered', 'return_requested'] },
        leaderboard_eligible: { $ne: false },
      },
    },
    {
      $project: {
        user_id: 1,
        created_at: 1,
        city: '$shipping_address.city',
        net_amount: {
          $max: [
            0,
            {
              $subtract: ['$total', { $ifNull: ['$refunded_amount_paise', 0] }],
            },
          ],
        },
      },
    },
    { $sort: { created_at: 1 } },
    {
      $group: {
        _id: '$user_id',
        total_purchase_value: { $sum: '$net_amount' },
        reached_at: { $max: '$created_at' },
        last_order_city: { $last: '$city' },
      },
    },
    {
      $match: {
        total_purchase_value: { $gte: minAmount },
      },
    },
    {
      $sort: {
        total_purchase_value: -1,
        reached_at: 1,
      },
    },
  ]);

  if (aggregated.length === 0) {
    return [];
  }

  const userIds = aggregated.map((row) => String(row._id));
  const users = await UserModel.find({ _id: { $in: userIds } })
    .select('customer_id public_customer_id show_on_leaderboard role full_name email phone addresses')
    .lean();

  const userMap = new Map(users.map((u) => [u._id.toString(), u]));

  const results: Array<PublicLeaderboardEntry | AdminLeaderboardEntry> = [];
  for (const row of aggregated) {
    if (results.length >= limit) break;
    const uid = String(row._id);
    const userDoc = userMap.get(uid);
    if (!userDoc) continue;
    if (userDoc.role === 'admin' || userDoc.role === 'staff') continue;
    if (userDoc.show_on_leaderboard === false) continue;

    const publicId =
      userDoc.customer_id ||
      userDoc.public_customer_id ||
      (await ensureUserPublicCustomerId(uid)) ||
      'TTRC-CUS-00000';
    const city = resolveUserCity(userDoc.addresses as IUserAddress[] | undefined, row.last_order_city);

    const rank = results.length + 1;
    if (options.includePii) {
      results.push({
        rank,
        public_customer_id: publicId,
        customer_id: userDoc.customer_id || undefined,
        city,
        total_purchase_value: row.total_purchase_value,
        user_id: uid,
        full_name: userDoc.full_name || 'Customer',
        email: userDoc.email || '',
        phone: userDoc.phone || '',
        reached_at: new Date(row.reached_at).toISOString(),
      });
    } else {
      results.push({
        rank,
        public_customer_id: publicId,
        city,
        total_purchase_value: row.total_purchase_value,
      });
    }
  }

  return results;
}

/**
 * Returns the logged-in customer's own rank, spend total, opt-in flag, and gap to the next rank.
 */
export async function getCustomerRankSummary(
  userId: string,
  periodStart: Date,
  periodEnd: Date
): Promise<CustomerRankSummary | null> {
  await connectToDatabase();
  const user = await UserModel.findById(userId)
    .select('customer_id public_customer_id show_on_leaderboard')
    .lean();
  if (!user) return null;

  const publicId =
    user.customer_id ||
    user.public_customer_id ||
    (await ensureUserPublicCustomerId(userId)) ||
    'TTRC-CUS-00000';
  const showOnLeaderboard = user.show_on_leaderboard !== false;

  // Compute full ranked board for accurate personal rank and gap calculation
  const fullBoard = await getHallOfMakersLeaderboard(periodStart, periodEnd, 1000, {
    includePii: true,
    ignoreMinQualifying: false,
  });

  if (showOnLeaderboard) {
    const idx = (fullBoard as AdminLeaderboardEntry[]).findIndex((e) => e.user_id === userId);
    if (idx !== -1) {
      const own = fullBoard[idx];
      const above = idx > 0 ? fullBoard[idx - 1] : null;
      return {
        public_customer_id: publicId,
        show_on_leaderboard: true,
        rank: own.rank,
        total_purchase_value: own.total_purchase_value,
        gap_to_next_rank: above ? Math.max(0, above.total_purchase_value - own.total_purchase_value) : null,
        next_rank: above ? above.rank : null,
      };
    }
  }

  // User is either opted out, below minimum qualifying amount, or has ₹0 spend this period
  const ownAgg = await OrderModel.aggregate([
    {
      $match: {
        user_id: userId,
        created_at: { $gte: periodStart, $lte: periodEnd },
        payment_status: 'paid',
        status: { $in: ['processing', 'shipped', 'delivered', 'return_requested'] },
        leaderboard_eligible: { $ne: false },
      },
    },
    {
      $group: {
        _id: '$user_id',
        total: {
          $sum: {
            $max: [0, { $subtract: ['$total', { $ifNull: ['$refunded_amount_paise', 0] }] }],
          },
        },
      },
    },
  ]);

  const ownTotal = ownAgg[0]?.total || 0;
  const settings = await getLeaderboardSettings();

  let gap: number | null = null;
  let nextRank: number | null = null;
  if (showOnLeaderboard) {
    if (fullBoard.length === 0) {
      gap = settings.min_qualifying_amount > ownTotal ? settings.min_qualifying_amount - ownTotal : 100;
      nextRank = 1;
    } else {
      const target = fullBoard[fullBoard.length - 1];
      const threshold = Math.max(target.total_purchase_value, settings.min_qualifying_amount || 0);
      gap = Math.max(0, threshold - ownTotal);
      nextRank = target.rank;
    }
  }

  return {
    public_customer_id: publicId,
    show_on_leaderboard: showOnLeaderboard,
    rank: null,
    total_purchase_value: ownTotal,
    gap_to_next_rank: gap,
    next_rank: nextRank,
  };
}

/**
 * Returns the latest active winner banner for a logged-in customer (most recent win).
 */
export async function getCustomerLatestWinnerBanner(userId: string): Promise<WinnerBannerData | null> {
  await connectToDatabase();
  const latestWin = await LeaderboardWinnerModel.findOne({ user_id: userId })
    .sort({ period_start: -1 })
    .lean();

  if (!latestWin) return null;
  const bounds = getPeriodBoundsFromStartDate(new Date(latestWin.period_start));

  return {
    id: latestWin._id.toString(),
    period_label: bounds.label,
    rank: latestWin.rank,
    prize_type: latestWin.prize_snapshot.prize_type,
    discount_mode: latestWin.prize_snapshot.discount_mode || 'fixed',
    value: latestWin.prize_snapshot.value,
    description: latestWin.prize_snapshot.description,
    coupon_code: latestWin.coupon_code || null,
    status: latestWin.status,
  };
}

/**
 * Cached public payload for `/hall-of-makers` and homepage `Top Makers` strip.
 * Strictly strips all customer PII (`user_id`, `full_name`, `email`, `phone`, `coupon_code`).
 */
export async function getPublicHallOfMakersPayload(
  requestedPeriodKey?: string
): Promise<PublicHallOfMakersPayload> {
  const currentBounds = getCurrentIstMonthBounds();
  const targetBounds: MonthlyPeriodBounds =
    (requestedPeriodKey ? parsePeriodKey(requestedPeriodKey) : null) || currentBounds;

  const cacheKey = targetBounds.periodKey;
  const cached = publicCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.payload;
  }

  await connectToDatabase();
  const [settings, activePrizes, distinctWinnerStarts] = await Promise.all([
    getLeaderboardSettings(),
    LeaderboardPrizeModel.find({ active: true }).sort({ rank: 1, updated_at: -1 }).lean(),
    LeaderboardWinnerModel.distinct('period_start'),
  ]);

  // Keep only the top active prize per rank (1, 2, 3)
  const prizeByRank = new Map<number, PublicPrizeDTO>();
  for (const p of activePrizes) {
    if (!prizeByRank.has(p.rank)) {
      prizeByRank.set(p.rank, {
        id: p._id.toString(),
        rank: p.rank,
        prize_type: p.prize_type,
        discount_mode: p.discount_mode || 'fixed',
        value: p.value,
        description: p.description,
        image_url: p.image_url || undefined,
      });
    }
  }
  const prizes = Array.from(prizeByRank.values()).sort((a, b) => a.rank - b.rank);

  const finalizedKeys = new Set(
    (distinctWinnerStarts as Date[]).map((d) => getPeriodBoundsFromStartDate(new Date(d)).periodKey)
  );

  // Build period selector list: current month + past 5 months + any older finalized periods
  const recentList = getRecentMonthlyPeriods(6);
  const periodMap = new Map<string, { periodKey: string; label: string; isFinalized: boolean; isCurrentMonth: boolean }>();
  for (const b of recentList) {
    periodMap.set(b.periodKey, {
      periodKey: b.periodKey,
      label: b.label,
      isFinalized: finalizedKeys.has(b.periodKey),
      isCurrentMonth: b.periodKey === currentBounds.periodKey,
    });
  }
  for (const d of distinctWinnerStarts as Date[]) {
    const b = getPeriodBoundsFromStartDate(new Date(d));
    if (!periodMap.has(b.periodKey)) {
      periodMap.set(b.periodKey, {
        periodKey: b.periodKey,
        label: b.label,
        isFinalized: true,
        isCurrentMonth: b.periodKey === currentBounds.periodKey,
      });
    }
  }
  const availablePeriods = Array.from(periodMap.values()).sort((a, b) =>
    b.periodKey.localeCompare(a.periodKey)
  );

  const isTargetCurrent = targetBounds.periodKey === currentBounds.periodKey;
  const isFinalized = finalizedKeys.has(targetBounds.periodKey);

  let entries: PublicLeaderboardEntry[] = [];
  let pastWinners: PublicPastWinnerEntry[] = [];

  if (!settings.is_enabled) {
    entries = [];
    pastWinners = [];
  } else if (isFinalized && !isTargetCurrent) {
    // Load immutable finalized winners for past periods (never altered by later refunds)
    const winners = await LeaderboardWinnerModel.find({
      period_start: targetBounds.periodStart,
    })
      .sort({ rank: 1 })
      .lean();

    pastWinners = winners.map((w) => ({
      rank: w.rank,
      public_customer_id: w.public_customer_id,
      city: w.city || 'India',
      total_purchase_value: w.total_purchase_value,
      prize: {
        prize_type: w.prize_snapshot.prize_type,
        discount_mode: w.prize_snapshot.discount_mode || 'fixed',
        value: w.prize_snapshot.value,
        description: w.prize_snapshot.description,
        image_url: w.prize_snapshot.image_url,
      },
      status: w.status,
    }));

    entries = pastWinners.map((w) => ({
      rank: w.rank,
      public_customer_id: w.public_customer_id,
      city: w.city,
      total_purchase_value: w.total_purchase_value,
    }));
  } else {
    entries = (await getHallOfMakersLeaderboard(
      targetBounds.periodStart,
      targetBounds.periodEnd,
      10,
      { includePii: false }
    )) as PublicLeaderboardEntry[];
  }

  const payload: PublicHallOfMakersPayload = {
    settings,
    activePeriod: {
      periodKey: targetBounds.periodKey,
      label: targetBounds.label,
      periodStart: targetBounds.periodStart.toISOString(),
      periodEnd: targetBounds.periodEnd.toISOString(),
      isFinalized,
      isCurrentMonth: isTargetCurrent,
    },
    availablePeriods,
    entries,
    pastWinners,
    prizes,
    cachedAt: new Date().toISOString(),
  };

  publicCache.set(cacheKey, {
    expiresAt: Date.now() + LEADERBOARD_CACHE_TTL_MS,
    payload,
  });

  return payload;
}

