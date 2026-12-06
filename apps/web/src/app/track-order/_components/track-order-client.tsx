'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import {
  Search,
  Box,
  Package,
  Truck,
  ArrowRight,
  AlertTriangle,
  CheckCircle2,
  Loader2,
  ExternalLink,
  ShieldCheck,
  User,
} from 'lucide-react';

export interface RecentPrintSummary {
  id: string;
  requestNumber: string;
  filename: string;
  material: string;
  color: string;
  quantity: number;
  quotationStatus: string;
  productionStatus: string;
  createdAt: string;
}

export interface RecentOrderSummary {
  id: string;
  orderNumber: string;
  status: string;
  totalPaise: number;
  itemCount: number;
  createdAt: string;
}

type TrackLookupResponse =
  | {
      found: true;
      kind: 'print_request';
      result: {
        id: string;
        referenceNumber: string;
        quotationStatus: string;
        productionStatus: string;
        filename: string;
        format: string;
        material: string;
        color: string;
        quantity: number;
        city: string;
        createdAt: string;
        trackingUrl: string;
      };
    }
  | {
      found: true;
      kind: 'store_order';
      result: {
        id: string;
        referenceNumber: string;
        status: string;
        paymentStatus: string;
        paymentMethod: string;
        totalPaise: number;
        itemCount: number;
        trackingNumber?: string;
        courierTrackingUrl?: string;
        createdAt: string;
        trackingUrl: string;
      };
    };

interface TrackOrderClientProps {
  initialRef?: string;
  userEmail?: string | null;
  recentPrintRequests: RecentPrintSummary[];
  recentOrders: RecentOrderSummary[];
}

