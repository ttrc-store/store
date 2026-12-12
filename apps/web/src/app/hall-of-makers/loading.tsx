export default function HallOfMakersLoading() {
  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-10 space-y-8 animate-pulse">
      <div className="h-44 rounded-3xl bg-slate-100" />
      <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
        <div className="h-48 rounded-2xl bg-slate-100" />
        <div className="h-52 rounded-2xl bg-slate-100" />
        <div className="h-48 rounded-2xl bg-slate-100" />
      </div>
      <div className="h-64 rounded-2xl bg-slate-100" />
    </div>
  );
}

