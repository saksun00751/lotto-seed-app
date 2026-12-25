"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useTranslation } from "@/lib/i18n/useTranslation";

interface YeekeeRound {
  market_id: number;
  draw_id: number;
  round_id: number;
  round_no: number;
  bet_open_at: string;
  bet_close_at: string;
  shoot_open_at: string;
  shoot_close_at: string;
  result_compute_at: string;
  status: string;
  is_open_for_play: boolean;
  is_final: boolean;
  server_time?: string;
}

interface YeekeeRoundsResponse {
  success: boolean;
  data?: {
    market_id: number;
    draw_date: string;
    count: number;
    items: YeekeeRound[];
  };
}

interface Props {
  marketId: number;
  marketName: string;
  logo?: string;
  locale: string;
  groupId: number;
}

interface LottoPackage {
  id: number;
  name: string;
  image?: string;
  is_active?: boolean;
}

const API_ORIGIN = (() => {
  const s = process.env.NEXT_PUBLIC_STORAGE_URL ?? "";
  try { return new URL(s).origin; } catch { return ""; }
})();

function resolveImage(path?: string): string | undefined {
  if (!path) return undefined;
  if (path.startsWith("http")) return path;
  return API_ORIGIN ? `${API_ORIGIN}${path}` : path;
}

function bkkToMs(dt: string): number {
  return new Date(dt.replace(" ", "T") + "+07:00").getTime();
}

function hhmm(dt: string): string {
  return dt.slice(11, 16);
}

