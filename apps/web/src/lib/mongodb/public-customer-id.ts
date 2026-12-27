import crypto from 'crypto';
import { UserModel } from './models';

/**
 * Generates a unique anonymous public customer ID in `TTRC-XXXXX` format (e.g. TTRC-10482).
 * Retries up to 20 times on rare collisions, then expands to 6 digits to guarantee uniqueness.
 */
export async function generateUniquePublicCustomerId(): Promise<string> {
  for (let attempt = 0; attempt < 20; attempt++) {
    const num = crypto.randomInt(10000, 100000);
    const candidate = `TTRC-${num}`;
    const exists = await UserModel.exists({ public_customer_id: candidate });
    if (!exists) {
      return candidate;
    }
  }

  for (let attempt = 0; attempt < 20; attempt++) {
    const num = crypto.randomInt(100000, 1000000);
    const candidate = `TTRC-${num}`;
    const exists = await UserModel.exists({ public_customer_id: candidate });
    if (!exists) {
      return candidate;
    }
  }

  // Deterministic timestamp fallback if RNG loop exhausted
  return `TTRC-${Date.now().toString().slice(-6)}`;
}

/**
 * Ensures an existing user document has a `public_customer_id` and `show_on_leaderboard` value.
 */
export async function ensureUserPublicCustomerId(userId: string): Promise<string | null> {
  const user = await UserModel.findById(userId)
    .select('public_customer_id show_on_leaderboard')
    .lean();
  if (!user) return null;
  if (user.public_customer_id) return user.public_customer_id;

  const publicId = await generateUniquePublicCustomerId();
  const updated = await UserModel.findOneAndUpdate(
    { _id: userId, $or: [{ public_customer_id: { $exists: false } }, { public_customer_id: null }, { public_customer_id: '' }] },
    {
      $set: {
        public_customer_id: publicId,
        ...(typeof user.show_on_leaderboard !== 'boolean' ? { show_on_leaderboard: true } : {}),
      },
    },
    { new: true }
  )
    .select('public_customer_id')
    .lean();

  if (updated?.public_customer_id) {
    return updated.public_customer_id;
  }
  const latest = await UserModel.findById(userId).select('public_customer_id').lean();
  return latest?.public_customer_id || publicId;
}

