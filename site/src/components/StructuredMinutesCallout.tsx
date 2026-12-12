import Link from "next/link";

export default function StructuredMinutesCallout({ href }: { href: string }) {
  return (
    <Link href={href} prefetch={false}
      className="mb-3 inline-flex min-h-11 items-center text-sm font-semibold text-[#2A5298] underline underline-offset-4 hover:text-[#1B3A6B]">
      発言・質問項目別に読む（自動整理・試験版） →
    </Link>
  );
}
