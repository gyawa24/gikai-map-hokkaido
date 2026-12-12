"use client";

import { useState, useEffect, useEffectEvent, useRef } from "react";
import type { SessionSegment } from "@/types/session";
import SegmentDetail from "./SegmentDetail";
import QRCodeModal from "./QRCodeModal";
import { useToast } from "./Toast";

type Props = {
  seg: SessionSegment;
  city: string;
  sessionId: string;
  cityName: string;
  sessionTitle: string;
  videoUrl?: string;
};

export default function TranscriptSegment({
  seg,
  city,
  sessionId,
  cityName,
  sessionTitle,
  videoUrl,
}: Props) {
  const [bodyOpen, setBodyOpen] = useState(false);
  const [qrOpen, setQrOpen] = useState(false);
  const toast = useToast();
  const ref = useRef<HTMLDivElement>(null);
  const anchorId = `seg-${seg.index}`;
  const speakerLabel = seg.detail?.speaker || seg.label;

  // #seg-N で直接来たら該当セグメントを開いてスクロール
  const handleHashNavigation = useEffectEvent(() => {
    if (typeof window === "undefined") return;
    if (window.location.hash !== `#${anchorId}`) return;
    setBodyOpen(true);
    requestAnimationFrame(() => {
      ref.current?.scrollIntoView({ behavior: "smooth", block: "start" });
    });
  });

  useEffect(() => {
    if (typeof window === "undefined") return;
    const onHashChange = () => handleHashNavigation();
    onHashChange();
    window.addEventListener("hashchange", onHashChange);
    return () => window.removeEventListener("hashchange", onHashChange);
  }, [anchorId]);

  const buildPermalink = () => {
    if (typeof window === "undefined") return "";
    // SNS プレビューで seg 別 OG が出るように /s 短縮ルートを返す。
    // クリック時は /s 側が canonical (/${city}/sessions/${id}#${anchorId}) に
    // 即リダイレクトするため、利用者が辿る実体は同じ。
    return `${window.location.origin}/s/${city}/${sessionId}/${seg.index}`;
  };

  const handleCopyLink = async () => {
    try {
      await navigator.clipboard.writeText(buildPermalink());
      toast.show("発言リンクをコピーしました");
    } catch {
      toast.show("コピーに失敗しました", "info");
    }
  };

  const handleCopyCitation = async () => {
    const body = seg.summary || seg.detail?.overview || "";
    if (!body) return;
    const label = seg.label.includes(speakerLabel) ? seg.label : `${seg.label}　${speakerLabel}`;
    const block = [
      "AI要約（速報・公式会議録ではありません）",
      `${cityName}議会　${sessionTitle}　${label}`,
      "",
      body,
      "",
      `速報ページ　${buildPermalink()}`,
      videoUrl && `元の動画　${videoUrl}`,
    ].filter((line) => line !== undefined).join("\n");
    try {
      await navigator.clipboard.writeText(block);
      toast.show("出典付きのAI要約をコピーしました");
    } catch {
      toast.show("コピーに失敗しました", "info");
    }
  };

  const buildShareText = () => {
    const topicLabel =
      seg.detail?.topics?.slice(0, 2).map((t) => t.theme).join("・") ??
      seg.topics?.slice(0, 2).join("・") ??
      "";
    const parts = [
      `【${cityName}議会】${speakerLabel}`,
      topicLabel ? `テーマ: ${topicLabel}` : "",
      sessionTitle,
    ].filter(Boolean);
    return parts.join(" / ");
  };

  const xShareHref = (() => {
    const url = buildPermalink();
    if (!url) return "#";
    const text = buildShareText();
    return `https://x.com/intent/tweet?text=${encodeURIComponent(text)}&url=${encodeURIComponent(url)}`;
  })();

  return (
    <div
      id={anchorId}
      ref={ref}
      className="bg-white rounded-lg border border-[#CBD5E0] overflow-hidden scroll-mt-20"
    >
      <button
        type="button"
        aria-expanded={bodyOpen}
        onClick={() => setBodyOpen((v) => !v)}
        className="flex min-h-14 w-full items-center justify-between gap-2 px-4 py-3 text-left hover:bg-[#F4F6F9]"
      >
        <span className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1">
          <span className="font-bold text-[#1B3A6B]">{seg.label}</span>
          {!seg.label.includes(speakerLabel) && <span className="text-sm text-[#4A5568]">{speakerLabel}</span>}
          {seg.start_time && <span className="text-sm tabular-nums text-[#4A5568]">{seg.start_time}〜</span>}
        </span>
        <svg aria-hidden="true"
          className={`size-4 shrink-0 text-[#2A5298] transition-transform ${bodyOpen ? "rotate-180" : ""}`}
          viewBox="0 0 24 24" fill="none" stroke="currentColor"
          strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"
        >
          <polyline points="6 9 12 15 18 9" />
        </svg>
      </button>
      {bodyOpen && (
        <div className="flex flex-col gap-4 border-t border-[#E2E8F0] p-4 leading-relaxed">
          {videoUrl && (
            <a href={videoUrl} className="inline-flex min-h-11 items-center font-semibold text-[#2A5298] underline underline-offset-4" target="_blank" rel="noopener noreferrer">
              {seg.start_time} から動画を見る<span className="sr-only">（新しいタブで開きます）</span>
            </a>
          )}
          {seg.detail && <SegmentDetail detail={seg.detail} />}
          {seg.summary && seg.summary !== seg.detail?.overview && (
            <div>
              <h3 className="mb-2 font-bold text-[#1B3A6B]">AI要約</h3>
              <p>{seg.summary}</p>
            </div>
          )}
          {!!seg.topics?.length && <p className="text-sm text-[#4A5568]">主なテーマ　{seg.topics.join("・")}</p>}
          {seg.transcript && (
            <details className="rounded-lg border border-[#E2E8F0]">
              <summary className="min-h-11 cursor-pointer px-4 py-3 font-semibold text-[#2A5298]">自動文字起こしを読む</summary>
              <pre className="px-4 pb-4 font-sans whitespace-pre-wrap [overflow-wrap:anywhere]">{seg.transcript}</pre>
            </details>
          )}

          <div data-no-print="true" className="flex flex-wrap items-center gap-1 pt-1 border-t border-[#E2E8F0]">
            <button
              onClick={() => setQrOpen(true)}
              className="min-h-11 text-sm text-[#2A5298] hover:text-[#1B3A6B] transition-colors px-1.5 py-1 rounded hover:bg-[#E8EEF7] inline-flex items-center gap-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2A5298]"
              title="この発言のQRコードを表示（議会報告書・チラシ用）"
              aria-label="QRコードを表示"
            >
              <svg xmlns="http://www.w3.org/2000/svg" className="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <rect x="3" y="3" width="7" height="7" />
                <rect x="14" y="3" width="7" height="7" />
                <rect x="3" y="14" width="7" height="7" />
                <line x1="14" y1="14" x2="14" y2="17" />
                <line x1="17" y1="14" x2="21" y2="14" />
                <line x1="14" y1="21" x2="21" y2="21" />
                <line x1="17" y1="17" x2="21" y2="17" />
                <line x1="21" y1="17" x2="21" y2="21" />
              </svg>
              <span>QR</span>
            </button>
            <button
              onClick={handleCopyLink}
              className="min-h-11 text-sm text-[#2A5298] hover:text-[#1B3A6B] transition-colors px-1.5 py-1 rounded hover:bg-[#E8EEF7] inline-flex items-center gap-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2A5298]"
              title="この発言へのリンクをコピー"
              aria-label="この発言へのリンクをコピー"
            >
              <svg xmlns="http://www.w3.org/2000/svg" className="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71" />
                <path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71" />
              </svg>
              <span>リンク</span>
            </button>
            {(seg.summary || seg.detail?.overview) && (
              <button
                onClick={handleCopyCitation}
                className="min-h-11 text-sm text-[#2A5298] hover:text-[#1B3A6B] transition-colors px-1.5 py-1 rounded hover:bg-[#E8EEF7] inline-flex items-center gap-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2A5298]"
                title="出典付きのAI要約をコピー"
                aria-label="出典付きのAI要約をコピー"
              >
                <svg xmlns="http://www.w3.org/2000/svg" className="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <rect x="9" y="9" width="13" height="13" rx="2" ry="2" />
                  <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" />
                </svg>
                <span>要約をコピー</span>
              </button>
            )}
            <a
              href={xShareHref}
              target="_blank"
              rel="noopener noreferrer"
              className="min-h-11 text-sm text-[#2A5298] hover:text-[#1B3A6B] transition-colors px-1.5 py-1 rounded hover:bg-[#E8EEF7] inline-flex items-center gap-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2A5298]"
              title="X（旧Twitter）で共有"
              aria-label="Xで共有"
            >
              <svg xmlns="http://www.w3.org/2000/svg" className="w-3.5 h-3.5" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                <path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z" />
              </svg>
              <span>Xでシェア</span>
            </a>
          </div>
        </div>
      )}
      {qrOpen && (
        <QRCodeModal
          url={buildPermalink()}
          title={`${speakerLabel} の発言`}
          description={`${cityName}議会 ${sessionTitle} ${seg.label}`}
          onClose={() => setQrOpen(false)}
        />
      )}
    </div>
  );
}
