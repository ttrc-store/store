import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { NextRequest } from 'next/server';
import {
  getPeriodBoundsForMonth,
  parsePeriodKey,
  getCurrentIstMonthBounds,
} from '@/lib/leaderboard/periods';

const mockAggregate = vi.fn();
const mockUserFind = vi.fn();
const mockUserFindById = vi.fn();
const mockSettingsFindOne = vi.fn();
const mockPrizeFind = vi.fn();
const mockWinnerFind = vi.fn();
const mockWinnerFindOne = vi.fn();
const mockWinnerDistinct = vi.fn();
const mockWinnerCount = vi.fn();
const mockWinnerCreate = vi.fn();
const mockCouponCreate = vi.fn();
const mockCouponFindOne = vi.fn();
const mockAuditCreate = vi.fn().mockResolvedValue({});
const mockSendWinnerEmail = vi.fn().mockResolvedValue({ success: true, messageId: 'msg_1' });
const mockGetAuthUser = vi.fn();
const mockRequireAdmin = vi.fn();

vi.mock('@/lib/mongodb/client', () => ({
  connectToDatabase: vi.fn().mockResolvedValue({}),
}));

vi.mock('@/lib/auth-helpers', () => ({
  getAuthenticatedUser: (...args: unknown[]) => mockGetAuthUser(...args),
  requireAuth: vi.fn().mockResolvedValue({ error: 'Authentication required', status: 401 }),
  requireAdmin: (...args: unknown[]) => mockRequireAdmin(...args),
}));

vi.mock('@/lib/security/rate-limiter', () => ({
  checkRateLimit: vi.fn().mockResolvedValue({ success: true }),
}));

vi.mock('@/lib/email/resend', () => ({
  sendLeaderboardWinnerEmail: (...args: unknown[]) => mockSendWinnerEmail(...args),
}));

vi.mock('@/lib/mongodb/public-customer-id', () => ({
  ensureUserPublicCustomerId: vi.fn().mockResolvedValue('TTRC-10482'),
  generateUniquePublicCustomerId: vi.fn().mockResolvedValue('TTRC-10482'),
}));

vi.mock('@/lib/mongodb/models', () => ({
  OrderModel: {
    aggregate: (...args: unknown[]) => mockAggregate(...args),
  },
  UserModel: {
    find: (...args: unknown[]) => mockUserFind(...args),
    findById: (...args: unknown[]) => mockUserFindById(...args),
  },
  LeaderboardSettingsModel: {
    findOne: (...args: unknown[]) => mockSettingsFindOne(...args),
  },
  LeaderboardPrizeModel: {
    find: (...args: unknown[]) => mockPrizeFind(...args),
  },
  LeaderboardWinnerModel: {
    find: (...args: unknown[]) => mockWinnerFind(...args),
    findOne: (...args: unknown[]) => mockWinnerFindOne(...args),
    distinct: (...args: unknown[]) => mockWinnerDistinct(...args),
    countDocuments: (...args: unknown[]) => mockWinnerCount(...args),
    create: (...args: unknown[]) => mockWinnerCreate(...args),
  },
  CouponModel: {
    create: (...args: unknown[]) => mockCouponCreate(...args),
    findOne: (...args: unknown[]) => mockCouponFindOne(...args),
  },
  AuditLogModel: {
    create: (...args: unknown[]) => mockAuditCreate(...args),
  },
  ProductModel: {},
  CheckoutSessionModel: {},
}));

