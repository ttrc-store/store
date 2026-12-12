'use client';

import * as React from 'react';
import Link from 'next/link';
import {
  Trophy,
  Crown,
  Medal,
  Award,
  Clock,
  MapPin,
  Gift,
  Ticket,
  BadgePercent,
  ShieldCheck,
  Sparkles,
  ShoppingBag,
  LogIn,
  EyeOff,
  Eye,
  AlertCircle,
  Loader2,
  Calendar,
  Info,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { WinnerBanner } from '@/components/leaderboard/winner-banner';
import { toggleLeaderboardVisibilityAction } from '@/actions/leaderboard';
import type {
  PublicHallOfMakersPayload,
  CustomerRankSummary,
  WinnerBannerData,
} from '@/lib/leaderboard/service';
import { formatRupees } from '@/lib/utils';

interface HallOfMakersClientProps {
  initialPayload: PublicHallOfMakersPayload;
  initialMyRank: CustomerRankSummary | null;
  initialWinnerBanner: WinnerBannerData | null;
  isAuthenticated: boolean;
}

function usePeriodCountdown(targetIso: string) {
  const [remaining, setRemaining] = React.useState<{
    days: number;
    hours: number;
    minutes: number;
    seconds: number;
    ended: boolean;
  }>({ days: 0, hours: 0, minutes: 0, seconds: 0, ended: false });

  React.useEffect(() => {
    const compute = () => {
      const diff = new Date(targetIso).getTime() - Date.now();
      if (diff <= 0) {
        setRemaining({ days: 0, hours: 0, minutes: 0, seconds: 0, ended: true });
        return;
      }
      const totalSec = Math.floor(diff / 1000);
      const days = Math.floor(totalSec / 86400);
      const hours = Math.floor((totalSec % 86400) / 3600);
      const minutes = Math.floor((totalSec % 3600) / 60);
      const seconds = totalSec % 60;
      setRemaining({ days, hours, minutes, seconds, ended: false });
    };
    compute();
    const timer = setInterval(compute, 1000);
    return () => clearInterval(timer);
  }, [targetIso]);

  return remaining;
}

export function HallOfMakersClient({
  initialPayload,
  initialMyRank,
  initialWinnerBanner,
  isAuthenticated,
}: HallOfMakersClientProps) {
  const [payload, setPayload] = React.useState<PublicHallOfMakersPayload>(initialPayload);
  const [myRank, setMyRank] = React.useState<CustomerRankSummary | null>(initialMyRank);
  const [winnerBanner, setWinnerBanner] = React.useState<WinnerBannerData | null>(
    initialWinnerBanner
  );
  const [loadingPeriod, setLoadingPeriod] = React.useState(false);
  const [errorMsg, setErrorMsg] = React.useState<string | null>(null);
  const [togglingOptIn, setTogglingOptIn] = React.useState(false);

  const countdown = usePeriodCountdown(payload.activePeriod.periodEnd);

  const fetchPeriod = async (periodKey: string) => {
    setLoadingPeriod(true);
    setErrorMsg(null);
    try {
      const res = await fetch(`/api/hall-of-makers?period=${encodeURIComponent(periodKey)}`, {
        cache: 'no-store',
      });
      const json = await res.json();
      if (!res.ok) {
        setErrorMsg(json.error || 'Unable to load this month’s leaderboard.');
      } else {
        setPayload(json);
        if (json.myRank !== undefined) setMyRank(json.myRank);
        if (json.winnerBanner !== undefined) setWinnerBanner(json.winnerBanner);
      }
    } catch {
      setErrorMsg('Network error loading leaderboard data. Please try again.');
    } finally {
      setLoadingPeriod(false);
    }
  };

  const handleToggleVisibility = async (nextShow: boolean) => {
    setTogglingOptIn(true);
    setErrorMsg(null);
    const res = await toggleLeaderboardVisibilityAction(nextShow);
    if ('error' in res && res.error) {
      setErrorMsg(res.error);
    } else {
      await fetchPeriod(payload.activePeriod.periodKey);
    }
    setTogglingOptIn(false);
  };

  const entryByRank = new Map(payload.entries.map((e) => [e.rank, e]));
  const ranks4to10 = payload.entries.filter((e) => e.rank >= 4 && e.rank <= 10);

  const podiumVisualOrder: Array<1 | 2 | 3> = [2, 1, 3];

  const getPodiumStyles = (rank: 1 | 2 | 3) => {
    if (rank === 1) {
      return {
        wrapper:
          'md:-translate-y-3 border-2 border-amber-300 bg-gradient-to-b from-amber-50/70 to-white shadow-md',
        badge: 'bg-amber-100 text-amber-900 border-amber-300',
        label: '#1 Gold Maker',
        Icon: Crown,
        iconColor: 'text-amber-500',
      };
    }
    if (rank === 2) {
      return {
        wrapper: 'border border-slate-300 bg-gradient-to-b from-slate-50 to-white shadow-sm',
        badge: 'bg-slate-100 text-slate-800 border-slate-300',
        label: '#2 Silver Maker',
        Icon: Medal,
        iconColor: 'text-slate-500',
      };
    }
    return {
      wrapper: 'border border-orange-200 bg-gradient-to-b from-orange-50/50 to-white shadow-sm',
      badge: 'bg-orange-100 text-orange-900 border-orange-300',
      label: '#3 Bronze Maker',
      Icon: Award,
      iconColor: 'text-orange-600',
    };
  };

  const formatPrizeValue = (discountMode: string, value: number) => {
    if (discountMode === 'percentage') return `${value}% OFF`;
    return value > 0 ? formatRupees(value) : 'Special Gift';
  };

  const getPrizeIcon = (type: string) => {
    if (type === 'coupon') return Ticket;
    if (type === 'voucher') return BadgePercent;
    return Gift;
  };

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 sm:py-12 space-y-10 text-[#14141A]">
      {/* 1. Hero + Countdown */}
      <section className="rounded-3xl bg-gradient-to-br from-[#14141A] via-[#1C1236] to-[#2B125E] text-white p-6 sm:p-10 border border-[#844AFB]/30 shadow-xl">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-8">
          <div className="space-y-3 max-w-2xl">
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-[#844AFB]/25 border border-[#AF87F8]/40 text-xs font-bold text-[#E9DDFD]">
              <Trophy size={14} className="text-amber-300" />
              <span>Monthly Maker Leaderboard</span>
            </div>
            <h1 className="font-heading text-3xl sm:text-4xl lg:text-5xl font-extrabold tracking-tight text-white">
              Hall of Makers
            </h1>
            <p className="text-sm sm:text-base text-purple-100/90 leading-relaxed">
              Celebrating top robotics &amp; electronics builders across India—every verified store purchase climbs the board for monthly coupons, vouchers, and hardware gifts.
            </p>
          </div>

          {/* Live Period Countdown */}
          <div className="bg-white/10 backdrop-blur-sm border border-white/15 rounded-2xl p-5 shrink-0 min-w-[260px]">
            <div className="flex items-center gap-2 text-xs font-bold text-[#AF87F8] uppercase tracking-wider mb-3">
              <Clock size={14} />
              <span>
                {payload.activePeriod.isCurrentMonth
                  ? `Ends in (${payload.activePeriod.label})`
                  : payload.activePeriod.isFinalized
                  ? `${payload.activePeriod.label} — Finalized`
                  : `${payload.activePeriod.label} — Closed`}
              </span>
            </div>
            {payload.activePeriod.isCurrentMonth && !countdown.ended ? (
              <div className="grid grid-cols-4 gap-2 text-center">
                {[
                  { val: countdown.days, unit: 'Days' },
                  { val: countdown.hours, unit: 'Hrs' },
                  { val: countdown.minutes, unit: 'Min' },
                  { val: countdown.seconds, unit: 'Sec' },
                ].map((item) => (
                  <div
                    key={item.unit}
                    className="rounded-xl bg-[#14141A]/70 border border-white/10 py-2 px-1"
                  >
                    <p className="font-mono text-xl sm:text-2xl font-extrabold text-white tabular-nums">
                      {String(item.val).padStart(2, '0')}
                    </p>
                    <p className="text-[10px] uppercase tracking-wider text-purple-200 font-semibold">
                      {item.unit}
                    </p>
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-sm font-bold text-white flex items-center gap-2">
                <Calendar size={16} className="text-amber-300" />
                <span>
                  {payload.activePeriod.isFinalized
                    ? 'Official winners finalized'
                    : `Pending ${payload.settings.return_window_days}-day return window`}
                </span>
              </p>
            )}
          </div>
        </div>
      </section>

      {/* Winner Banner if logged-in customer won */}
      {winnerBanner && <WinnerBanner banner={winnerBanner} />}

      {/* Period Selector & Status Strip */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-200 pb-4">
        <div>
          <h2 className="font-heading text-lg sm:text-xl font-extrabold text-slate-900">
            {payload.activePeriod.label} Standings
          </h2>
          <p className="text-xs text-slate-500">
            {payload.activePeriod.isFinalized
              ? 'Finalized official monthly rankings from database winner records.'
              : 'Live standings based on verified paid orders (updated automatically).'}
          </p>
        </div>

        <div className="flex items-center gap-2">
          <label htmlFor="period-select" className="text-xs font-bold text-slate-600 shrink-0">
            Period:
          </label>
          <select
            id="period-select"
            value={payload.activePeriod.periodKey}
            onChange={(e) => fetchPeriod(e.target.value)}
            disabled={loadingPeriod}
            className="px-3.5 py-2 rounded-xl border border-slate-200 bg-white text-xs font-bold text-slate-800 focus:outline-none focus:border-[#844AFB] cursor-pointer"
          >
            {payload.availablePeriods.map((p) => (
              <option key={p.periodKey} value={p.periodKey}>
                {p.label}
                {p.isCurrentMonth ? ' (Current)' : p.isFinalized ? ' (Finalized)' : ''}
              </option>
            ))}
          </select>
        </div>
      </div>

      {errorMsg && (
        <div
          role="alert"
          className="p-4 rounded-2xl bg-red-50 border border-red-200 flex items-center gap-2.5 text-xs font-semibold text-red-700"
        >
          <AlertCircle size={16} className="shrink-0" />
          <span>{errorMsg}</span>
        </div>
      )}

      {/* Main Grid: Leaderboard + Your Rank Card */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <div className="lg:col-span-8 space-y-6">
          {loadingPeriod ? (
            <div className="space-y-4">
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                {[1, 2, 3].map((k) => (
                  <div key={k} className="h-44 rounded-2xl bg-slate-100 animate-pulse" />
                ))}
              </div>
              <div className="h-48 rounded-2xl bg-slate-100 animate-pulse" />
            </div>
          ) : !payload.settings.is_enabled || payload.entries.length === 0 ? (
            <div className="p-10 sm:p-12 text-center rounded-3xl bg-white border border-slate-200 shadow-xs space-y-4">
              <div className="w-14 h-14 mx-auto rounded-2xl bg-[#EEE8FA] text-[#844AFB] flex items-center justify-center">
                <Trophy size={28} />
              </div>
              <h3 className="font-heading text-xl font-extrabold text-slate-900">
                {!payload.settings.is_enabled
                  ? 'Hall of Makers is currently paused'
                  : 'No makers on the board yet. Be the first!'}
              </h3>
              <p className="text-xs sm:text-sm text-slate-500 max-w-md mx-auto">
                {!payload.settings.is_enabled
                  ? 'Check back soon for upcoming monthly maker competitions and hardware rewards.'
                  : payload.settings.min_qualifying_amount > 0
                  ? `Complete a paid order of at least ${formatRupees(payload.settings.min_qualifying_amount)} this month to claim the #1 spot on the podium.`
                  : 'Place a verified order this month to claim the #1 spot on the TTRC Hall of Makers podium.'}
              </p>
              <Link href="/search" className="inline-block pt-1">
                <Button className="bg-[#844AFB] hover:bg-[#6721F2] text-white font-bold text-xs px-6 h-10 rounded-xl gap-2">
                  <ShoppingBag size={15} />
                  <span>Shop Now</span>
                </Button>
              </Link>
            </div>
          ) : (
            <>
              {/* Top 3 Podium */}
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4 pt-2">
                {podiumVisualOrder.map((rank) => {
                  const entry = entryByRank.get(rank);
                  const style = getPodiumStyles(rank);
                  const Icon = style.Icon;
                  const isOwn =
                    entry && myRank && entry.public_customer_id === myRank.public_customer_id;

                  if (!entry) {
                    return (
                      <div
                        key={`open-${rank}`}
                        className={`p-5 rounded-2xl border border-dashed border-slate-300 bg-slate-50/70 flex flex-col items-center justify-center text-center min-h-[180px] ${
                          rank === 1 ? 'md:-translate-y-3 order-first md:order-none' : ''
                        }`}
                      >
                        <Icon size={24} className="text-slate-300 mb-2" />
                        <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                          Rank #{rank}
                        </span>
                        <p className="font-heading text-sm font-bold text-slate-500 mt-1">
                          Open spot
                        </p>
                        <p className="text-[11px] text-slate-400 mt-0.5">
                          Place a qualifying order to claim #{rank}
                        </p>
                      </div>
                    );
                  }

                  return (
                    <div
                      key={entry.public_customer_id}
                      className={`p-5 rounded-2xl flex flex-col justify-between min-h-[180px] ${
                        style.wrapper
                      } ${rank === 1 ? 'order-first md:order-none' : ''} ${
                        isOwn ? 'ring-2 ring-[#844AFB]' : ''
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <span
                          className={`inline-flex items-center gap-1.5 text-[11px] font-extrabold px-2.5 py-1 rounded-full border ${style.badge}`}
                        >
                          <Icon size={13} className={style.iconColor} />
                          <span>{style.label}</span>
                        </span>
                        {isOwn && (
                          <span className="text-[10px] font-extrabold px-2 py-0.5 rounded-full bg-[#844AFB] text-white">
                            YOU
                          </span>
                        )}
                      </div>

                      <div className="my-4">
                        <p className="font-mono text-lg font-extrabold text-slate-900">
                          {entry.public_customer_id}
                        </p>
                        <p className="text-xs text-slate-500 flex items-center gap-1 mt-0.5">
                          <MapPin size={12} className="text-slate-400" />
                          <span>{entry.city || 'India'}</span>
                        </p>
                      </div>

                      <div className="pt-3 border-t border-slate-200/80 flex items-baseline justify-between">
                        <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                          Purchase Value
                        </span>
                        <span className="font-heading text-xl font-extrabold text-[#14141A] tabular-nums">
                          {formatRupees(entry.total_purchase_value)}
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Ranks 4-10 Table */}
              {ranks4to10.length > 0 && (
                <div className="rounded-2xl bg-white border border-slate-200 overflow-hidden shadow-xs">
                  <div className="px-5 py-3.5 bg-slate-50 border-b border-slate-200 flex items-center justify-between">
                    <h3 className="font-heading text-sm font-extrabold text-slate-900">
                      Top 4 – 10 Contenders
                    </h3>
                    <span className="text-[11px] text-slate-500 font-medium">
                      Only public Maker IDs shown
                    </span>
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead className="bg-slate-50/70 text-[11px] font-bold uppercase tracking-wider text-slate-500 border-b border-slate-200">
                        <tr>
                          <th className="px-5 py-3">Rank</th>
                          <th className="px-5 py-3">Customer ID</th>
                          <th className="px-5 py-3">City</th>
                          <th className="px-5 py-3 text-right">Purchase Value</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {ranks4to10.map((entry) => {
                          const isOwn =
                            myRank && entry.public_customer_id === myRank.public_customer_id;
                          return (
                            <tr
                              key={entry.public_customer_id}
                              className={
                                isOwn ? 'bg-[#EEE8FA]/70 font-bold' : 'hover:bg-slate-50/70'
                              }
                            >
                              <td className="px-5 py-3.5 font-mono font-extrabold text-[#844AFB]">
                                #{entry.rank}
                              </td>
                              <td className="px-5 py-3.5 font-mono font-bold text-slate-900">
                                {entry.public_customer_id}
                                {isOwn && (
                                  <span className="ml-2 text-[10px] px-2 py-0.5 rounded-full bg-[#844AFB] text-white font-sans font-bold">
                                    You
                                  </span>
                                )}
                              </td>
                              <td className="px-5 py-3.5 text-slate-600">{entry.city || 'India'}</td>
                              <td className="px-5 py-3.5 text-right font-heading font-extrabold text-slate-900 tabular-nums">
                                {formatRupees(entry.total_purchase_value)}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </>
          )}
        </div>

        {/* Right Column: "Your Rank" Card */}
        <aside className="lg:col-span-4 space-y-5">
          <div className="p-6 rounded-2xl bg-white border border-slate-200 shadow-sm space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="font-heading text-base font-extrabold text-slate-900 flex items-center gap-2">
                <Sparkles size={17} className="text-[#844AFB]" />
                <span>Your Rank</span>
              </h3>
              {myRank && (
                <span className="font-mono text-xs font-bold px-2.5 py-1 rounded-lg bg-[#EEE8FA] text-[#844AFB] border border-purple-200">
                  {myRank.public_customer_id}
                </span>
              )}
            </div>

            {!isAuthenticated || !myRank ? (
              <div className="space-y-3">
                <p className="text-xs text-slate-600 leading-relaxed">
                  Sign in to see your anonymous Maker ID, live monthly standing, and how close you are to the next reward tier.
                </p>
                <div className="flex gap-2">
                  <Link href="/login?redirectTo=/hall-of-makers" className="flex-1">
                    <Button className="w-full bg-[#844AFB] hover:bg-[#6721F2] text-white font-bold text-xs h-10 rounded-xl gap-1.5">
                      <LogIn size={14} />
                      <span>Sign In</span>
                    </Button>
                  </Link>
                  <Link href="/register" className="flex-1">
                    <Button
                      variant="outline"
                      className="w-full border-slate-200 hover:border-[#844AFB] text-xs font-bold h-10 rounded-xl"
                    >
                      Create Account
                    </Button>
                  </Link>
                </div>
              </div>
            ) : !myRank.show_on_leaderboard ? (
              <div className="space-y-3">
                <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-600 flex items-start gap-2.5">
                  <EyeOff size={16} className="text-slate-400 shrink-0 mt-0.5" />
                  <div>
                    <p className="font-bold text-slate-800">You are currently opted out</p>
                    <p className="mt-0.5">
                      Your public Maker ID is hidden from the Hall of Makers leaderboard. Your personal spend this period is{' '}
                      <strong>{formatRupees(myRank.total_purchase_value)}</strong>.
                    </p>
                  </div>
                </div>
                <Button
                  type="button"
                  onClick={() => handleToggleVisibility(true)}
                  disabled={togglingOptIn}
                  className="w-full bg-[#844AFB] hover:bg-[#6721F2] text-white font-bold text-xs h-10 rounded-xl gap-1.5"
                >
                  {togglingOptIn ? (
                    <Loader2 size={14} className="animate-spin" />
                  ) : (
                    <Eye size={14} />
                  )}
                  <span>Show Me on Leaderboard</span>
                </Button>
              </div>
            ) : (
              <div className="space-y-4">
                <div className="grid grid-cols-2 gap-3">
                  <div className="p-3.5 rounded-xl bg-[#F7F7F8] border border-slate-200">
                    <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                      Current Rank
                    </p>
                    <p className="font-heading text-2xl font-extrabold text-[#844AFB] mt-0.5">
                      {myRank.rank ? `#${myRank.rank}` : 'Unranked'}
                    </p>
                  </div>
                  <div className="p-3.5 rounded-xl bg-[#F7F7F8] border border-slate-200">
                    <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                      Your Period Total
                    </p>
                    <p className="font-heading text-xl font-extrabold text-slate-900 mt-0.5 tabular-nums">
                      {formatRupees(myRank.total_purchase_value)}
                    </p>
                  </div>
                </div>

                {myRank.rank === 1 ? (
                  <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-xs font-bold text-amber-900 flex items-center gap-2">
                    <Crown size={15} className="text-amber-500 shrink-0" />
                    <span>You are leading at Rank #1 for this period!</span>
                  </div>
                ) : myRank.gap_to_next_rank !== null ? (
                  <div className="p-3.5 rounded-xl bg-[#EEE8FA] border border-purple-200 text-xs text-[#1E0D45]">
                    <p className="font-bold">
                      {myRank.gap_to_next_rank === 0
                        ? `Tied with Rank #${myRank.next_rank} — place an order to move ahead!`
                        : `${formatRupees(myRank.gap_to_next_rank)} away from Rank #${myRank.next_rank}`}
                    </p>
                  </div>
                ) : null}

                <div className="pt-2 border-t border-slate-100 flex items-center justify-between text-[11px] text-slate-500">
                  <span>Shown as {myRank.public_customer_id}</span>
                  <button
                    type="button"
                    onClick={() => handleToggleVisibility(false)}
                    disabled={togglingOptIn}
                    className="font-bold text-slate-600 hover:text-[#844AFB] underline cursor-pointer disabled:opacity-50"
                  >
                    {togglingOptIn ? 'Updating...' : 'Opt out'}
                  </button>
                </div>
              </div>
            )}
          </div>
        </aside>
      </div>

      {/* Prizes Section (Hidden completely if no active prizes are configured) */}
      {payload.prizes.length > 0 && (
        <section aria-label="Monthly Prizes" className="space-y-4">
          <div>
            <h2 className="font-heading text-xl sm:text-2xl font-extrabold text-slate-900">
              Monthly Maker Prizes
            </h2>
            <p className="text-xs text-slate-500">
              Top 3 ranked makers each month earn these rewards automatically after the return window closes.
            </p>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {payload.prizes.map((prize) => {
              const PrizeIcon = getPrizeIcon(prize.prize_type);
              return (
                <div
                  key={prize.id}
                  className="p-5 rounded-2xl bg-white border border-slate-200 shadow-xs flex flex-col justify-between gap-4"
                >
                  <div className="space-y-3">
                    {prize.image_url && (
                      <div className="rounded-xl overflow-hidden border border-slate-100 bg-slate-50 h-36 flex items-center justify-center">
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img
                          src={prize.image_url}
                          alt={prize.description}
                          className="w-full h-full object-contain"
                        />
                      </div>
                    )}
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-extrabold uppercase tracking-wider px-2.5 py-1 rounded-full bg-[#EEE8FA] text-[#844AFB]">
                        Rank #{prize.rank}
                      </span>
                      <span className="inline-flex items-center gap-1 text-[11px] font-bold text-slate-500 uppercase">
                        <PrizeIcon size={14} className="text-[#844AFB]" />
                        <span>{prize.prize_type}</span>
                      </span>
                    </div>
                    <div>
                      <p className="font-heading text-2xl font-extrabold text-slate-900">
                        {formatPrizeValue(prize.discount_mode, prize.value)}
                      </p>
                      <p className="text-xs text-slate-600 mt-1 leading-relaxed">
                        {prize.description}
                      </p>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* How It Works Section */}
      <section
        aria-label="How Hall of Makers Works"
        className="rounded-3xl bg-white border border-slate-200 p-6 sm:p-8 shadow-xs space-y-5"
      >
        <div className="flex items-center gap-2">
          <Info size={18} className="text-[#844AFB]" />
          <h2 className="font-heading text-lg sm:text-xl font-extrabold text-slate-900">
            How Hall of Makers Works
          </h2>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4 text-xs">
          <div className="p-4 rounded-2xl bg-[#F7F7F8] border border-slate-200 space-y-1.5">
            <p className="font-bold text-slate-900">Signed-In Qualifying Orders</p>
            <p className="text-slate-600 leading-relaxed">
              Only verified paid orders placed while <strong>signed in</strong> to your TTRC customer account count (guest / fast express checkout orders are excluded). Cancelled, returned, or refunded amounts are deducted automatically.
              {payload.settings.min_qualifying_amount > 0 &&
                ` Minimum spend to qualify: ${formatRupees(payload.settings.min_qualifying_amount)}.`}
            </p>
          </div>

          <div className="p-4 rounded-2xl bg-[#F7F7F8] border border-slate-200 space-y-1.5">
            <p className="font-bold text-slate-900">Monthly Reset &amp; Tie-Breaker</p>
            <p className="text-slate-600 leading-relaxed">
              Standings reset on the 1st of every calendar month (IST). If two makers share the exact same spend, whoever reached it earlier ranks higher.
            </p>
          </div>

          <div className="p-4 rounded-2xl bg-[#F7F7F8] border border-slate-200 space-y-1.5">
            <p className="font-bold text-slate-900">Return Window Verification</p>
            <p className="text-slate-600 leading-relaxed">
              Winners are finalized {payload.settings.return_window_days} days after the month ends once the return window closes, ensuring fair rankings.
            </p>
          </div>

          <div className="p-4 rounded-2xl bg-[#F7F7F8] border border-slate-200 space-y-1.5">
            <p className="font-bold text-slate-900 flex items-center gap-1.5">
              <ShieldCheck size={14} className="text-[#844AFB]" />
              <span>Privacy &amp; Opt-Out</span>
            </p>
            <p className="text-slate-600 leading-relaxed">
              Only your anonymous Maker ID (TTRC-XXXXX) and city appear publicly—never your name, email, or phone. Toggle visibility anytime in{' '}
              <Link href="/account" className="text-[#844AFB] font-bold underline">
                Account Settings
              </Link>
              .
            </p>
          </div>
        </div>
      </section>
    </div>
  );
}

