'use server';

import { z } from 'zod';
import { revalidatePath } from 'next/cache';
import { connectToDatabase } from '@/lib/mongodb/client';
import {
  UserModel,
  LeaderboardSettingsModel,
  LeaderboardPrizeModel,
  LeaderboardWinnerModel,
  AuditLogModel,
} from '@/lib/mongodb/models';
import { getAuthenticatedUser, requireAdmin, requireAuth } from '@/lib/auth-helpers';
import { ensureUserPublicCustomerId } from '@/lib/mongodb/public-customer-id';
import {
  getHallOfMakersLeaderboard,
  getLeaderboardSettings,
  getCustomerLatestWinnerBanner,
  invalidateLeaderboardCache,
  AdminLeaderboardEntry,
} from '@/lib/leaderboard/service';
import {
  getCurrentIstMonthBounds,
  getPeriodBoundsFromStartDate,
  getRecentMonthlyPeriods,
  parsePeriodKey,
} from '@/lib/leaderboard/periods';
import { finalizeLeaderboardPeriod } from '@/lib/leaderboard/finalize';
import { sendLeaderboardWinnerEmail } from '@/lib/email/resend';

const SettingsSchema = z.object({
  is_enabled: z.boolean(),
  min_qualifying_amount_paise: z.number().int().min(0).max(100000000),
  return_window_days: z.number().int().min(0).max(90),
});

const PrizeSchema = z.object({
  id: z.string().optional(),
  rank: z.union([z.literal(1), z.literal(2), z.literal(3)]),
  prize_type: z.enum(['coupon', 'gift', 'voucher']),
  discount_mode: z.enum(['fixed', 'percentage']).default('fixed'),
  value: z.number().int().min(0).max(100000000),
  description: z.string().trim().min(3, 'Prize description is required').max(300),
  image_url: z.string().trim().max(500).optional().or(z.literal('')),
  active: z.boolean().default(true),
});

// ─── CUSTOMER ACTIONS ────────────────────────────────────────────────────────

export async function toggleLeaderboardVisibilityAction(showOnLeaderboard: boolean) {
  const auth = await requireAuth();
  if ('error' in auth) return { error: auth.error };

  try {
    await connectToDatabase();
    await ensureUserPublicCustomerId(auth.user.id);
    await UserModel.findByIdAndUpdate(auth.user.id, {
      $set: { show_on_leaderboard: Boolean(showOnLeaderboard) },
    });

    await AuditLogModel.create({
      actor_id: auth.user.id,
      action: 'user.leaderboard_visibility_updated',
      entity: 'user',
      entity_id: auth.user.id,
      metadata: { show_on_leaderboard: Boolean(showOnLeaderboard) },
    });

    invalidateLeaderboardCache();
    revalidatePath('/account');
    revalidatePath('/account/privacy');

    return { success: true, show_on_leaderboard: Boolean(showOnLeaderboard) };
  } catch (err) {
    console.error('[toggleLeaderboardVisibilityAction]', err);
    return { error: 'Failed to update leaderboard visibility preference.' };
  }
}

export async function getMyHallOfMakersStatusAction() {
  const auth = await getAuthenticatedUser();
  if ('error' in auth) return { error: auth.error };

  try {
    await connectToDatabase();
    const user = await UserModel.findById(auth.user.id)
      .select('customer_id public_customer_id show_on_leaderboard')
      .lean();
    const publicId =
      user?.customer_id ||
      user?.public_customer_id ||
      (await ensureUserPublicCustomerId(auth.user.id)) ||
      'TTRC-CUS-00000';
    const banner = await getCustomerLatestWinnerBanner(auth.user.id);

    return {
      public_customer_id: publicId,
      show_on_leaderboard: user?.show_on_leaderboard !== false,
      winnerBanner: banner,
    };
  } catch (err) {
    console.error('[getMyHallOfMakersStatusAction]', err);
    return { error: 'Failed to load Hall of Makers status.' };
  }
}

// ─── ADMIN ACTIONS ───────────────────────────────────────────────────────────

