import type { MinuteItem, MinuteSchedule } from "@/types/minutes";

export function minuteAnchor(schedule: MinuteSchedule, item: MinuteItem) {
  return `minute-${schedule.schedule_id}-${item.minute_id}`;
}

export function searchTerms(query: string) {
  return [...new Set(query.normalize("NFKC").trim().toLowerCase().split(/\s+/).filter(Boolean))];
}

export function findMinutes(schedules: MinuteSchedule[], terms: string[], op: "and" | "or" = "and") {
  if (!terms.length) return [];
  return schedules.flatMap((schedule, day) =>
    schedule.minutes.flatMap((item, position) => {
      const body = `${item.title}\n${item.text}`.normalize("NFKC").toLowerCase();
      const includes = (term: string) => body.includes(term);
      return (op === "or" ? terms.some(includes) : terms.every(includes))
        ? [{ day, position, id: minuteAnchor(schedule, item) }]
        : [];
    }),
  );
}

// 引用の原IDは検索索引の条件に依存しない。配列の順番で代替すると別の発言に飛んでしまう。
export function locateMinute(
  schedules: MinuteSchedule[], hash: string, matches: ReturnType<typeof findMinutes>, scheduleId: string | null = null,
) {
  const record = /^#minute-(\d+)-(\d+)$/u.exec(hash);
  const date = /^#schedule-(\d+)$/u.exec(hash);
  if (record || date) {
    const day = schedules.findIndex(s => String(s.schedule_id) === (record ?? date)?.[1]);
    if (day !== -1) {
      if (date) return { day, position: -1, missing: false };
      const position = schedules[day].minutes.findIndex(m => String(m.minute_id) === record?.[2]);
      return { day, position, missing: position === -1 };
    }
  }
  if (hash.startsWith("#minute-") || hash.startsWith("#schedule-")) {
    return { day: 0, position: -1, missing: true };
  }
  // 横断検索は会議全体でなく日程ごとに集計する。別日で同じ語が先に出ても移動しない。
  if (scheduleId !== null) {
    const day = schedules.findIndex(s => String(s.schedule_id) === scheduleId);
    if (day < 0) return { day: 0, position: -1, missing: true };
    return { day, position: matches.find(match => match.day === day)?.position ?? -1, missing: false };
  }
  return { day: matches[0]?.day ?? 0, position: matches[0]?.position ?? -1, missing: false };
}

export function isQuestion(item?: MinuteItem) {
  return item?.minute_type === "◆質問" || item?.minute_type === "○一般質問";
}

export function hasFollowingReply(item?: MinuteItem, next?: MinuteItem) {
  return isQuestion(item) && next?.minute_type === "◎答弁";
}

// 長い日程でも、引用した記録の前後をページの境界で切らない。
export function readingRange(position: number, length: number) {
  const start = Math.max(0, position - 2);
  return { start, end: Math.min(length, start + 12) };
}
