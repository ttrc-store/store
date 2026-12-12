'use client';

import * as React from 'react';
import { Award, Check, Copy, Gift, Ticket } from 'lucide-react';
import type { WinnerBannerData } from '@/lib/leaderboard/service';

interface WinnerBannerProps {
  banner: WinnerBannerData;
  className?: string;
}

export function WinnerBanner({ banner, className = '' }: WinnerBannerProps) {
  const [copied, setCopied] = React.useState(false);

  const rewardLabel =
    banner.discount_mode === 'percentage'
      ? `${banner.value}% OFF`
      : banner.value > 0
      ? `₹${(banner.value / 100).toLocaleString('en-IN', { maximumFractionDigits: 0 })}`
      : banner.description;

  const handleCopy = async () => {
    if (!banner.coupon_code) return;
    try {
      await navigator.clipboard.writeText(banner.coupon_code);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Clipboard fallback ignored cleanly
    }
  };

  return (
    <div
      className={`rounded-2xl bg-gradient-to-r from-[#14141A] via-[#1E103D] to-[#2B125E] text-white p-5 sm:p-6 border border-[#844AFB]/40 shadow-lg ${className}`}
      role="region"
      aria-label="Maker of the Month Reward Banner"
    >
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="space-y-1.5">
          <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-[#844AFB]/30 border border-[#AF87F8]/40 text-[11px] font-bold text-[#E9DDFD] uppercase tracking-wider">
            <Award size={13} className="text-amber-300" />
            <span>
              Rank #{banner.rank} &bull; {banner.period_label}
            </span>
          </div>
          <h3 className="font-heading text-lg sm:text-xl font-extrabold text-white">
            You are a Maker of the Month! Your reward: {rewardLabel}
          </h3>
          <p className="text-xs sm:text-sm text-purple-100/90">
            {banner.description}
            {!banner.coupon_code && (
              <span className="ml-2 inline-flex items-center gap-1 font-semibold text-amber-300">
                <Gift size={13} /> Status: {banner.status.toUpperCase()}
              </span>
            )}
          </p>
        </div>

        {banner.coupon_code && (
          <div className="flex items-center gap-2.5 bg-white/10 border border-white/20 rounded-xl px-4 py-3 shrink-0">
            <Ticket size={18} className="text-amber-300 shrink-0" />
            <div>
              <p className="text-[10px] uppercase tracking-wider text-purple-200 font-bold">
                Reward Coupon Code
              </p>
              <p className="font-mono text-sm sm:text-base font-extrabold tracking-wider text-white">
                {banner.coupon_code}
              </p>
            </div>
            <button
              type="button"
              onClick={handleCopy}
              className="ml-2 px-3 py-1.5 rounded-lg bg-[#844AFB] hover:bg-[#6721F2] text-white text-xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer"
              aria-label="Copy reward coupon code"
            >
              {copied ? <Check size={14} /> : <Copy size={14} />}
              <span>{copied ? 'Copied' : 'Copy'}</span>
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

