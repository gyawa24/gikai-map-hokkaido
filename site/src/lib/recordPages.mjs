// 原文の発言単位を保ち、日程・会議をまたがない。目次・名簿を発言者として扱わない。
/** @param {import("../types/minutes").MinutesSession} session */
export function recordPages(session) {
  /** @type {Array<{schedule:import("../types/minutes").MinuteSchedule, items:import("../types/minutes").MinuteItem[]}>} */
  const pages = [];
  for (const schedule of session.schedules) {
    const first = pages.length;
    let size = 0;
    for (const item of schedule.minutes) {
      if (!["◆質問", "◎答弁", "○議長"].includes(item.minute_type) || !item.title?.trim() || !item.text?.trim()) continue;
      if (!size || size + item.text.length > 23000 || pages.at(-1).items.length >= 60) {
        pages.push({schedule, items:[]});
        size = 0;
      }
      pages.at(-1).items.push(item);
      size += item.text.length;
    }
    if (pages.length > first + 1 && size < 1500) {
      const tail = pages.pop();
      pages.at(-1).items.push(...tail.items);
    }
  }
  return pages;
}

/** @param {ReturnType<typeof recordPages>} pages @param {number} scheduleId @param {string[]} terms @param {boolean} any */
export function matchingRecords(pages, scheduleId, terms, any) {
  const tokens = terms.map(term => term.normalize("NFKC").toLowerCase()).filter(Boolean);
  if (!tokens.length) return [];
  return pages.flatMap(({schedule, items}, index) => {
    if (schedule.schedule_id !== scheduleId) return [];
    return items.flatMap(item => {
      const body = item.text.normalize("NFKC").toLowerCase();
      const contains = term => body.includes(term);
      if (!(any ? tokens.some(contains) : tokens.every(contains))) return [];
      return [{part:index + 1, item}];
    });
  });
}