function formatCountdown(ms: number): string {
  if (ms <= 0) return "00:00";
  const total = Math.floor(ms / 1000);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  if (h > 0) return `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

export default function YeekeeRoundsBoard({ marketId, marketName, logo, locale, groupId }: Props) {
  const router = useRouter();
  const t = useTranslation("category");
  const [rounds, setRounds] = useState<YeekeeRound[] | null>(null);
  const [drawDate, setDrawDate] = useState<string>("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [now, setNow] = useState<number>(() => Date.now());
  const [selectedRoundNo, setSelectedRoundNo] = useState<number | null>(null);
  const [resultByRound, setResultByRound] = useState<Record<number, { top_3: string; bottom_2: string } | { error: string } | "loading">>({});
  const [popupOpen, setPopupOpen] = useState(false);
  const [sheetView, setSheetView] = useState<"detail" | "packages">("detail");
  const [packages, setPackages] = useState<LottoPackage[]>([]);
  const [packagesLoading, setPackagesLoading] = useState(false);
  const [packagePicking, setPackagePicking] = useState(false);
  const [packageError, setPackageError] = useState<string | null>(null);
  const userPickedRef = useRef(false);

  const fetchRounds = useCallback(async () => {
    try {
      const res = await fetch(`/api/lotto/yeekee/${marketId}/rounds`, { cache: "no-store" });
      const json: YeekeeRoundsResponse = await res.json();
      if (!json.success || !json.data) {
        setError(json && (json as { message?: string }).message ? String((json as { message?: string }).message) : t.yeekeeLoadFailed);
        return;
      }
      setRounds(json.data.items);
      setDrawDate(json.data.draw_date);
      const sv = json.data.items[0]?.server_time;
      if (sv) setNow(bkkToMs(sv));
      setError(null);
    } catch {
      setError(t.yeekeeNetworkFailed);
    } finally {
      setLoading(false);
    }
  }, [marketId, t]);

  useEffect(() => {
    fetchRounds();
    const refresh = setInterval(fetchRounds, 60_000);
    const tick = setInterval(() => setNow((n) => n + 1000), 1000);
    return () => {
      clearInterval(refresh);
      clearInterval(tick);
    };
  }, [fetchRounds]);

  const currentRoundNo = useMemo(() => {
    if (!rounds) return null;
    const live = rounds.find((r) => r.is_open_for_play && bkkToMs(r.bet_close_at) > now);
    if (live) return live.round_no;
    const upcoming = rounds.find((r) => bkkToMs(r.bet_close_at) > now);
    return upcoming?.round_no ?? null;
  }, [rounds, now]);

  // Default selected = current round เมื่อยังไม่ได้เลือกเอง
  useEffect(() => {
    if (!userPickedRef.current && currentRoundNo != null) {
      setSelectedRoundNo(currentRoundNo);
    }
  }, [currentRoundNo]);

const stats = useMemo(() => {
    if (!rounds) return { total: 0, finished: 0, open: 0, upcoming: 0 };
    let finished = 0, open = 0, upcoming = 0;
    for (const r of rounds) {
      if (r.is_final) finished++;
      else if (r.is_open_for_play && bkkToMs(r.bet_close_at) > now) open++;
      else upcoming++;
    }
    return { total: rounds.length, finished, open, upcoming };
  }, [rounds, now]);

  const fetchResultProof = useCallback(async (roundId: number) => {
    setResultByRound((prev) => (prev[roundId] ? prev : { ...prev, [roundId]: "loading" }));
    try {
      const res = await fetch(`/api/v1/lotto/yeekee/rounds/${roundId}/result-proof`, { cache: "no-store" });
      const json = await res.json();
      const payload = json?.data?.proof?.result_payload;
      if (json?.success && payload && (payload.top_3 || payload.bottom_2)) {
        setResultByRound((prev) => ({ ...prev, [roundId]: { top_3: String(payload.top_3 ?? ""), bottom_2: String(payload.bottom_2 ?? "") } }));
      } else {
        const msg = String(json?.message ?? t.yeekeeResultLoadFailed);
        setResultByRound((prev) => ({ ...prev, [roundId]: { error: msg } }));
      }
    } catch {
      setResultByRound((prev) => ({ ...prev, [roundId]: { error: t.yeekeeNetworkFailed } }));
    }
  }, [t]);

  const selectedRound = useMemo(
    () => rounds?.find((r) => r.round_no === selectedRoundNo) ?? null,
    [rounds, selectedRoundNo],
  );

  const selectedInfo = useMemo(() => {
    if (!selectedRound) return null;
    const closeMs = bkkToMs(selectedRound.bet_close_at);
    const isLive = selectedRound.is_open_for_play && closeMs > now;
    const isFinished = selectedRound.is_final || closeMs <= now;
    const remaining = closeMs - now;
    let label = t.yeekeeBadgeWaiting;
    let badgeCls = "bg-surface-subtle text-ui-text-soft";
    if (isLive) { label = t.yeekeeBadgeOpen; badgeCls = "bg-emerald-100 text-ui-status-success"; }
    else if (isFinished) {
      label = selectedRound.status === "voided" ? t.yeekeeBadgeVoided : t.yeekeeBadgeClosed;
      badgeCls = "bg-surface-subtle text-ui-text-muted";
    }
    return { closeMs, isLive, isFinished, remaining, label, badgeCls };
  }, [selectedRound, now, t]);

  const selectorSeqRef = useRef(0);

  const closeSheet = useCallback(() => {
    selectorSeqRef.current += 1;
    setPopupOpen(false);
    setSheetView("detail");
    setPackageError(null);
  }, []);

  const pickPackage = useCallback(async (packageId: number) => {
    if (!selectedRound) return;
    setPackagePicking(true);
    setPackageError(null);
    try {
      const res = await fetch(`/api/lotto/groups/${groupId}/select-package`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ package_id: packageId }),
      });
      const json = await res.json();
      if (!json?.success) {
        const msg = typeof json?.message === "string" && json.message.trim()
          ? json.message.trim()
          : t.noPackage;
        setPackageError(msg);
        setSheetView("packages");
        return;
      }
      router.push(`/${locale}/bet/${selectedRound.draw_id}/${selectedRound.round_id}/${packageId}`);
    } catch {
      setPackageError(t.noPackage);
      setSheetView("packages");
    } finally {
      setPackagePicking(false);
    }
  }, [groupId, locale, router, selectedRound, t]);

  const openPackageSelector = useCallback(async () => {
    if (!selectedRound || !selectedInfo?.isLive) return;
    if (selectedInfo.closeMs <= Date.now()) {
      setPackageError(t.closedRefreshing);
      fetchRounds();
      return;
    }
    setPackageError(null);
    // มี package เดียว เลือกให้อัตโนมัติ ไม่ต้องเปิดหน้าเลือก
    if (packages.length === 1) {
      await pickPackage(packages[0].id);
      return;
    }
    if (packages.length > 1) {
      setSheetView("packages");
      return;
    }
    const seq = selectorSeqRef.current;

    setPackagesLoading(true);
    try {
      const res = await fetch(`/api/lotto/groups/${groupId}/packages`);
      const json = await res.json();
      const all: LottoPackage[] = Array.isArray(json?.data) ? json.data : [];
      const active = all.filter((p) => p.is_active !== false);
      // ผู้ใช้ปิด popup หรือเปลี่ยนรอบระหว่างโหลด
      if (seq !== selectorSeqRef.current) return;
      if (active.length === 0) {
        setPackageError(t.noPackage);
        setSheetView("packages");
        return;
      }
      setPackages(active);
      if (active.length === 1) {
        await pickPackage(active[0].id);
        return;
      }
      setSheetView("packages");
    } catch {
      setPackageError(t.noPackage);
      setSheetView("packages");
    } finally {
      setPackagesLoading(false);
    }
  }, [fetchRounds, groupId, packages, pickPackage, selectedInfo, selectedRound, t]);

  return (
    <section className="bg-surface-card rounded-2xl border border-ui-border shadow-card overflow-hidden">
      <div className="bg-gradient-to-r from-violet-600 to-fuchsia-500 px-4 py-3 flex items-center gap-3">
        {logo ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={logo} alt={marketName} className="w-8 h-8 rounded-lg object-cover bg-white/20" />
        ) : (
          <span className="text-xl">⚡</span>
        )}
        <div className="flex-1 min-w-0">
          <h2 className="text-[15px] font-bold text-ui-text-inverse tracking-tight truncate">{marketName}</h2>
          <p className="text-[12px] text-ui-text-inverse/80 leading-tight">
            {drawDate || "—"} · {t.yeekeeRoundsCount.replace("{n}", String(stats.total))} 
          </p>
          <div className="mt-1.5 flex flex-wrap items-center gap-1 sm:hidden text-[11px] font-semibold text-ui-text-inverse/90">
            <span className="rounded-full bg-white/20 px-2 py-0.5">{t.yeekeeStatsOpen.replace("{n}", String(stats.open))}</span>
            <span className="rounded-full bg-white/10 px-2 py-0.5">{t.yeekeeStatsUpcoming.replace("{n}", String(stats.upcoming))}</span>
            <span className="rounded-full bg-black/20 px-2 py-0.5">{t.yeekeeStatsFinished.replace("{n}", String(stats.finished))}</span>
          </div>
        </div>
        <div className="hidden sm:flex items-center gap-2 text-[14px] font-semibold text-ui-text-inverse/90">
          <span className="bg-white/20 rounded-full px-2 py-0.5">{t.yeekeeStatsOpen.replace("{n}", String(stats.open))}</span>
          <span className="bg-white/10 rounded-full px-2 py-0.5">{t.yeekeeStatsUpcoming.replace("{n}", String(stats.upcoming))}</span>
          <span className="bg-black/20 rounded-full px-2 py-0.5">{t.yeekeeStatsFinished.replace("{n}", String(stats.finished))}</span>
        </div>
      </div>

      <div className="p-3 space-y-3">
        {loading && <div className="h-[92px] flex items-center justify-center text-[13px] text-ui-text-muted">{t.yeekeeLoadingRounds}</div>}
        {error && !loading && <div className="h-[92px] flex items-center justify-center text-[13px] text-ui-status-error">{error}</div>}

        {!loading && !error && rounds && (
          <div className="grid grid-cols-[repeat(auto-fill,minmax(2.75rem,1fr))] gap-2">
            {rounds.map((r) => {
              const closeMs = bkkToMs(r.bet_close_at);
              const isLive = r.is_open_for_play && closeMs > now;
              const isCurrent = r.round_no === currentRoundNo;
              const isSelected = r.round_no === selectedRoundNo;
              const isFinished = r.is_final || closeMs <= now;
              const isUpcoming = !isLive && !isFinished;
              const isResulted = r.status === "resulted";

              const baseCls =
                "min-h-11 aspect-square w-full rounded-lg border flex items-center justify-center text-[14px] font-bold tabular-nums transition-all";
              let stateCls = "";
              if (isCurrent && isLive) {
                stateCls = "bg-ui-status-success border-emerald-600 text-ui-text-inverse shadow-md";
              } else if (isLive) {
                stateCls = "border-emerald-300 text-ui-status-success hover:bg-emerald-50";
              } else if (isUpcoming) {
                stateCls = "border-transparent text-ui-text-soft hover:border-ui-selected-border/40";
              } else if (isResulted) {
                stateCls = "border-violet-400 bg-violet-50 text-violet-700 hover:bg-violet-100";
              } else {
                stateCls = "border-transparent text-ui-text-muted opacity-50 hover:opacity-80";
              }
              const selectedRing = isSelected ? " ring-2 ring-violet-500 ring-offset-1 scale-110" : "";

              const title = `${t.yeekeeRoundShort.replace("{n}", String(r.round_no))} · ${t.yeekeeBetCloseShort.replace("{time}", hhmm(r.bet_close_at))}`;

              return (
                <button
                  key={r.round_id}
                  type="button"
                  data-round={r.round_no}
                  onClick={() => {
                    userPickedRef.current = true;
                    selectorSeqRef.current += 1;
                    setSelectedRoundNo(r.round_no);
                    setSheetView("detail");
                    setPackageError(null);
                    setPopupOpen(true);
                    if (isFinished && r.status !== "voided" && !resultByRound[r.round_id]) {
                      fetchResultProof(r.round_id);
                    }
                  }}
                  className={baseCls + " " + stateCls + selectedRing + " active:scale-95"}
                  aria-label={title}
                  aria-pressed={isSelected}
                  title={title}
                >
                  {r.round_no}
                </button>
              );
            })}
          </div>
        )}

        {/* กล่องนับถอยหลังของรอบที่เลือก (popup เมื่อ user กดเลือก) */}
        {selectedRound && selectedInfo && popupOpen && (
          <div
            className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/50 backdrop-blur-sm px-0 sm:px-4"
            onClick={(e) => { if (e.currentTarget === e.target) closeSheet(); }}
            role="dialog"
            aria-modal="true"
            aria-label={sheetView === "packages" ? t.selectPackage : t.yeekeeRoundFmt.replace("{n}", String(selectedRound.round_no))}
          >
            <div className="bg-surface-card w-full sm:max-w-md rounded-t-3xl sm:rounded-2xl overflow-hidden shadow-2xl max-h-[90vh] flex flex-col">
              <div className="relative flex items-center justify-center px-4 pt-4 pb-2 flex-shrink-0 sm:justify-end">
                <div className="w-10 h-1 bg-ui-border rounded-full sm:hidden" />
                <button
                  type="button"
                  onClick={closeSheet}
                  className="absolute right-4 top-2.5 flex w-9 h-9 rounded-full bg-surface-subtle items-center justify-center text-ui-text-soft hover:bg-ui-border/40 transition-colors sm:hidden"
                  aria-label="close"
                >
                  <svg className="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
                    <path d="M18 6L6 18M6 6l12 12" strokeLinecap="round" />
                  </svg>
                </button>
                <button
                  type="button"
                  onClick={closeSheet}
                  className="hidden sm:flex w-8 h-8 rounded-full bg-surface-subtle items-center justify-center text-ui-text-soft hover:bg-ui-border/40 transition-colors ml-auto"
                  aria-label="close"
                >
                  <svg className="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
                    <path d="M18 6L6 18M6 6l12 12" strokeLinecap="round" />
                  </svg>
                </button>
              </div>
              <div className="overflow-y-auto px-3 pb-4">
          {sheetView === "detail" ? (
          <div className="rounded-xl border border-ui-border bg-gradient-to-br from-violet-50 to-fuchsia-50 px-3 py-3 flex flex-col items-center gap-2">
            <div className="w-full flex items-center justify-between gap-2 flex-wrap">
              <div className="flex items-center gap-2">
                <span className="text-[18px] font-bold text-ui-text">{t.yeekeeRoundFmt.replace("{n}", String(selectedRound.round_no))}</span>
                <span className={`text-[13px] font-semibold rounded-full px-2 py-0.5 ${selectedInfo.badgeCls}`}>
                  {selectedInfo.label}
                </span>
              </div>
              <span className="text-[18px] font-bold text-ui-text tabular-nums">
                {t.yeekeeBetCloseAt.replace("{time}", hhmm(selectedRound.bet_close_at))}
              </span>
            </div>

            {selectedRound.status !== "resulted" && (
              <div className="text-center">
                <div className="text-[14px] font-semibold text-ui-text-muted leading-none">
                  {selectedInfo.isLive ? t.yeekeeRemaining : selectedInfo.isFinished ? t.yeekeeFinishedShort : t.yeekeeOpensIn}
                </div>
                <div className={`text-[28px] font-extrabold tabular-nums leading-none mt-1 ${
                  selectedInfo.isLive ? "text-ui-status-success" : selectedInfo.isFinished ? "text-ui-text-muted" : "text-violet-600"
                }`}>
                  {selectedInfo.isFinished ? "—" : formatCountdown(
                    selectedInfo.isLive
                      ? selectedInfo.remaining
                      : bkkToMs(selectedRound.bet_open_at) - now,
                  )}
                </div>
              </div>
            )}

            {selectedInfo.isFinished && selectedRound.status !== "voided" && (() => {
              const r = resultByRound[selectedRound.round_id];
              if (r === "loading") {
                return <div className="text-[13px] text-ui-text-muted">{t.yeekeeLoadingResult}</div>;
              }
              if (!r) return null;
              if ("error" in r) {
                return <div className="text-[13px] text-ui-status-error">{r.error}</div>;
              }
              return (
                <div className="w-full space-y-2">
                  <div className="grid grid-cols-2 gap-2">
                    <div className="flex flex-col items-center justify-center rounded-xl bg-surface-card border border-ui-border px-3 py-2">
                      <span className="text-[26px] font-extrabold tabular-nums text-ui-status-success leading-none">
                        {r.top_3 || "—"}
                      </span>
                      <span className="mt-1 text-[12px] font-semibold text-slate-500">{t.yeekeeTop3}</span>
                    </div>
                    <div className="flex flex-col items-center justify-center rounded-xl bg-surface-card border border-ui-border px-3 py-2">
                      <span className="text-[26px] font-extrabold tabular-nums text-ui-status-success leading-none">
                        {r.bottom_2 || "—"}
                      </span>
                      <span className="mt-1 text-[12px] font-semibold text-slate-500">{t.yeekeeBottom2}</span>
                    </div>
                  </div>
                  <Link
                    href={`/${locale}/bet/yeekee/rounds/${selectedRound.round_id}/result?round_no=${selectedRound.round_no}&market_name=${encodeURIComponent(marketName)}`}
                    className="block w-full max-w-[240px] mx-auto text-center rounded-full bg-gradient-to-r from-violet-600 to-fuchsia-500 text-ui-text-inverse text-[14px] font-bold px-6 py-2.5 shadow-sm hover:opacity-90 active:scale-[0.98] transition-all"
                  >
                    {t.yeekeeCheckResult}
                  </Link>
                </div>
              );
            })()}

            {selectedInfo.isLive ? (
              <div className="w-full max-w-[200px]">
                <button
                  type="button"
                  onClick={openPackageSelector}
                  disabled={packagesLoading || packagePicking}
                  className="inline-flex h-[34px] items-center justify-center gap-1.5 whitespace-nowrap w-full bg-ui-button-primary text-ui-text-inverse rounded-full px-4 text-[14px] font-bold border border-sky-200/50 hover:brightness-105 transition-all active:scale-95 disabled:opacity-70 shadow-md"
                >
                  {(packagesLoading || packagePicking) && (
                    <span className="w-3.5 h-3.5 border-2 border-white border-t-transparent rounded-full animate-spin inline-block" />
                  )}
                  <span className="leading-none">{t.yeekeePlayThisRound.replace(/\s*→\s*$/g, "").replace(/\s+/g, " ").trim()}</span>
                  <svg className="w-3.5 h-3.5 text-ui-text-inverse/90" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" aria-hidden>
                    <path d="M5 12h14" />
                    <path d="M13 6l6 6-6 6" />
                  </svg>
                </button>
              </div>
            ) : selectedRound.status !== "resulted" && (
              <button
                type="button"
                disabled
                className="max-w-[200px] flex items-center justify-center gap-2 text-[14px] font-bold text-ui-text-muted border border-ui-border rounded-full px-6 py-2.5 cursor-not-allowed"
              >
                {selectedInfo.isFinished ? t.yeekeeAlreadyClosed : t.yeekeeNotYetOpen}
              </button>
            )}
          </div>
          ) : (
            <div className="space-y-3">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => { setSheetView("detail"); setPackageError(null); }}
                  className="w-9 h-9 rounded-full bg-surface-subtle border border-ui-border flex items-center justify-center text-ui-text-soft active:scale-95"
                  aria-label="back"
                >
                  <svg className="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
                    <path d="M15 18l-6-6 6-6" strokeLinecap="round" strokeLinejoin="round" />
                  </svg>
                </button>
                <div className="min-w-0">
                  <h3 className="text-[16px] font-extrabold text-ui-text leading-tight">{t.selectPackage}</h3>
                  <p className="text-[12px] font-semibold text-ui-text-muted">
                    {t.yeekeeRoundFmt.replace("{n}", String(selectedRound.round_no))} · {t.yeekeeBetCloseAt.replace("{time}", hhmm(selectedRound.bet_close_at))}
                  </p>
                </div>
              </div>

              {packageError && (
                <div className="rounded-xl border border-ui-status-error-border/20 bg-ui-status-error/5 px-3 py-2 text-[13px] font-semibold text-ui-status-error">
                  {packageError}
                </div>
              )}

              {packagesLoading ? (
                <div className="h-28 flex items-center justify-center text-[13px] font-semibold text-ui-text-muted">
                  {t.yeekeeLoadingRounds}
                </div>
              ) : packages.length === 0 ? (
                <div className="h-28 flex items-center justify-center text-[13px] font-semibold text-ui-text-muted">
                  {t.noPackage}
                </div>
              ) : (
                <div className="flex flex-col gap-3">
                  {packages.map((pkg) => (
                    <button
                      key={pkg.id}
                      type="button"
                      onClick={() => pickPackage(pkg.id)}
                      disabled={packagePicking}
                      className="group w-full overflow-hidden rounded-2xl border border-ui-border bg-surface-card text-left shadow-sm transition-all active:scale-[0.98] disabled:opacity-70"
                    >
                      {resolveImage(pkg.image) ? (
                        <img
                          src={resolveImage(pkg.image)}
                          alt={pkg.name}
                          className="w-full object-cover"
                        />
                      ) : (
                        <div className="flex min-h-24 items-center justify-center bg-surface-subtle px-4 py-5 text-center text-[15px] font-bold text-ui-text">
                          {pkg.name}
                        </div>
                      )}
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
              </div>
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
