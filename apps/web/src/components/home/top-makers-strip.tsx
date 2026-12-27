import * as React from 'react';
import Link from 'next/link';
import { Trophy, Crown, Medal, Award, ArrowRight, MapPin } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { getPublicHallOfMakersPayload } from '@/lib/leaderboard/service';
import { formatRupees } from '@/lib/utils';

export async function TopMakersStrip() {
  let payload;
  try {
    payload = await getPublicHallOfMakersPayload();
  } catch {
    return null;
  }

  // Hide strip completely when disabled or zero qualifying makers exist
  if (!payload.settings.is_enabled || payload.entries.length === 0) {
    return null;
  }

  const top3 = payload.entries.slice(0, 3);

  const badgeStyle = (rank: number) => {
    if (rank === 1) {
      return {
        ring: 'border-amber-300 bg-amber-50/40',
        pill: 'bg-amber-100 text-amber-800 border-amber-300',
        Icon: Crown,
        iconColor: 'text-amber-500',
      };
    }
    if (rank === 2) {
      return {
        ring: 'border-slate-300 bg-slate-50/70',
        pill: 'bg-slate-100 text-slate-700 border-slate-300',
        Icon: Medal,
        iconColor: 'text-slate-500',
      };
    }
    return {
      ring: 'border-orange-200 bg-orange-50/40',
      pill: 'bg-orange-100 text-orange-800 border-orange-300',
      Icon: Award,
      iconColor: 'text-orange-600',
    };
  };

  return (
    <section
      className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8"
      aria-label="Top Makers of the Month"
    >
      <div className="rounded-3xl bg-white border border-[#E5E7EB] p-6 sm:p-8 shadow-xs space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-[#844AFB]">
              <Trophy size={14} />
              <span>{payload.activePeriod.label} Leaderboard</span>
            </div>
            <h2 className="font-heading text-xl sm:text-2xl font-extrabold text-[#14141A]">
              Top Makers
            </h2>
          </div>

          <Link href="/hall-of-makers">
            <Button
              variant="outline"
              size="sm"
              className="gap-2 border-[#E5E7EB] hover:border-[#844AFB] text-[#14141A] hover:text-[#844AFB] font-bold text-xs rounded-xl h-10 px-4"
            >
              <span>View Hall of Makers</span>
              <ArrowRight size={14} />
            </Button>
          </Link>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {top3.map((entry) => {
            const style = badgeStyle(entry.rank);
            const Icon = style.Icon;
            return (
              <div
                key={entry.public_customer_id}
                className={`p-4 sm:p-5 rounded-2xl border ${style.ring} flex items-center justify-between gap-3 transition-transform hover:-translate-y-0.5`}
              >
                <div className="flex items-center gap-3 min-w-0">
                  <div
                    className={`w-10 h-10 rounded-xl border flex items-center justify-center shrink-0 ${style.pill}`}
                  >
                    <Icon size={18} className={style.iconColor} />
                  </div>
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="text-[11px] font-extrabold text-[#844AFB]">
                        #{entry.rank}
                      </span>
                      <span className="font-mono text-sm font-extrabold text-[#14141A] truncate">
                        {entry.public_customer_id}
                      </span>
                    </div>
                    <p className="text-xs text-[#6B7280] flex items-center gap-1 mt-0.5 truncate">
                      <MapPin size={11} className="shrink-0" />
                      <span>{entry.city || 'India'}</span>
                    </p>
                  </div>
                </div>

                <div className="text-right shrink-0">
                  <p className="font-heading text-base font-extrabold text-[#14141A] tabular-nums">
                    {formatRupees(entry.total_purchase_value)}
                  </p>
                  <p className="text-[10px] text-[#6B7280] uppercase font-semibold">Spent</p>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
}