export function TrackOrderClient({
  initialRef = '',
  userEmail = null,
  recentPrintRequests,
  recentOrders,
}: TrackOrderClientProps) {
  const [referenceNumber, setReferenceNumber] = useState(initialRef);
  const [contact, setContact] = useState(userEmail || '');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [lookupResult, setLookupResult] = useState<TrackLookupResponse | null>(null);

  const handleLookup = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLookupResult(null);

    if (!referenceNumber.trim() || !contact.trim()) {
      setError('Please enter both your Reference / Order ID and your Email or 10-digit Mobile number.');
      return;
    }

    setLoading(true);
    try {
      const res = await fetch('/api/track-order', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          referenceNumber: referenceNumber.trim(),
          contact: contact.trim(),
        }),
      });
      const json = (await res.json()) as TrackLookupResponse & { error?: string };
      if (!res.ok) {
        throw new Error(json.error || 'No matching order or 3D print request found.');
      }
      setLookupResult(json);
    } catch (err: unknown) {
      setError(
        err instanceof Error
          ? err.message
          : 'Unable to verify tracking details. Please try again.'
      );
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-[80vh] bg-[#F7F7F8] py-10 px-4 sm:px-6 lg:px-8">
      <div className="max-w-4xl mx-auto space-y-8">
        {/* Page Header */}
        <div className="text-center space-y-2">
          <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#EEE8FA] border border-[#AF87F8]/40 text-[#844AFB] text-[11px] font-bold uppercase tracking-wider">
            <Truck className="w-3.5 h-3.5" />
            <span>Unified Order &amp; 3D Print Tracker</span>
          </span>
          <h1 className="font-heading text-2xl sm:text-3xl font-extrabold text-slate-900 tracking-tight">
            Track Your Order or 3D Print Quote
          </h1>
          <p className="text-xs sm:text-sm text-slate-600 max-w-xl mx-auto">
            No login required. Enter your 3D Print Reference (e.g.{' '}
            <code className="font-mono font-bold text-[#844AFB]">TTRC-3DP-2026-0001</code>) or Store Order Number along with your Email or Mobile number.
          </p>
        </div>

        {/* Lookup Card */}
        <div className="bg-white border border-slate-200 rounded-2xl p-6 sm:p-8 shadow-xs">
          <form onSubmit={handleLookup} className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label
                  htmlFor="track-ref"
                  className="block text-xs font-bold text-slate-700 mb-1.5"
                >
                  Order / 3D Print Reference ID <span className="text-[#844AFB]">*</span>
                </label>
                <input
                  id="track-ref"
                  type="text"
                  required
                  value={referenceNumber}
                  onChange={(e) => setReferenceNumber(e.target.value)}
                  placeholder="e.g. TTRC-3DP-2026-0001 or TTRC/26-27/000123"
                  className="w-full h-11 px-3.5 rounded-xl bg-slate-50 border border-slate-300 text-xs sm:text-sm text-slate-900 font-mono focus:outline-none focus:border-[#844AFB] focus:ring-1 focus:ring-[#844AFB]"
                />
              </div>

              <div>
                <label
                  htmlFor="track-contact"
                  className="block text-xs font-bold text-slate-700 mb-1.5"
                >
                  Email Address or 10-Digit Mobile <span className="text-[#844AFB]">*</span>
                </label>
                <input
                  id="track-contact"
                  type="text"
                  required
                  value={contact}
                  onChange={(e) => setContact(e.target.value)}
                  placeholder="you@domain.com or 9876543210"
                  className="w-full h-11 px-3.5 rounded-xl bg-slate-50 border border-slate-300 text-xs sm:text-sm text-slate-900 focus:outline-none focus:border-[#844AFB] focus:ring-1 focus:ring-[#844AFB]"
                />
              </div>
            </div>

            {error && (
              <div className="p-3.5 rounded-xl bg-red-50 border border-red-200 text-xs text-red-700 font-semibold flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 shrink-0" />
                <span>{error}</span>
              </div>
            )}

            <button
              type="submit"
              disabled={loading}
              className="w-full h-11 bg-[#844AFB] hover:bg-[#6721F2] text-white font-bold text-xs sm:text-sm rounded-xl shadow-md flex items-center justify-center gap-2 transition-colors disabled:opacity-60 cursor-pointer"
            >
              {loading ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Verifying Reference...</span>
                </>
              ) : (
                <>
                  <Search className="w-4 h-4" />
                  <span>Track Live Status</span>
                </>
              )}
            </button>
          </form>

          {/* Lookup Match Result Card */}
          {lookupResult && lookupResult.found && (
            <div className="mt-6 pt-6 border-t border-slate-100">
              {lookupResult.kind === 'print_request' ? (
                <div className="p-5 rounded-xl bg-[#EEE8FA]/60 border border-[#AF87F8]/50 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div className="space-y-1.5">
                    <div className="flex items-center gap-2 flex-wrap">
                      <CheckCircle2 className="w-4 h-4 text-[#844AFB]" />
                      <strong className="text-sm font-extrabold text-slate-900 font-mono">
                        {lookupResult.result.referenceNumber}
                      </strong>
                      <span className="px-2 py-0.5 rounded-full text-[10px] font-bold uppercase bg-white text-[#844AFB] border border-[#AF87F8]/40">
                        Quote: {lookupResult.result.quotationStatus.replace(/_/g, ' ')}
                      </span>
                      <span className="px-2 py-0.5 rounded-full text-[10px] font-bold uppercase bg-white text-slate-700 border border-slate-200">
                        Prod: {lookupResult.result.productionStatus.replace(/_/g, ' ')}
                      </span>
                    </div>
                    <p className="text-xs text-slate-700">
                      <strong>{lookupResult.result.filename}</strong> ({lookupResult.result.format}) &bull;{' '}
                      {lookupResult.result.material} ({lookupResult.result.color}) &bull; Qty:{' '}
                      {lookupResult.result.quantity}
                    </p>
                    <p className="text-[11px] text-slate-500">
                      Destination: {lookupResult.result.city} &bull; Submitted{' '}
                      {new Date(lookupResult.result.createdAt).toLocaleDateString('en-IN', {
                        dateStyle: 'medium',
                      })}
                    </p>
                  </div>

                  <Link
                    href={lookupResult.result.trackingUrl}
                    className="px-5 py-2.5 bg-[#844AFB] hover:bg-[#6721F2] text-white text-xs font-bold rounded-xl shadow-sm inline-flex items-center justify-center gap-1.5 shrink-0 transition-colors"
                  >
                    <span>Open 3D Print Tracker</span>
                    <ArrowRight className="w-4 h-4" />
                  </Link>
                </div>
              ) : (
                <div className="p-5 rounded-xl bg-slate-50 border border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div className="space-y-1.5">
                    <div className="flex items-center gap-2 flex-wrap">
                      <CheckCircle2 className="w-4 h-4 text-[#844AFB]" />
                      <strong className="text-sm font-extrabold text-slate-900 font-mono">
                        {lookupResult.result.referenceNumber}
                      </strong>
                      <span className="px-2 py-0.5 rounded-full text-[10px] font-bold uppercase bg-[#EEE8FA] text-[#844AFB]">
                        {lookupResult.result.status}
                      </span>
                    </div>
                    <p className="text-xs text-slate-700">
                      {lookupResult.result.itemCount} Item(s) &bull; Total: ₹
                      {(lookupResult.result.totalPaise / 100).toLocaleString('en-IN', {
                        minimumFractionDigits: 2,
                      })}
                    </p>
                    {lookupResult.result.trackingNumber && (
                      <p className="text-[11px] text-slate-500 font-mono">
                        AWB Tracking: {lookupResult.result.trackingNumber}
                      </p>
                    )}
                  </div>

                  <Link
                    href={lookupResult.result.trackingUrl}
                    className="px-5 py-2.5 bg-[#844AFB] hover:bg-[#6721F2] text-white text-xs font-bold rounded-xl shadow-sm inline-flex items-center justify-center gap-1.5 shrink-0 transition-colors"
                  >
                    <span>View Order Details</span>
                    <ArrowRight className="w-4 h-4" />
                  </Link>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Logged-in User Quick Access OR Login Prompt */}
        {userEmail ? (
          <div className="space-y-6">
            <div className="flex items-center justify-between px-1">
              <div className="flex items-center gap-2 text-xs text-slate-600">
                <User className="w-4 h-4 text-[#844AFB]" />
                <span>
                  Signed in as <strong className="text-slate-900">{userEmail}</strong>
                </span>
              </div>
              <Link href="/account/print-requests" className="text-xs font-bold text-[#844AFB] hover:underline">
                View All in Account &rarr;
              </Link>
            </div>

            {recentPrintRequests.length > 0 && (
              <div className="bg-white border border-slate-200 rounded-2xl p-6 shadow-xs space-y-4">
                <h2 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                  <Box className="w-4 h-4 text-[#844AFB]" />
                  <span>Your Recent 3D Print Requests</span>
                </h2>
                <div className="divide-y divide-slate-100">
                  {recentPrintRequests.map((pr) => (
                    <div
                      key={pr.id}
                      className="py-3 first:pt-0 last:pb-0 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                    >
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="font-mono text-xs font-bold text-slate-900">
                            {pr.requestNumber}
                          </span>
                          <span className="px-2 py-0.5 rounded-full text-[10px] font-bold uppercase bg-[#EEE8FA] text-[#844AFB]">
                            {pr.quotationStatus.replace(/_/g, ' ')}
                          </span>
                        </div>
                        <p className="text-xs text-slate-600 mt-0.5">
                          {pr.filename} &bull; {pr.material} ({pr.color}) &times; {pr.quantity}
                        </p>
                      </div>
                      <Link
                        href={`/3d-printing/quote/${pr.id}`}
                        className="px-3.5 py-2 bg-slate-100 hover:bg-[#844AFB] hover:text-white text-slate-700 text-xs font-bold rounded-xl transition-colors inline-flex items-center gap-1.5 self-start sm:self-auto"
                      >
                        <span>Track</span>
                        <ExternalLink className="w-3.5 h-3.5" />
                      </Link>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {recentOrders.length > 0 && (
              <div className="bg-white border border-slate-200 rounded-2xl p-6 shadow-xs space-y-4">
                <h2 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                  <Package className="w-4 h-4 text-[#844AFB]" />
                  <span>Your Recent Store Orders</span>
                </h2>
                <div className="divide-y divide-slate-100">
                  {recentOrders.map((ord) => (
                    <div
                      key={ord.id}
                      className="py-3 first:pt-0 last:pb-0 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                    >
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="font-mono text-xs font-bold text-slate-900">
                            {ord.orderNumber}
                          </span>
                          <span className="px-2 py-0.5 rounded-full text-[10px] font-bold uppercase bg-slate-100 text-slate-700">
                            {ord.status}
                          </span>
                        </div>
                        <p className="text-xs text-slate-600 mt-0.5">
                          {ord.itemCount} Item(s) &bull; ₹{(ord.totalPaise / 100).toLocaleString('en-IN', { minimumFractionDigits: 2 })}
                        </p>
                      </div>
                      <Link
                        href={`/orders/${encodeURIComponent(ord.orderNumber)}`}
                        className="px-3.5 py-2 bg-slate-100 hover:bg-[#844AFB] hover:text-white text-slate-700 text-xs font-bold rounded-xl transition-colors inline-flex items-center gap-1.5 self-start sm:self-auto"
                      >
                        <span>Track</span>
                        <ExternalLink className="w-3.5 h-3.5" />
                      </Link>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        ) : (
          <div className="bg-white border border-slate-200 rounded-2xl p-5 shadow-xs flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="flex items-start gap-3">
              <div className="p-2.5 rounded-xl bg-[#EEE8FA] text-[#844AFB] shrink-0">
                <ShieldCheck className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-xs sm:text-sm font-bold text-slate-900">
                  Have a TTRC Store account?
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Sign in with the same email address to view all your past store orders and 3D print quotations automatically in one place.
                </p>
              </div>
            </div>
            <Link
              href="/login?redirectTo=/track-order"
              className="px-4 py-2.5 bg-slate-900 hover:bg-black text-white text-xs font-bold rounded-xl transition-colors text-center shrink-0"
            >
              Sign In to Account
            </Link>
          </div>
        )}
      </div>
    </div>
  );
}