export async function getAdminHallOfMakersOverviewAction(periodKey?: string) {
  const auth = await requireAdmin();
  if ('error' in auth) return { error: auth.error };

  try {
    await connectToDatabase();
    const current = getCurrentIstMonthBounds();
    const target = (periodKey ? parsePeriodKey(periodKey) : null) || current;

    const [settings, prizes, liveBoard, winnerDocs] = await Promise.all([
      getLeaderboardSettings(),
      LeaderboardPrizeModel.find().sort({ rank: 1, active: -1, updated_at: -1 }).lean(),
      getHallOfMakersLeaderboard(target.periodStart, target.periodEnd, 10, {
        includePii: true,
      }) as Promise<AdminLeaderboardEntry[]>,
      LeaderboardWinnerModel.find().sort({ period_start: -1, rank: 1 }).lean(),
    ]);

    const winnerUserIds = Array.from(new Set(winnerDocs.map((w) => w.user_id)));
    const winnerUsers =
      winnerUserIds.length > 0
        ? await UserModel.find({ _id: { $in: winnerUserIds } })
            .select('customer_id full_name email phone')
            .lean()
        : [];
    const winnerUserMap = new Map(winnerUsers.map((u) => [u._id.toString(), u]));

    const winners = winnerDocs.map((w) => {
      const u = winnerUserMap.get(w.user_id);
      const b = getPeriodBoundsFromStartDate(new Date(w.period_start));
      return {
        id: w._id.toString(),
        periodKey: b.periodKey,
        periodLabel: b.label,
        rank: w.rank,
        public_customer_id: u?.customer_id || w.public_customer_id,
        full_name: u?.full_name || 'Customer',
        email: u?.email || '',
        phone: u?.phone || '',
        city: w.city || 'India',
        total_purchase_value: w.total_purchase_value,
        prize_type: w.prize_snapshot.prize_type,
        discount_mode: w.prize_snapshot.discount_mode || 'fixed',
        prize_value: w.prize_snapshot.value,
        prize_description: w.prize_snapshot.description,
        coupon_code: w.coupon_code || null,
        status: w.status,
        notification_sent_at: w.notification_sent_at
          ? new Date(w.notification_sent_at).toISOString()
          : null,
        created_at: new Date(w.created_at).toISOString(),
      };
    });

    const recentPeriods = getRecentMonthlyPeriods(12).map((p) => ({
      periodKey: p.periodKey,
      label: p.label,
      isCurrentMonth: p.periodKey === current.periodKey,
      isFinalized: winnerDocs.some(
        (w) => getPeriodBoundsFromStartDate(new Date(w.period_start)).periodKey === p.periodKey
      ),
    }));

    return {
      settings,
      targetPeriod: {
        periodKey: target.periodKey,
        label: target.label,
        isCurrentMonth: target.periodKey === current.periodKey,
      },
      availablePeriods: recentPeriods,
      prizes: prizes.map((p) => ({
        id: p._id.toString(),
        rank: p.rank,
        prize_type: p.prize_type,
        discount_mode: p.discount_mode || 'fixed',
        value: p.value,
        description: p.description,
        image_url: p.image_url || '',
        active: p.active,
      })),
      liveBoard,
      winners,
    };
  } catch (err) {
    console.error('[getAdminHallOfMakersOverviewAction]', err);
    return { error: 'Failed to load Hall of Makers admin data.' };
  }
}

export async function updateLeaderboardSettingsAction(input: z.infer<typeof SettingsSchema>) {
  const auth = await requireAdmin();
  if ('error' in auth) return { error: auth.error };

  const parsed = SettingsSchema.safeParse(input);
  if (!parsed.success) {
    return { error: parsed.error.errors[0].message };
  }

  try {
    await connectToDatabase();
    await LeaderboardSettingsModel.findOneAndUpdate(
      { key: 'default' },
      {
        $set: {
          key: 'default',
          period_type: 'monthly',
          is_enabled: parsed.data.is_enabled,
          min_qualifying_amount: parsed.data.min_qualifying_amount_paise,
          return_window_days: parsed.data.return_window_days,
        },
      },
      { upsert: true, new: true }
    );

    await AuditLogModel.create({
      actor_id: auth.user.id,
      action: 'leaderboard.settings_updated',
      entity: 'leaderboard_settings',
      entity_id: 'default',
      metadata: parsed.data,
    });

    invalidateLeaderboardCache();
    revalidatePath('/admin/hall-of-makers');
    return { success: true };
  } catch (err) {
    console.error('[updateLeaderboardSettingsAction]', err);
    return { error: 'Failed to save Hall of Makers settings.' };
  }
}

export async function upsertLeaderboardPrizeAction(input: z.infer<typeof PrizeSchema>) {
  const auth = await requireAdmin();
  if ('error' in auth) return { error: auth.error };

  const parsed = PrizeSchema.safeParse(input);
  if (!parsed.success) {
    return { error: parsed.error.errors[0].message };
  }

  const data = parsed.data;
  if (data.discount_mode === 'percentage' && (data.value < 1 || data.value > 100)) {
    return { error: 'Percentage prize value must be between 1 and 100.' };
  }

  try {
    await connectToDatabase();

    // Ensure at most one active prize per rank so public display stays unambiguous
    if (data.active) {
      await LeaderboardPrizeModel.updateMany(
        { rank: data.rank, ...(data.id ? { _id: { $ne: data.id } } : {}) },
        { $set: { active: false } }
      );
    }

    if (data.id) {
      await LeaderboardPrizeModel.findByIdAndUpdate(data.id, {
        $set: {
          rank: data.rank,
          prize_type: data.prize_type,
          discount_mode: data.discount_mode,
          value: data.value,
          description: data.description,
          image_url: data.image_url || undefined,
          active: data.active,
        },
      });
    } else {
      await LeaderboardPrizeModel.create({
        rank: data.rank,
        prize_type: data.prize_type,
        discount_mode: data.discount_mode,
        value: data.value,
        description: data.description,
        image_url: data.image_url || undefined,
        active: data.active,
      });
    }

    await AuditLogModel.create({
      actor_id: auth.user.id,
      action: 'leaderboard.prize_saved',
      entity: 'leaderboard_prize',
      entity_id: data.id || `rank-${data.rank}`,
      metadata: data,
    });

    invalidateLeaderboardCache();
    revalidatePath('/admin/hall-of-makers');
    return { success: true };
  } catch (err) {
    console.error('[upsertLeaderboardPrizeAction]', err);
    return { error: 'Failed to save leaderboard prize.' };
  }
}

