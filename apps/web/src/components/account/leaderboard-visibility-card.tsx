'use client';

import * as React from 'react';
import Link from 'next/link';
import { Trophy, Eye, EyeOff, Loader2, ExternalLink } from 'lucide-react';
import { toggleLeaderboardVisibilityAction } from '@/actions/leaderboard';

interface LeaderboardVisibilityCardProps {
  publicCustomerId: string;
  initialShowOnLeaderboard: boolean;
}

export function LeaderboardVisibilityCard({
  publicCustomerId,
  initialShowOnLeaderboard,
}: LeaderboardVisibilityCardProps) {
  const [show, setShow] = React.useState(initialShowOnLeaderboard);
  const [saving, setSaving] = React.useState(false);
  const [feedback, setFeedback] = React.useState<string | null>(null);
  const [error, setError] = React.useState<string | null>(null);

  const handleToggle = async () => {
    const next = !show;
    setSaving(true);
    setFeedback(null);
    setError(null);
    const res = await toggleLeaderboardVisibilityAction(next);
    if ('error' in res && res.error) {
      setError(res.error);
    } else {
      setShow(next);
      setFeedback(
        next
          ? 'Your anonymous Maker ID is now visible on the Hall of Makers leaderboard.'
          : 'You have opted out of the public Hall of Makers leaderboard.'
      );
    }
    setSaving(false);
  };

  return (
    <div className="p-5 sm:p-6 rounded-2xl bg-white border border-slate-200 shadow-sm space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <Trophy size={18} className="text-[#844AFB]" />
            <h3 className="font-heading text-sm sm:text-base font-bold text-slate-900">
              Hall of Makers Leaderboard Visibility
            </h3>
            <span className="font-mono text-xs px-2.5 py-0.5 rounded-md bg-[#EEE8FA] text-[#844AFB] font-bold border border-purple-200">
              Maker ID: {publicCustomerId}
            </span>
          </div>
          <p className="text-xs text-slate-500 leading-relaxed">
            Your public Maker ID ({publicCustomerId}) and city are the only details ever shown on the monthly leaderboard—never your name, email, or phone.
          </p>
        </div>

        <button
          type="button"
          role="switch"
          aria-checked={show}
          onClick={handleToggle}
          disabled={saving}
          className={`shrink-0 inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-bold border transition-all cursor-pointer disabled:opacity-50 ${
            show
              ? 'bg-[#844AFB] hover:bg-[#6721F2] text-white border-[#844AFB]'
              : 'bg-slate-100 hover:bg-slate-200 text-slate-700 border-slate-300'
          }`}
        >
          {saving ? (
            <Loader2 size={14} className="animate-spin" />
          ) : show ? (
            <Eye size={14} />
          ) : (
            <EyeOff size={14} />
          )}
          <span>
            {saving
              ? 'Updating...'
              : show
              ? 'Visible on Leaderboard'
              : 'Hidden (Opted Out)'}
          </span>
        </button>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-slate-100 text-xs">
        <label className="flex items-center gap-2 font-semibold text-slate-700 cursor-pointer">
          <input
            type="checkbox"
            checked={show}
            onChange={handleToggle}
            disabled={saving}
            className="w-4 h-4 accent-[#844AFB] rounded cursor-pointer"
          />
          <span>Show me on the Hall of Makers leaderboard</span>
        </label>

        <Link
          href="/hall-of-makers"
          className="text-[#844AFB] hover:underline font-bold inline-flex items-center gap-1"
        >
          <span>View Hall of Makers</span>
          <ExternalLink size={12} />
        </Link>
      </div>

      {feedback && (
        <p className="text-xs font-semibold text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-xl px-3 py-2">
          {feedback}
        </p>
      )}
      {error && (
        <p className="text-xs font-semibold text-red-600 bg-red-50 border border-red-200 rounded-xl px-3 py-2">
          {error}
        </p>
      )}
    </div>
  );
}

