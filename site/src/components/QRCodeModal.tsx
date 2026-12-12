"use client";

import { useEffect, useId, useRef } from "react";
import { QRCodeSVG } from "qrcode.react";

type Props = {
  url: string;
  title: string;
  description?: string;
  onClose: () => void;
};

/**
 * 議員や議事録ページのURLをQRコードで共有するためのモーダル。
 * 紙のチラシ・名刺・議会報告書等に印刷して、読み取ってもらう用途。
 */
export default function QRCodeModal({ url, title, description, onClose }: Props) {
  const titleId = useId();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const svgRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    const opener = document.activeElement;
    const root = document.documentElement;
    const previousOverflow = root.style.overflow;
    dialog.showModal();
    root.style.overflow = "hidden";
    return () => {
      root.style.overflow = previousOverflow;
      dialog.close();
      // 親がダイアログごとアンマウントした場合にも、元のボタンへ戻す。
      if (opener instanceof HTMLElement && opener.isConnected) opener.focus({ preventScroll: true });
    };
  }, []);

  const handleDownload = () => {
    const svg = svgRef.current?.querySelector("svg");
    if (!svg) return;
    const serializer = new XMLSerializer();
    const svgString = serializer.serializeToString(svg);
    const blob = new Blob([svgString], { type: "image/svg+xml;charset=utf-8" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `qr-${title.replace(/[^\w\u4e00-\u9fff\u3040-\u30ff]/g, "_").slice(0, 40)}.svg`;
    a.click();
    URL.revokeObjectURL(a.href);
  };

  return (
    <dialog
      ref={dialogRef}
      data-no-print="true"
      className="fixed inset-0 m-auto max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] max-w-sm overflow-y-auto overscroll-contain rounded-xl bg-white p-0 text-[#1A202C] backdrop:bg-black/60"
      onCancel={event => {
        event.preventDefault();
        onClose();
      }}
      onClick={event => {
        if (event.target === event.currentTarget) onClose();
      }}
      onKeyDown={event => {
        if (event.key !== "Tab") return;
        const buttons = event.currentTarget.querySelectorAll("button");
        const first = buttons[0];
        const last = buttons[buttons.length - 1];
        if (event.target === (event.shiftKey ? first : last)) {
          event.preventDefault();
          (event.shiftKey ? last : first).focus();
        }
      }}
      aria-modal="true"
      aria-labelledby={titleId}
    >
      <div>
        <div className="flex items-center justify-between bg-[#1B3A6B] py-2 pr-2 pl-4 text-white">
          <h3 id={titleId} className="pr-2 text-base font-bold [overflow-wrap:anywhere]">
            {title}
          </h3>
          <button
            type="button"
            onClick={onClose}
            aria-label="閉じる"
            className="grid size-11 shrink-0 place-items-center rounded hover:bg-white/10 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
          >
            <svg xmlns="http://www.w3.org/2000/svg" className="w-5 h-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <line x1="18" y1="6" x2="6" y2="18" />
              <line x1="6" y1="6" x2="18" y2="18" />
            </svg>
          </button>
        </div>

        <div className="flex flex-col items-center p-4 sm:p-6">
          {description && (
            <p className="mb-4 text-center text-sm text-[#4A5568]">{description}</p>
          )}
          <div ref={svgRef} className="max-w-full rounded border border-[#E2E8F0] bg-white p-3 [&>svg]:h-auto [&>svg]:max-w-full">
            <QRCodeSVG
              value={url}
              title="このページのQRコード"
              size={220}
              level="M"
              marginSize={2}
              fgColor="#1A202C"
              bgColor="#FFFFFF"
            />
          </div>
          <p className="mt-3 mb-4 max-w-full text-center text-sm break-all text-[#4A5568]">
            {url}
          </p>

          <div className="flex w-full flex-wrap gap-2">
            <button
              type="button"
              onClick={handleDownload}
              className="inline-flex min-h-11 grow items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-[#1B3A6B] text-white text-sm font-medium hover:bg-[#2A5298] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2A5298]"
            >
              <svg xmlns="http://www.w3.org/2000/svg" className="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
                <polyline points="7 10 12 15 17 10" />
                <line x1="12" y1="15" x2="12" y2="3" />
              </svg>
              SVGダウンロード
            </button>
            <button
              type="button"
              onClick={onClose}
              className="min-h-11 grow px-3 py-2 rounded-lg bg-white text-[#4A5568] border border-[#CBD5E0] text-sm font-medium hover:bg-[#F4F6F9] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2A5298]"
            >
              閉じる
            </button>
          </div>
        </div>
      </div>
    </dialog>
  );
}