export async function toggleLeaderboardPrizeAction(prizeId: string, active: boolean) {
  const auth = await requireAdmin();
  if ('error' in auth) return { error: auth.error };

  try {
    await connectToDatabase();
    const prize = await LeaderboardPrizeModel.findById(prizeId);
    if (!prize) return { error: 'Prize not found.' };

    if (active) {
      await LeaderboardPrizeModel.updateMany(
        { rank: prize.rank, _id: { $ne: prizeId } },
        { $set: { active: false } }
      );
    }

    prize.active = active;
    await prize.save();

    invalidateLeaderboardCache();
    revalidatePath('/admin/hall-of-makers');
    return { success: true };
  } catch (err) {
    console.error('[toggleLeaderboardPrizeAction]', err);
    return { error: 'Failed to update prize status.' };
  }
}

export async function markWinnerGiftDispatchedAction(winnerId: string) {
  const auth = await requireAdmin();
  if ('error' in auth) return { error: auth.error };

  try {
    await connectToDatabase();
    const winner = await LeaderboardWinnerModel.findByIdAndUpdate(
      winnerId,
      { $set: { status: 'dispatched' } },
      { new: true }
    );
    if (!winner) return { error: 'Winner record not found.' };

    await AuditLogModel.create({
      actor_id: auth.user.id,
      action: 'leaderboard.winner_dispatched',
      entity: 'leaderboard_winner',
      entity_id: winnerId,
      metadata: { public_customer_id: winner.public_customer_id, rank: winner.rank },
    });

    invalidateLeaderboardCache();
    revalidatePath('/admin/hall-of-makers');
    return { success: true };
  } catch (err) {
    console.error('[markWinnerGiftDispatchedAction]', err);
    return { error: 'Failed to mark gift as dispatched.' };
  }
}

export async function resendWinnerNotificationAction(winnerId: string) {
  const auth = await requireAdmin();
  if ('error' in auth) return { error: auth.error };

  try {
    await connectToDatabase();
    const winner = await LeaderboardWinnerModel.findById(winnerId);
    if (!winner) return { error: 'Winner record not found.' };

    const user = await UserModel.findById(winner.user_id)
      .select('email full_name')
      .lean();
    if (!user?.email) {
      return { error: 'Winner does not have a valid email address.' };
    }

    const bounds = getPeriodBoundsFromStartDate(new Date(winner.period_start));
    const res = await sendLeaderboardWinnerEmail({
      toEmail: user.email,
      customerName: user.full_name || 'Maker',
      publicCustomerId: winner.public_customer_id,
      periodLabel: bounds.label,
      rank: winner.rank,
      totalPurchasePaise: winner.total_purchase_value,
      prizeType: winner.prize_snapshot.prize_type,
      discountMode: winner.prize_snapshot.discount_mode || 'fixed',
      prizeValue: winner.prize_snapshot.value,
      prizeDescription: winner.prize_snapshot.description,
      couponCode: winner.coupon_code || null,
    });

    if (!res.success) {
      return { error: res.error || 'Email delivery failed.' };
    }

    winner.notification_sent_at = new Date();
    await winner.save();

    await AuditLogModel.create({
      actor_id: auth.user.id,
      action: 'leaderboard.winner_notification_resent',
      entity: 'leaderboard_winner',
      entity_id: winnerId,
      metadata: { email: user.email, rank: winner.rank },
    });

    revalidatePath('/admin/hall-of-makers');
    return { success: true };
  } catch (err) {
    console.error('[resendWinnerNotificationAction]', err);
    return { error: 'Failed to resend winner email notification.' };
  }
}

export async function manualFinalizePeriodAction(periodKey: string, force: boolean = false) {
  const auth = await requireAdmin();
  if ('error' in auth) return { error: auth.error };

  try {
    const result = await finalizeLeaderboardPeriod({
      periodKey,
      force,
      actorId: auth.user.id,
    });
    revalidatePath('/admin/hall-of-makers');
    return { success: true, result };
  } catch (err) {
    console.error('[manualFinalizePeriodAction]', err);
    return {
      error: err instanceof Error ? err.message : 'Failed to finalize period.',
    };
  }
}

