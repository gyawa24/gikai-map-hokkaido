export default function FullTranscriptBlock({ transcript }: { transcript: string }) {
  return (
    <details className="rounded-xl border border-[#CBD5E0] bg-white">
      <summary className="min-h-11 cursor-pointer px-4 py-3 font-semibold text-[#1B3A6B] hover:bg-[#F4F6F9]">自動文字起こしの全文</summary>
      <div className="border-t border-[#E2E8F0] px-4 py-4">
        <p className="mb-3 text-sm text-[#4A5568]">文字や話者に誤りが含まれる場合があります。引用の際は配信元をご確認ください。</p>
        <pre className="whitespace-pre-wrap font-sans leading-relaxed [overflow-wrap:anywhere]">{transcript}</pre>
      </div>
    </details>
  );
}
