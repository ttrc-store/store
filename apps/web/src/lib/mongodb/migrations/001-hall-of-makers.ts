import { connectToDatabase } from '../client';
import {
  UserModel,
  OrderModel,
  LeaderboardSettingsModel,
  LeaderboardPrizeModel,
  LeaderboardWinnerModel,
} from '../models';
import { generateUniquePublicCustomerId } from '../public-customer-id';

export interface HallOfMakersMigrationReport {
  dryRun: boolean;
  usersNeedingPublicId: number;
  usersNeedingOptInDefault: number;
  usersBackfilled: number;
  indexesVerified: string[];
  settingsInitialized: boolean;
}

/**
 * Non-destructive, idempotent database migration for the Hall of Makers feature:
 * 1. Backfills `public_customer_id` (`TTRC-XXXXX`) for all users missing one.
 * 2. Backfills `show_on_leaderboard: true` for all users where unset.
 * 3. Ensures indexes on `orders(user_id, status, created_at)`, `users.public_customer_id`,
 *    and `leaderboard_winners(period_start, rank)`.
 * 4. Initializes singleton `leaderboard_settings` (default min_qualifying_amount=0,
 *    return_window_days=7, is_enabled=true) with zero mock data.
 */
export async function runHallOfMakersMigration(options: { dryRun?: boolean } = {}): Promise<HallOfMakersMigrationReport> {
  const dryRun = Boolean(options.dryRun);
  await connectToDatabase();

  const usersMissingId = await UserModel.find({
    $or: [
      { public_customer_id: { $exists: false } },
      { public_customer_id: null },
      { public_customer_id: '' },
    ],
  })
    .select('_id')
    .lean();

  const usersMissingOptIn = await UserModel.countDocuments({
    show_on_leaderboard: { $exists: false },
  });

  let usersBackfilled = 0;
  let settingsInitialized = false;
  const indexesVerified: string[] = [];

  if (!dryRun) {
    for (const user of usersMissingId) {
      const publicId = await generateUniquePublicCustomerId();
      await UserModel.updateOne(
        {
          _id: user._id,
          $or: [
            { public_customer_id: { $exists: false } },
            { public_customer_id: null },
            { public_customer_id: '' },
          ],
        },
        { $set: { public_customer_id: publicId } }
      );
      usersBackfilled++;
    }

    if (usersMissingOptIn > 0) {
      await UserModel.updateMany(
        { show_on_leaderboard: { $exists: false } },
        { $set: { show_on_leaderboard: true } }
      );
    }

    await UserModel.syncIndexes();
    indexesVerified.push('users.public_customer_id (unique sparse)');

    await OrderModel.syncIndexes();
    indexesVerified.push('orders(user_id, status, created_at)');
    indexesVerified.push('orders(payment_status, status, created_at)');

    await LeaderboardSettingsModel.syncIndexes();
    await LeaderboardPrizeModel.syncIndexes();
    await LeaderboardWinnerModel.syncIndexes();
    indexesVerified.push('leaderboard_winners(period_start, rank) (unique)');

    const existingSettings = await LeaderboardSettingsModel.findOne({ key: 'default' }).lean();
    if (!existingSettings) {
      await LeaderboardSettingsModel.create({
        key: 'default',
        period_type: 'monthly',
        min_qualifying_amount: 0,
        return_window_days: 7,
        is_enabled: true,
      });
      settingsInitialized = true;
    }
  } else {
    const existingSettings = await LeaderboardSettingsModel.findOne({ key: 'default' }).lean();
    settingsInitialized = !existingSettings;
  }

  return {
    dryRun,
    usersNeedingPublicId: usersMissingId.length,
    usersNeedingOptInDefault: usersMissingOptIn,
    usersBackfilled,
    indexesVerified,
    settingsInitialized,
  };
}

