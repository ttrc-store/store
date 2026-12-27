'use client';

import * as React from 'react';
import {
  Trophy,
  Settings,
  Gift,
  Users,
  Award,
  Save,
  Plus,
  Download,
  Mail,
  Truck,
  CheckCircle2,
  AlertCircle,
  Loader2,
  Play,
  Power,
  ExternalLink,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  getAdminHallOfMakersOverviewAction,
  updateLeaderboardSettingsAction,
  upsertLeaderboardPrizeAction,
  toggleLeaderboardPrizeAction,
  markWinnerGiftDispatchedAction,
  resendWinnerNotificationAction,
  manualFinalizePeriodAction,
} from '@/actions/leaderboard';
import { formatRupees } from '@/lib/utils';

type AdminOverviewSuccess = Exclude<
  Awaited<ReturnType<typeof getAdminHallOfMakersOverviewAction>>,
  { error: string }
>;

export function AdminHallOfMakersClient({
  initialData,
}: {
  initialData: AdminOverviewSuccess;
}) {
  const [data, setData] = React.useState<AdminOverviewSuccess>(initialData);
  const [activeTab, setActiveTab] = React.useState<'board' | 'winners' | 'prizes' | 'settings'>(
    'board'
  );
  const [selectedBoardPeriod, setSelectedBoardPeriod] = React.useState(
    initialData.targetPeriod.periodKey
  );
  const [winnerPeriodFilter, setWinnerPeriodFilter] = React.useState<string>('all');
  const [finalizePeriodKey, setFinalizePeriodKey] = React.useState<string>(
    initialData.availablePeriods.find((p) => !p.isCurrentMonth)?.periodKey ||
      initialData.targetPeriod.periodKey
  );
  const [forceFinalize, setForceFinalize] = React.useState(false);

  // Settings form state
  const [isEnabled, setIsEnabled] = React.useState(initialData.settings.is_enabled);
  const [minQualifyingInr, setMinQualifyingInr] = React.useState(
    String(Math.round(initialData.settings.min_qualifying_amount / 100))
  );
  const [returnWindowDays, setReturnWindowDays] = React.useState(
    String(initialData.settings.return_window_days)
  );

  // Prize editor state
  const [editingPrizeId, setEditingPrizeId] = React.useState<string | undefined>(undefined);
  const [prizeRank, setPrizeRank] = React.useState<1 | 2 | 3>(1);
  const [prizeType, setPrizeType] = React.useState<'coupon' | 'gift' | 'voucher'>('coupon');
  const [discountMode, setDiscountMode] = React.useState<'fixed' | 'percentage'>('fixed');
  const [prizeValueInput, setPrizeValueInput] = React.useState('500');
  const [prizeDesc, setPrizeDesc] = React.useState('');
  const [prizeImageUrl, setPrizeImageUrl] = React.useState('');
  const [prizeActive, setPrizeActive] = React.useState(true);

  const [busyAction, setBusyAction] = React.useState<string | null>(null);
  const [message, setMessage] = React.useState<string | null>(null);
  const [errorMsg, setErrorMsg] = React.useState<string | null>(null);

  const reloadOverview = async (periodKey = selectedBoardPeriod) => {
    const res = await getAdminHallOfMakersOverviewAction(periodKey);
    if ('error' in res && res.error) {
      setErrorMsg(res.error);
    } else if (!('error' in res)) {
      setData(res);
      setIsEnabled(res.settings.is_enabled);
      setMinQualifyingInr(String(Math.round(res.settings.min_qualifying_amount / 100)));
      setReturnWindowDays(String(res.settings.return_window_days));
    }
  };

  const handleBoardPeriodChange = async (periodKey: string) => {
    setSelectedBoardPeriod(periodKey);
    setBusyAction('board');
    setErrorMsg(null);
    await reloadOverview(periodKey);
    setBusyAction(null);
  };

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusyAction('settings');
    setMessage(null);
    setErrorMsg(null);
    const minPaise = Math.max(0, Math.round((Number(minQualifyingInr) || 0) * 100));
    const days = Math.max(0, Math.min(90, Math.round(Number(returnWindowDays) || 7)));

    const res = await updateLeaderboardSettingsAction({
      is_enabled: isEnabled,
      min_qualifying_amount_paise: minPaise,
      return_window_days: days,
    });

    if ('error' in res && res.error) {
      setErrorMsg(res.error);
    } else {
      setMessage('Hall of Makers settings updated.');
      await reloadOverview();
    }
    setBusyAction(null);
  };

  const handleSavePrize = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusyAction('prize');
    setMessage(null);
    setErrorMsg(null);

    const rawNum = Math.max(0, Number(prizeValueInput) || 0);
    const storedValue =
      discountMode === 'percentage' ? Math.round(rawNum) : Math.round(rawNum * 100);

    const res = await upsertLeaderboardPrizeAction({
      id: editingPrizeId,
      rank: prizeRank,
      prize_type: prizeType,
      discount_mode: discountMode,
      value: storedValue,
      description: prizeDesc,
      image_url: prizeImageUrl,
      active: prizeActive,
    });

    if ('error' in res && res.error) {
      setErrorMsg(res.error);
    } else {
      setMessage(`Saved Rank #${prizeRank} prize.`);
      setEditingPrizeId(undefined);
      setPrizeDesc('');
      setPrizeImageUrl('');
      await reloadOverview();
    }
    setBusyAction(null);
  };

  const handleTogglePrize = async (id: string, nextActive: boolean) => {
    setBusyAction(`toggle-${id}`);
    setMessage(null);
    setErrorMsg(null);
    const res = await toggleLeaderboardPrizeAction(id, nextActive);
    if ('error' in res && res.error) {
      setErrorMsg(res.error);
    } else {
      setMessage(nextActive ? 'Prize activated.' : 'Prize deactivated.');
      await reloadOverview();
    }
    setBusyAction(null);
  };

  const handleDispatchGift = async (winnerId: string) => {
    setBusyAction(`dispatch-${winnerId}`);
    setMessage(null);
    setErrorMsg(null);
    const res = await markWinnerGiftDispatchedAction(winnerId);
    if ('error' in res && res.error) {
      setErrorMsg(res.error);
    } else {
      setMessage('Gift marked as dispatched.');
      await reloadOverview();
    }
    setBusyAction(null);
  };

  const handleResendEmail = async (winnerId: string) => {
    setBusyAction(`resend-${winnerId}`);
    setMessage(null);
    setErrorMsg(null);
    const res = await resendWinnerNotificationAction(winnerId);
    if ('error' in res && res.error) {
      setErrorMsg(res.error);
    } else {
      setMessage('Winner notification email re-sent.');
      await reloadOverview();
    }
    setBusyAction(null);
  };

  const handleManualFinalize = async () => {
    const confirmText = forceFinalize
      ? `Finalize period "${finalizePeriodKey}" immediately (bypassing return window)? This issues coupons and sends emails to top 3 qualifying makers.`
      : `Finalize period "${finalizePeriodKey}"? This issues coupons and sends emails if the return window has passed.`;
    if (!window.confirm(confirmText)) return;

    setBusyAction('finalize');
    setMessage(null);
    setErrorMsg(null);
    const res = await manualFinalizePeriodAction(finalizePeriodKey, forceFinalize);
    if ('error' in res && res.error) {
      setErrorMsg(res.error);
    } else if (res.result) {
      setMessage(
        `Period ${res.result.label}: ${res.result.status} (${res.result.winnersCreated} winners recorded, ${res.result.couponsIssued} coupons issued, ${res.result.emailsSent} emails sent).`
      );
      await reloadOverview();
    }
    setBusyAction(null);
  };

  const filteredWinners =
    winnerPeriodFilter === 'all'
      ? data.winners
      : data.winners.filter((w) => w.periodKey === winnerPeriodFilter);

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-white p-6 rounded-2xl border border-slate-200 shadow-xs">
        <div className="flex items-center gap-3">
          <div className="p-3 rounded-xl bg-[#EEE8FA] text-[#844AFB]">
            <Trophy size={24} />
          </div>
          <div>
            <h1 className="font-heading text-xl font-extrabold text-slate-900">
              Hall of Makers — Monthly Leaderboard
            </h1>
            <p className="text-xs text-slate-500">
              Manage leaderboard settings, rank 1–3 prizes, inspect live customer spend, and finalize winners.
            </p>
          </div>
        </div>
        <a
          href="/hall-of-makers"
          target="_blank"
          rel="noreferrer"
          className="inline-flex items-center gap-1.5 text-xs font-bold text-[#844AFB] bg-[#EEE8FA] px-3.5 py-2 rounded-xl hover:bg-purple-100 transition-colors"
        >
          <span>View Public Board</span>
          <ExternalLink size={13} />
        </a>
      </div>

      {message && (
        <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-semibold flex items-center gap-2">
          <CheckCircle2 size={16} />
          <span>{message}</span>
        </div>
      )}
      {errorMsg && (
        <div className="p-3.5 rounded-xl bg-red-50 border border-red-200 text-red-700 text-xs font-semibold flex items-center gap-2">
          <AlertCircle size={16} />
          <span>{errorMsg}</span>
        </div>
      )}

      {/* Tabs */}
      <div className="flex flex-wrap gap-2">
        {[
          { key: 'board', label: 'Live Board (Top 10)', icon: Users },
          { key: 'winners', label: `Winners (${data.winners.length})`, icon: Award },
          { key: 'prizes', label: `Prizes (${data.prizes.length})`, icon: Gift },
          { key: 'settings', label: 'Settings', icon: Settings },
        ].map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.key;
          return (
            <button
              key={tab.key}
              type="button"
              onClick={() => setActiveTab(tab.key as typeof activeTab)}
              className={`inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-bold border transition-all cursor-pointer ${
                active
                  ? 'bg-[#844AFB] text-white border-[#844AFB] shadow-xs'
                  : 'bg-white text-slate-600 border-slate-200 hover:border-[#844AFB] hover:text-[#844AFB]'
              }`}
            >
              <Icon size={15} />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {/* TAB 1: LIVE BOARD (ADMIN ONLY WITH PII) */}
      {activeTab === 'board' && (
        <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
          <div className="p-5 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h2 className="font-heading text-sm font-extrabold text-slate-900">
                Top 10 Makers — {data.targetPeriod.label} (Admin View)
              </h2>
              <p className="text-[11px] text-slate-500">
                Includes full customer contact details for verification. Opted-out customers are excluded.
              </p>
            </div>
            <select
              value={selectedBoardPeriod}
              onChange={(e) => handleBoardPeriodChange(e.target.value)}
              disabled={busyAction === 'board'}
              className="px-3 py-2 rounded-xl border border-slate-200 text-xs font-bold bg-slate-50"
            >
              {data.availablePeriods.map((p) => (
                <option key={p.periodKey} value={p.periodKey}>
                  {p.label} {p.isCurrentMonth ? '(Current)' : p.isFinalized ? '(Finalized)' : ''}
                </option>
              ))}
            </select>
          </div>

          {data.liveBoard.length === 0 ? (
            <div className="p-10 text-center text-xs text-slate-500">
              No qualifying paid orders found for {data.targetPeriod.label}.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 border-b border-slate-200 text-[11px] font-bold uppercase tracking-wider text-slate-500">
                  <tr>
                    <th className="px-4 py-3">Rank</th>
                    <th className="px-4 py-3">Maker ID</th>
                    <th className="px-4 py-3">Full Name</th>
                    <th className="px-4 py-3">Email</th>
                    <th className="px-4 py-3">Phone</th>
                    <th className="px-4 py-3">City</th>
                    <th className="px-4 py-3 text-right">Purchase Value</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {data.liveBoard.map((row) => (
                    <tr key={row.user_id} className="hover:bg-slate-50">
                      <td className="px-4 py-3 font-mono font-extrabold text-[#844AFB]">
                        #{row.rank}
                      </td>
                      <td className="px-4 py-3">
                        <p className="font-mono font-bold text-slate-900">
                          {row.public_customer_id}
                        </p>
                        {row.customer_id && (
                          <p className="font-mono text-[10px] text-slate-500">
                            {row.customer_id}
                          </p>
                        )}
                      </td>
                      <td className="px-4 py-3 font-semibold text-slate-900">{row.full_name}</td>
                      <td className="px-4 py-3 text-slate-600 font-mono">{row.email}</td>
                      <td className="px-4 py-3 text-slate-600 font-mono">{row.phone || '—'}</td>
                      <td className="px-4 py-3 text-slate-600">{row.city}</td>
                      <td className="px-4 py-3 text-right font-heading font-extrabold text-slate-900 tabular-nums">
                        {formatRupees(row.total_purchase_value)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* TAB 2: WINNERS & FINALIZATION */}
      {activeTab === 'winners' && (
        <div className="space-y-5">
          {/* Manual Finalize & Export Bar */}
          <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-xs flex flex-col lg:flex-row lg:items-end justify-between gap-4">
            <div className="flex flex-wrap items-end gap-3">
              <div>
                <label className="block text-[11px] font-bold text-slate-600 mb-1">
                  Period to Finalize
                </label>
                <select
                  value={finalizePeriodKey}
                  onChange={(e) => setFinalizePeriodKey(e.target.value)}
                  className="px-3 py-2 rounded-xl border border-slate-200 text-xs font-bold bg-slate-50"
                >
                  {data.availablePeriods.map((p) => (
                    <option key={p.periodKey} value={p.periodKey}>
                      {p.label} {p.isFinalized ? '(Finalized)' : ''}
                    </option>
                  ))}
                </select>
              </div>
              <label className="flex items-center gap-2 text-xs font-semibold text-slate-700 py-2">
                <input
                  type="checkbox"
                  checked={forceFinalize}
                  onChange={(e) => setForceFinalize(e.target.checked)}
                  className="w-4 h-4 accent-[#844AFB]"
                />
                <span>Override return window wait</span>
              </label>
              <Button
                type="button"
                onClick={handleManualFinalize}
                disabled={busyAction === 'finalize'}
                className="bg-[#844AFB] hover:bg-[#6721F2] text-white text-xs font-bold rounded-xl h-9 px-4 gap-1.5"
              >
                {busyAction === 'finalize' ? (
                  <Loader2 size={14} className="animate-spin" />
                ) : (
                  <Play size={14} />
                )}
                <span>Finalize Period</span>
              </Button>
            </div>

            <div className="flex items-end gap-3">
              <div>
                <label className="block text-[11px] font-bold text-slate-600 mb-1">
                  Filter Winners
                </label>
                <select
                  value={winnerPeriodFilter}
                  onChange={(e) => setWinnerPeriodFilter(e.target.value)}
                  className="px-3 py-2 rounded-xl border border-slate-200 text-xs font-bold bg-slate-50"
                >
                  <option value="all">All Periods</option>
                  {data.availablePeriods.map((p) => (
                    <option key={p.periodKey} value={p.periodKey}>
                      {p.label}
                    </option>
                  ))}
                </select>
              </div>
              <a
                href={`/api/admin/hall-of-makers/winners/export?period=${encodeURIComponent(
                  winnerPeriodFilter
                )}`}
                className="inline-flex items-center gap-1.5 px-4 h-9 rounded-xl border border-slate-300 bg-white hover:border-[#844AFB] text-xs font-bold text-slate-800"
              >
                <Download size={14} />
                <span>Export CSV</span>
              </a>
            </div>
          </div>

          <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
            {filteredWinners.length === 0 ? (
              <div className="p-10 text-center text-xs text-slate-500">
                No finalized winners recorded yet for this filter.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 border-b border-slate-200 text-[11px] font-bold uppercase tracking-wider text-slate-500">
                    <tr>
                      <th className="px-4 py-3">Period</th>
                      <th className="px-4 py-3">Rank</th>
                      <th className="px-4 py-3">Maker</th>
                      <th className="px-4 py-3">Contact</th>
                      <th className="px-4 py-3">Prize &amp; Code</th>
                      <th className="px-4 py-3">Status</th>
                      <th className="px-4 py-3 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filteredWinners.map((w) => (
                      <tr key={w.id} className="hover:bg-slate-50">
                        <td className="px-4 py-3 font-semibold text-slate-800">
                          {w.periodLabel}
                        </td>
                        <td className="px-4 py-3 font-mono font-extrabold text-[#844AFB]">
                          #{w.rank}
                        </td>
                        <td className="px-4 py-3">
                          <p className="font-bold text-slate-900">{w.full_name}</p>
                          <p className="font-mono text-[11px] text-slate-500">
                            {w.public_customer_id} &bull; {formatRupees(w.total_purchase_value)}
                          </p>
                        </td>
                        <td className="px-4 py-3 font-mono text-[11px] text-slate-600">
                          <p>{w.email}</p>
                          <p>{w.phone || '—'}</p>
                        </td>
                        <td className="px-4 py-3">
                          <p className="font-semibold text-slate-900">
                            [{w.prize_type.toUpperCase()}] {w.prize_description}
                          </p>
                          {w.coupon_code && (
                            <p className="font-mono text-[11px] font-bold text-[#844AFB] mt-0.5">
                              Code: {w.coupon_code}
                            </p>
                          )}
                        </td>
                        <td className="px-4 py-3">
                          <span className="px-2 py-0.5 rounded-full text-[10px] font-bold uppercase bg-slate-100 text-slate-700 border border-slate-200">
                            {w.status}
                          </span>
                        </td>
                        <td className="px-4 py-3 text-right space-x-2 whitespace-nowrap">
                          {w.prize_type === 'gift' && w.status !== 'dispatched' && (
                            <button
                              type="button"
                              onClick={() => handleDispatchGift(w.id)}
                              disabled={busyAction === `dispatch-${w.id}`}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-900 hover:bg-black text-white text-[11px] font-bold cursor-pointer"
                            >
                              <Truck size={12} />
                              <span>Mark Dispatched</span>
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => handleResendEmail(w.id)}
                            disabled={busyAction === `resend-${w.id}`}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-300 hover:border-[#844AFB] text-slate-700 text-[11px] font-bold cursor-pointer"
                          >
                            <Mail size={12} />
                            <span>Resend Email</span>
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 3: PRIZES */}
      {activeTab === 'prizes' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <form
            onSubmit={handleSavePrize}
            className="lg:col-span-5 bg-white p-6 rounded-2xl border border-slate-200 shadow-xs space-y-4"
          >
            <div className="flex items-center justify-between">
              <h2 className="font-heading text-sm font-extrabold text-slate-900 flex items-center gap-2">
                <Plus size={16} className="text-[#844AFB]" />
                <span>{editingPrizeId ? 'Edit Prize' : 'Add / Set Rank Prize'}</span>
              </h2>
              {editingPrizeId && (
                <button
                  type="button"
                  onClick={() => {
                    setEditingPrizeId(undefined);
                    setPrizeDesc('');
                    setPrizeImageUrl('');
                  }}
                  className="text-xs font-bold text-[#844AFB] underline cursor-pointer"
                >
                  Cancel Edit
                </button>
              )}
            </div>

            <div className="grid grid-cols-2 gap-3 text-xs">
              <div>
                <label className="block font-bold text-slate-700 mb-1">Rank (1–3)</label>
                <select
                  value={prizeRank}
                  onChange={(e) => setPrizeRank(Number(e.target.value) as 1 | 2 | 3)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-slate-50 font-bold"
                >
                  <option value={1}>Rank #1 (Gold)</option>
                  <option value={2}>Rank #2 (Silver)</option>
                  <option value={3}>Rank #3 (Bronze)</option>
                </select>
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">Prize Type</label>
                <select
                  value={prizeType}
                  onChange={(e) =>
                    setPrizeType(e.target.value as 'coupon' | 'gift' | 'voucher')
                  }
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-slate-50 font-bold"
                >
                  <option value="coupon">Coupon (Auto-code)</option>
                  <option value="voucher">Voucher (Auto-code)</option>
                  <option value="gift">Physical Gift</option>
                </select>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3 text-xs">
              <div>
                <label className="block font-bold text-slate-700 mb-1">Value Unit</label>
                <select
                  value={discountMode}
                  onChange={(e) => setDiscountMode(e.target.value as 'fixed' | 'percentage')}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-slate-50 font-bold"
                >
                  <option value="fixed">Fixed Amount (₹)</option>
                  <option value="percentage">Percentage (%)</option>
                </select>
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">
                  Value ({discountMode === 'percentage' ? '%' : '₹'})
                </label>
                <input
                  type="number"
                  min={0}
                  required
                  value={prizeValueInput}
                  onChange={(e) => setPrizeValueInput(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-slate-50 font-mono"
                />
              </div>
            </div>

            <div className="text-xs">
              <label className="block font-bold text-slate-700 mb-1">Description</label>
              <textarea
                rows={2}
                required
                placeholder="e.g. ₹1,000 Store Discount Coupon valid for 30 days"
                value={prizeDesc}
                onChange={(e) => setPrizeDesc(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-slate-50"
              />
            </div>

            <div className="text-xs">
              <label className="block font-bold text-slate-700 mb-1">
                Image URL (Optional)
              </label>
              <input
                type="text"
                placeholder="https://... or /uploads/..."
                value={prizeImageUrl}
                onChange={(e) => setPrizeImageUrl(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-slate-50 font-mono"
              />
            </div>

            <label className="flex items-center gap-2 text-xs font-bold text-slate-700">
              <input
                type="checkbox"
                checked={prizeActive}
                onChange={(e) => setPrizeActive(e.target.checked)}
                className="w-4 h-4 accent-[#844AFB]"
              />
              <span>Active on public Hall of Makers page</span>
            </label>

            <Button
              type="submit"
              disabled={busyAction === 'prize'}
              className="w-full bg-[#844AFB] hover:bg-[#6721F2] text-white font-bold text-xs h-10 rounded-xl gap-2"
            >
              {busyAction === 'prize' ? (
                <Loader2 size={14} className="animate-spin" />
              ) : (
                <Save size={14} />
              )}
              <span>Save Prize</span>
            </Button>
          </form>

          <div className="lg:col-span-7 bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
            <div className="p-5 border-b border-slate-200">
              <h2 className="font-heading text-sm font-extrabold text-slate-900">
                Configured Rank 1–3 Prizes
              </h2>
              <p className="text-[11px] text-slate-500">
                Public Prizes section remains hidden until at least one prize is active.
              </p>
            </div>
            {data.prizes.length === 0 ? (
              <div className="p-10 text-center text-xs text-slate-500">
                No prizes configured yet. Add Rank 1–3 rewards using the form.
              </div>
            ) : (
              <div className="divide-y divide-slate-100">
                {data.prizes.map((p) => (
                  <div
                    key={p.id}
                    className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                  >
                    <div className="space-y-1">
                      <div className="flex items-center gap-2">
                        <span className="text-xs font-extrabold px-2.5 py-0.5 rounded-full bg-[#EEE8FA] text-[#844AFB]">
                          Rank #{p.rank}
                        </span>
                        <span className="text-[11px] font-bold uppercase text-slate-500">
                          {p.prize_type} &bull;{' '}
                          {p.discount_mode === 'percentage'
                            ? `${p.value}% OFF`
                            : formatRupees(p.value)}
                        </span>
                        <span
                          className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                            p.active
                              ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                              : 'bg-slate-100 text-slate-500 border border-slate-200'
                          }`}
                        >
                          {p.active ? 'ACTIVE' : 'INACTIVE'}
                        </span>
                      </div>
                      <p className="text-xs text-slate-700">{p.description}</p>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => {
                          setEditingPrizeId(p.id);
                          setPrizeRank(p.rank);
                          setPrizeType(p.prize_type);
                          setDiscountMode(p.discount_mode);
                          setPrizeValueInput(
                            p.discount_mode === 'percentage'
                              ? String(p.value)
                              : String(Math.round(p.value / 100))
                          );
                          setPrizeDesc(p.description);
                          setPrizeImageUrl(p.image_url);
                          setPrizeActive(p.active);
                        }}
                        className="px-3 py-1.5 rounded-lg border border-slate-300 text-xs font-bold text-slate-700 hover:border-[#844AFB] cursor-pointer"
                      >
                        Edit
                      </button>
                      <button
                        type="button"
                        onClick={() => handleTogglePrize(p.id, !p.active)}
                        disabled={busyAction === `toggle-${p.id}`}
                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-slate-300 text-xs font-bold text-slate-700 hover:border-[#844AFB] cursor-pointer"
                      >
                        <Power size={12} />
                        <span>{p.active ? 'Deactivate' : 'Activate'}</span>
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 4: SETTINGS */}
      {activeTab === 'settings' && (
        <form
          onSubmit={handleSaveSettings}
          className="max-w-xl bg-white p-6 rounded-2xl border border-slate-200 shadow-xs space-y-5"
        >
          <h2 className="font-heading text-sm font-extrabold text-slate-900">
            Leaderboard Configuration
          </h2>

          <label className="flex items-center justify-between p-4 rounded-xl bg-slate-50 border border-slate-200 cursor-pointer">
            <div>
              <p className="text-xs font-bold text-slate-900">Enable Hall of Makers</p>
              <p className="text-[11px] text-slate-500">
                Shows leaderboard at /hall-of-makers and Top Makers strip on homepage.
              </p>
            </div>
            <input
              type="checkbox"
              checked={isEnabled}
              onChange={(e) => setIsEnabled(e.target.checked)}
              className="w-5 h-5 accent-[#844AFB]"
            />
          </label>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
            <div>
              <label className="block font-bold text-slate-700 mb-1">
                Minimum Qualifying Spend (₹)
              </label>
              <input
                type="number"
                min={0}
                value={minQualifyingInr}
                onChange={(e) => setMinQualifyingInr(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-slate-50 font-mono"
              />
              <p className="text-[11px] text-slate-400 mt-1">Default 0 (any paid order counts).</p>
            </div>
            <div>
              <label className="block font-bold text-slate-700 mb-1">
                Return Window Before Finalizing (Days)
              </label>
              <input
                type="number"
                min={0}
                max={90}
                value={returnWindowDays}
                onChange={(e) => setReturnWindowDays(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-slate-50 font-mono"
              />
              <p className="text-[11px] text-slate-400 mt-1">Default 7 days after month ends.</p>
            </div>
          </div>

          <Button
            type="submit"
            disabled={busyAction === 'settings'}
            className="bg-[#844AFB] hover:bg-[#6721F2] text-white font-bold text-xs h-10 px-6 rounded-xl gap-2"
          >
            {busyAction === 'settings' ? (
              <Loader2 size={14} className="animate-spin" />
            ) : (
              <Save size={14} />
            )}
            <span>Save Settings</span>
          </Button>
        </form>
      )}
    </div>
  );
}

