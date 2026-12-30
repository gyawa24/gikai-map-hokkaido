import chitose from "../../data/chitose/question-notices.json";
import { getMunicipality } from "./municipalities";

const archives = new Map([chitose].map(archive => [archive.city, archive]));

export function getQuestionNotices(city: string) {
  const archive = archives.get(city);
  return archive?.sessions.length && getMunicipality(city) ? archive : null;
}

export function hasQuestionNotices(city: string) {
  return Boolean(getQuestionNotices(city));
}

export function noticeCities() {
  return [...archives.keys()].filter(hasQuestionNotices);
}

export type NoticeSession = typeof chitose.sessions[number];
export type Notice = NoticeSession["rows"][number];