describe('Hall of Makers Leaderboard System', () => {
  const ORIGINAL_ENV = { ...process.env };

  beforeEach(() => {
    vi.clearAllMocks();
    mockSettingsFindOne.mockReturnValue({
      lean: vi.fn().mockResolvedValue({
        key: 'default',
        period_type: 'monthly',
        min_qualifying_amount: 0,
        return_window_days: 7,
        is_enabled: true,
      }),
    });
    mockPrizeFind.mockReturnValue({
      sort: vi.fn().mockReturnValue({
        lean: vi.fn().mockResolvedValue([]),
      }),
    });
    mockWinnerDistinct.mockResolvedValue([]);
    mockWinnerFindOne.mockReturnValue({
      sort: vi.fn().mockReturnValue({
        lean: vi.fn().mockResolvedValue(null),
      }),
    });
    mockGetAuthUser.mockResolvedValue({ error: 'Not signed in', status: 401 });
    mockRequireAdmin.mockResolvedValue({ error: 'Forbidden', status: 403 });
  });

  afterEach(() => {
    process.env = { ...ORIGINAL_ENV };
  });

  it('computes canonical IST monthly bounds cleanly', () => {
    const bounds = getPeriodBoundsForMonth(2026, 12);
    expect(bounds.periodKey).toBe('2026-12');
    expect(bounds.label).toBe('December 2026');
    // Dec 1 00:00:00 IST == Nov 30 18:30:00 UTC
    expect(bounds.periodStart.toISOString()).toBe('2026-11-30T18:30:00.000Z');
    expect(parsePeriodKey('2026-12')?.label).toBe('December 2026');
    expect(parsePeriodKey('invalid')).toBeNull();
    expect(getCurrentIstMonthBounds(new Date('2026-12-12T04:00:00.000Z')).periodKey).toBe('2026-12');
  });

  it('public API strips PII, excludes opted-out makers, and returns clean anonymous entries', async () => {
    const { invalidateLeaderboardCache } = await import('@/lib/leaderboard/service');
    invalidateLeaderboardCache();

    mockAggregate.mockResolvedValue([
      {
        _id: 'u1',
        total_purchase_value: 250000,
        reached_at: new Date('2026-12-05T10:00:00Z'),
        last_order_city: 'Chennai',
      },
      {
        _id: 'u_opted_out',
        total_purchase_value: 500000,
        reached_at: new Date('2026-12-02T10:00:00Z'),
        last_order_city: 'Madurai',
      },
      {
        _id: 'u2',
        total_purchase_value: 150000,
        reached_at: new Date('2026-12-08T10:00:00Z'),
        last_order_city: '',
      },
    ]);

    mockUserFind.mockReturnValue({
      select: vi.fn().mockReturnValue({
        lean: vi.fn().mockResolvedValue([
          {
            _id: 'u1',
            public_customer_id: 'TTRC-10482',
            show_on_leaderboard: true,
            full_name: 'Secret Name 1',
            email: 'secret1@example.com',
            phone: '9999999999',
            addresses: [{ city: 'Coimbatore', isDefault: true }],
          },
          {
            _id: 'u_opted_out',
            public_customer_id: 'TTRC-22222',
            show_on_leaderboard: false,
            full_name: 'Opted Out User',
            email: 'out@example.com',
            addresses: [{ city: 'Madurai', isDefault: true }],
          },
          {
            _id: 'u2',
            public_customer_id: 'TTRC-30911',
            show_on_leaderboard: true,
            full_name: 'Secret Name 2',
            email: 'secret2@example.com',
            addresses: [],
          },
        ]),
      }),
    });

    const { GET } = await import('@/app/api/hall-of-makers/route');
    const req = new NextRequest('https://ttrc.store/api/hall-of-makers?period=2026-12');
    const res = await GET(req);
    expect(res.status).toBe(200);

    const json = await res.json();
    expect(json.entries).toHaveLength(2);
    expect(json.entries[0]).toEqual({
      rank: 1,
      public_customer_id: 'TTRC-10482',
      city: 'Coimbatore',
      total_purchase_value: 250000,
    });
    expect(json.entries[1]).toEqual({
      rank: 2,
      public_customer_id: 'TTRC-30911',
      city: 'India',
      total_purchase_value: 150000,
    });

    // Strict zero-PII assertions
    const rawStr = JSON.stringify(json.entries);
    expect(rawStr).not.toContain('Secret Name');
    expect(rawStr).not.toContain('secret1@example.com');
    expect(rawStr).not.toContain('9999999999');
    expect(rawStr).not.toContain('TTRC-22222');
    expect(rawStr).not.toContain('user_id');
  });

  it('enforces return_window_days before finalizing and generates unique user-bound coupons idempotently', async () => {
    const { finalizeLeaderboardPeriod } = await import('@/lib/leaderboard/finalize');

    // Return window not yet passed for current month
    const blocked = await finalizeLeaderboardPeriod({
      periodKey: getCurrentIstMonthBounds().periodKey,
      force: false,
    });
    expect(blocked.status).toBe('return_window_open');
    expect(blocked.winnersCreated).toBe(0);

    // Already finalized guard
    mockWinnerCount.mockResolvedValueOnce(3);
    const alreadyDone = await finalizeLeaderboardPeriod({
      periodKey: '2026-01',
      force: true,
    });
    expect(alreadyDone.status).toBe('already_finalized');

    // Fresh forced finalization with coupon + gift prizes
    mockWinnerCount.mockResolvedValueOnce(0);
    mockAggregate.mockResolvedValueOnce([
      { _id: 'user_a', total_purchase_value: 900000, reached_at: new Date('2026-01-10T10:00:00Z'), last_order_city: 'Salem' },
      { _id: 'user_b', total_purchase_value: 600000, reached_at: new Date('2026-01-12T10:00:00Z'), last_order_city: 'Trichy' },
    ]);
    mockUserFind.mockReturnValueOnce({
      select: vi.fn().mockReturnValue({
        lean: vi.fn().mockResolvedValue([
          {
            _id: 'user_a',
            public_customer_id: 'TTRC-55111',
            show_on_leaderboard: true,
            full_name: 'Arun K',
            email: 'arun@example.com',
            addresses: [{ city: 'Salem', isDefault: true }],
          },
          {
            _id: 'user_b',
            public_customer_id: 'TTRC-66222',
            show_on_leaderboard: true,
            full_name: 'Karthik M',
            email: 'karthik@example.com',
            addresses: [{ city: 'Trichy', isDefault: true }],
          },
        ]),
      }),
    });
    mockPrizeFind.mockReturnValueOnce({
      sort: vi.fn().mockReturnValue({
        lean: vi.fn().mockResolvedValue([
          {
            _id: 'prize_1',
            rank: 1,
            prize_type: 'coupon',
            discount_mode: 'fixed',
            value: 100000,
            description: '₹1,000 off coupon',
            active: true,
          },
          {
            _id: 'prize_2',
            rank: 2,
            prize_type: 'gift',
            discount_mode: 'fixed',
            value: 50000,
            description: 'Precision Screwdriver Set',
            active: true,
          },
        ]),
      }),
    });
    mockCouponCreate.mockResolvedValue({ code: 'MAKERS202601R1ABCD' });
    mockWinnerCreate.mockImplementation(async (doc) => ({
      ...doc,
      save: vi.fn().mockResolvedValue(true),
    }));

    const finalized = await finalizeLeaderboardPeriod({
      periodKey: '2026-01',
      force: true,
      actorId: 'admin_1',
    });

    expect(finalized.status).toBe('finalized');
    expect(finalized.winnersCreated).toBe(2);
    expect(finalized.couponsIssued).toBe(1);
    expect(finalized.emailsSent).toBe(2);
    expect(mockCouponCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        assigned_user_id: 'user_a',
        usage_limit: 1,
        per_user_limit: 1,
        discount_value: 100000,
      })
    );
    expect(mockWinnerCreate).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({
        rank: 2,
        coupon_code: null,
        status: 'pending',
      })
    );
  });

  it('validates cron authorization and admin CSV export formula-injection protection', async () => {
    process.env.CRON_SECRET = 'cron_super_secret_123';
    const { GET: cronGet } = await import('@/app/api/cron/hall-of-makers/route');

    const unauthCron = await cronGet(new NextRequest('https://ttrc.store/api/cron/hall-of-makers'));
    expect(unauthCron.status).toBe(401);

    // Export route RBAC & CSV escaping
    const { GET: exportGet } = await import(
      '@/app/api/admin/hall-of-makers/winners/export/route'
    );
    const forbiddenExport = await exportGet(
      new NextRequest('https://ttrc.store/api/admin/hall-of-makers/winners/export')
    );
    expect(forbiddenExport.status).toBe(403);

    mockRequireAdmin.mockResolvedValueOnce({
      user: { id: 'admin_1', role: 'admin', email: 'admin@ttrc.store' },
    });
    mockWinnerFind.mockReturnValueOnce({
      sort: vi.fn().mockReturnValue({
        lean: vi.fn().mockResolvedValue([
          {
            period_start: new Date('2026-01-01T00:00:00+05:30'),
            user_id: 'u_inj',
            rank: 1,
            public_customer_id: 'TTRC-77777',
            city: '=CMD|calc',
            total_purchase_value: 250000,
            prize_snapshot: {
              prize_type: 'coupon',
              discount_mode: 'fixed',
              value: 50000,
              description: 'Winner Prize',
            },
            coupon_code: 'MAKERS202601R1TEST',
            status: 'issued',
            created_at: new Date('2026-02-08T01:00:00Z'),
          },
        ]),
      }),
    });
    mockUserFind.mockReturnValueOnce({
      select: vi.fn().mockReturnValue({
        lean: vi.fn().mockResolvedValue([
          { _id: 'u_inj', full_name: '+EvilFormula', email: 'evil@example.com', phone: '9876543210' },
        ]),
      }),
    });

    const csvRes = await exportGet(
      new NextRequest('https://ttrc.store/api/admin/hall-of-makers/winners/export')
    );
    expect(csvRes.status).toBe(200);
    const csvText = await csvRes.text();
    expect(csvText).toContain(`"'+EvilFormula"`);
    expect(csvText).toContain(`"'=CMD|calc"`);
  });

  it('rejects Hall of Makers reward coupon if assigned to another user or exhausted', async () => {
    const { validateCouponAction } = await import('@/actions/checkout');

    mockCouponFindOne.mockResolvedValueOnce({
      code: 'MAKERS202612R1XXXX',
      discount_type: 'fixed',
      discount_value: 50000,
      min_order_value_paise: 0,
      usage_limit: 1,
      usage_count: 0,
      assigned_user_id: 'winner_user_id',
      is_active: true,
    });
    mockGetAuthUser.mockResolvedValueOnce({
      user: { id: 'other_user_id', email: 'other@example.com', role: 'customer' },
    });

    const denied = await validateCouponAction('MAKERS202612R1XXXX', 100000);
    expect(denied.error).toContain('exclusively linked');

    mockCouponFindOne.mockResolvedValueOnce({
      code: 'MAKERS202612R1XXXX',
      discount_type: 'fixed',
      discount_value: 50000,
      min_order_value_paise: 0,
      usage_limit: 1,
      usage_count: 1,
      assigned_user_id: 'winner_user_id',
      is_active: true,
    });

    const exhausted = await validateCouponAction('MAKERS202612R1XXXX', 100000);
    expect(exhausted.error).toContain('redemption limit');
  });

  it('filters out orders with leaderboard_eligible: false when computing rankings', async () => {
    const { getHallOfMakersLeaderboard } = await import('@/lib/leaderboard/service');
    mockAggregate.mockResolvedValueOnce([]);
    const bounds = getPeriodBoundsForMonth(2026, 12);
    await getHallOfMakersLeaderboard(bounds.periodStart, bounds.periodEnd, 10);

    expect(mockAggregate).toHaveBeenCalledWith(
      expect.arrayContaining([
        expect.objectContaining({
          $match: expect.objectContaining({
            leaderboard_eligible: { $ne: false },
          }),
        }),
      ])
    );
  });

  it('prefers original customer_id (TTRC-CUS-XXXXX) over random public_customer_id alias', async () => {
    const { getHallOfMakersLeaderboard } = await import('@/lib/leaderboard/service');
    mockAggregate.mockResolvedValueOnce([
      {
        _id: 'u_cust7',
        total_purchase_value: 569800,
        reached_at: new Date('2026-12-06T12:52:26Z'),
        last_order_city: 'Chennai Metro',
      },
    ]);
    mockUserFind.mockReturnValueOnce({
      select: vi.fn().mockReturnValue({
        lean: vi.fn().mockResolvedValue([
          {
            _id: 'u_cust7',
            customer_id: 'TTRC-CUS-00007',
            public_customer_id: 'TTRC-86986',
            show_on_leaderboard: true,
            role: 'customer',
            addresses: [{ city: 'Chennai Metro', isDefault: true }],
          },
        ]),
      }),
    });

    const bounds = getPeriodBoundsForMonth(2026, 12);
    const rows = await getHallOfMakersLeaderboard(bounds.periodStart, bounds.periodEnd, 10);
    expect(rows).toEqual([
      {
        rank: 1,
        public_customer_id: 'TTRC-CUS-00007',
        city: 'Chennai Metro',
        total_purchase_value: 569800,
      },
    ]);
  });
});

