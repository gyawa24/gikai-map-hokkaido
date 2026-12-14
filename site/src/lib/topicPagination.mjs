// 一度のリクエストで取得するのは、表示するページを含む小さなファイルだけ。
export const PAGE_SIZE = 16;
export const CHUNK_SIZE = PAGE_SIZE * 8;

export function topicPage(raw, count) {
  if (raw !== undefined && (typeof raw !== "string" || !/^[1-9]\d{0,6}$/.test(raw))) return null;
  const page = Number(raw ?? 1);
  const offset = (page - 1) * PAGE_SIZE;
  if (offset >= count) return null;
  return {page, total: Math.ceil(count / PAGE_SIZE), chunk: Math.floor(offset / CHUNK_SIZE),
    start: offset % CHUNK_SIZE, length: Math.min(PAGE_SIZE, count - offset)};
}
