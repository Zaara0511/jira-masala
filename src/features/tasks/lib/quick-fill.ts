import { addDaysToKey, isDateKey } from "@/lib/dates";

import { TaskPriority } from "../types";
import { AUTOFILL_TITLE_MAX, ESTIMATE_SCALE, shorten } from "./autofill";

/**
 * Quick fill: what can be read straight from the idea, with no AI. Used when
 * every AI provider is unavailable. Each field is filled only on one clear
 * match; anything unclear stays empty. It never writes a description,
 * acceptance criteria or an estimate the text does not state.
 *
 * Understood: due dates (today, tomorrow, by Friday, next week, end of
 * month, 28 December, 2026-12-28, "kal tak", "agle hafte"), priority
 * (urgent, asap, high/low priority), points (1, 2, 3, 5, 8, 13 only), the
 * assignee ("assign to me", "mujhe assign karo", or one member's name) and
 * the project (one project's name). The title is the first sentence,
 * tidied and under 80 characters.
 */

export interface QuickFillInput {
  idea: string;
  /** Today in the user's time zone, YYYY-MM-DD. */
  today: string;
  projects: Array<{ id: string; name: string }>;
  members: Array<{ id: string; name: string; isMe: boolean }>;
}

export interface QuickFillResult {
  title: string | null;
  dueDate: string | null;
  priority: TaskPriority.URGENT | TaskPriority.HIGH | TaskPriority.LOW | null;
  estimate: number | null;
  assigneeId: string | null;
  projectId: string | null;
}

const WEEKDAYS = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];
const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const MONTH_RE = "(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)";
const LEAD = "(?:(?:by|due|on|before|till|until|for)\\s+)?";

const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const weekdayOf = (key: string) => new Date(`${key}T12:00:00Z`).getUTCDay();
const pad = (n: number) => String(n).padStart(2, "0");

/** One value if every match agrees, otherwise null (unclear). */
function only<T>(values: T[]): T | null {
  const unique = Array.from(new Set(values));
  return unique.length === 1 ? unique[0] : null;
}

function findDates(lower: string, today: string): { key: string | null; phrases: RegExp[] } {
  const found: string[] = [];
  const phrases: RegExp[] = [];
  let unclear = false;
  const hit = (re: RegExp, key: string | null) => {
    if (!re.test(lower)) return;
    phrases.push(re);
    if (key) found.push(key);
    else unclear = true;
  };

  hit(new RegExp(`${LEAD}\\b(?:today|aaj(?: hi)?)\\b(?:\\s+tak)?`, "g"), today);
  hit(new RegExp(`${LEAD}\\b(?:tomorrow|kal tak)\\b`, "g"), addDaysToKey(today, 1));
  // "kal" alone means both yesterday and tomorrow.
  if (/\bkal\b(?!\s+tak)/.test(lower)) unclear = true;

  const dow = weekdayOf(today);
  const nextMonday = addDaysToKey(today, ((8 - dow) % 7) || 7);
  hit(new RegExp(`${LEAD}\\b(?:next week|agle hafte|agle week)\\b(?:\\s+tak)?`, "g"), addDaysToKey(nextMonday, 4));

  const [y, m] = today.split("-").map(Number);
  const lastDay = new Date(Date.UTC(y, m, 0)).getUTCDate();
  hit(new RegExp(`${LEAD}\\b(?:(?:the )?end of (?:the |this )?month|month[- ]end|mahine ke (?:end|aakhir) (?:tak)?)\\b`, "g"), `${y}-${pad(m)}-${pad(lastDay)}`);

  // "next Friday" could mean this coming Friday or the one after.
  if (/\bnext\s+(?:monday|tuesday|wednesday|thursday|friday|saturday|sunday)\b/.test(lower)) unclear = true;
  for (const [i, day] of WEEKDAYS.entries()) {
    const re = new RegExp(`${LEAD}(?:this\\s+)?(?<!next\\s)\\b${day}\\b(?:\\s+tak)?`, "g");
    hit(re, addDaysToKey(today, (i - dow + 7) % 7));
  }

  const monthDay = (monthText: string, day: number) => {
    const month = MONTHS.indexOf(monthText.slice(0, 3)) + 1;
    let key = `${y}-${pad(month)}-${pad(day)}`;
    if (!isDateKey(key)) return null;
    if (key < today) key = `${y + 1}-${pad(month)}-${pad(day)}`;
    return isDateKey(key) ? key : null;
  };
  for (const match of lower.matchAll(new RegExp(`\\b(\\d{1,2})(?:st|nd|rd|th)?\\s+(?:of\\s+)?${MONTH_RE}\\b`, "g"))) {
    hit(new RegExp(`${LEAD}${escape(match[0])}`, "g"), monthDay(match[2], Number(match[1])));
  }
  for (const match of lower.matchAll(new RegExp(`\\b${MONTH_RE}\\s+(\\d{1,2})(?:st|nd|rd|th)?\\b`, "g"))) {
    hit(new RegExp(`${LEAD}${escape(match[0])}`, "g"), monthDay(match[1], Number(match[2])));
  }
  for (const match of lower.matchAll(/\b(\d{4}-\d{2}-\d{2})\b/g)) {
    hit(new RegExp(`${LEAD}${escape(match[0])}`, "g"), isDateKey(match[1]) ? match[1] : null);
  }
  // 05/06 is 5 June or May 6 depending on the reader.
  if (/\b\d{1,2}[/.]\d{1,2}(?:[/.]\d{2,4})?\b/.test(lower)) unclear = true;

  const key = unclear ? null : only(found);
  return { key: key && key >= today ? key : null, phrases };
}

type QuickPriority = QuickFillResult["priority"] & string;
function findPriority(lower: string): { value: QuickPriority | null; phrases: RegExp[] } {
  const found: QuickPriority[] = [];
  const phrases: RegExp[] = [];
  const hit = (re: RegExp, value: QuickPriority) => {
    if (re.test(lower)) {
      found.push(value);
      phrases.push(re);
    }
  };
  hit(/\b(?:urgent(?:ly)?|asap)\b(?:\s+hai)?/g, TaskPriority.URGENT);
  hit(/\bhigh[- ]priority\b|\bpriority[:\s]+high\b/g, TaskPriority.HIGH);
  hit(/\blow[- ]priority\b|\bpriority[:\s]+low\b/g, TaskPriority.LOW);
  return { value: only(found), phrases };
}

function findPoints(lower: string): { value: number | null; phrases: RegExp[] } {
  const values: number[] = [];
  const phrases = [/\b(\d{1,3})\s*(?:story\s+)?(?:points?|pts?|sp)\b/g, /\b(?:estimate|weight|points?)[:\s]+(\d{1,3})\b/g];
  for (const re of phrases) for (const m of lower.matchAll(re)) values.push(Number(m[1]));
  const value = only(values);
  return { value: value !== null && (ESTIMATE_SCALE as readonly number[]).includes(value) ? value : null, phrases };
}

const ME_RE = /\b(?:assign(?:ed)?(?:\s+(?:it|this))?\s+to\s+(?:me|myself)|assign\s+me|(?:mujhe|mujhko|me\s+ko)\s+assign(?:\s+(?:karo|kar\s+do|kardo|karna))?)\b/;
const NAME_RES = [
  /\bassign(?:ed)?(?:\s+(?:it|this))?\s+to\s+([\p{L}][\p{L}'-]*(?:\s+[\p{L}][\p{L}'-]*)?)/giu,
  /\b([\p{L}][\p{L}'-]*(?:\s+[\p{L}][\p{L}'-]*)?)\s+ko\s+assign(?:\s+(?:karo|kar\s+do|kardo|karna))?\b/giu,
];

function findAssignee(idea: string, members: QuickFillInput["members"]): { id: string | null; phrases: RegExp[] } {
  const lower = idea.toLowerCase();
  const ids: string[] = [];
  const phrases: RegExp[] = [];
  if (ME_RE.test(lower)) {
    phrases.push(new RegExp(ME_RE.source, "gi"));
    const me = members.find((m) => m.isMe);
    ids.push(me ? me.id : "?");
  }
  // "assign to me and Anya": more than one person is not one clear match.
  if (/\bassign(?:ed)?(?:\s+(?:it|this))?\s+to\s+[\p{L}'-]+(?:\s+[\p{L}'-]+)?\s*(?:&|\band\b|\baur\b)\s*[\p{L}]/iu.test(idea)) ids.push("?");
  for (const re of NAME_RES) {
    for (const match of lower.matchAll(re)) {
      const words = match[1].trim().split(/\s+/);
      if (["me", "myself", "mujhe", "mujhko"].includes(words[0])) continue;
      const full = words.join(" ");
      const exact = members.filter((m) => m.name.toLowerCase() === full);
      const byFirst = members.filter((m) => m.name.toLowerCase().split(/\s+/)[0] === words[0]);
      const pick = exact.length === 1 ? exact : byFirst;
      ids.push(pick.length === 1 ? pick[0].id : "?");
      phrases.push(new RegExp(escape(match[0]), "gi"));
    }
  }
  const id = only(ids);
  return { id: id && id !== "?" ? id : null, phrases };
}

function findProject(lower: string, projects: QuickFillInput["projects"]): { id: string | null; phrases: RegExp[] } {
  const matches = projects
    .filter((p) => p.name.trim().length >= 3)
    .filter((p) => new RegExp(`(?:^|[^\\p{L}\\p{N}])${escape(p.name.trim().toLowerCase())}(?:$|[^\\p{L}\\p{N}])`, "u").test(lower));
  // "Mobile App Launch" wins over "Mobile App" when both appear in it.
  const best = matches.filter((p) => !matches.some((o) => o !== p && o.name.toLowerCase().includes(p.name.toLowerCase())));
  if (best.length !== 1) return { id: null, phrases: [] };
  const name = escape(best[0].name.trim().toLowerCase());
  return { id: best[0].id, phrases: [new RegExp(`\\s*\\b(?:in|for|under)\\s+(?:the\\s+)?${name}(?:\\s+project)?\\b`, "gi")] };
}

/** First sentence without the phrases already turned into fields, tidied. */
function titleFrom(idea: string, remove: RegExp[]): string | null {
  const first = idea.split(/(?<=[.!?])\s+|\n/).map((s) => s.trim()).find(Boolean) ?? "";
  let title = first;
  for (const re of remove) title = title.replace(new RegExp(re.source, Array.from(new Set(`${re.flags}gi`)).join("")), " ");
  title = title
    .replace(/^\s*(?:urgent|asap|todo|fyi)\s*[:\-–]\s*/i, "")
    .replace(/\s*,\s*(?:,\s*)+/g, ", ")
    .replace(/\s+/g, " ")
    .replace(/^[\s,;:–-]+|[\s,;:–\-.!]+$/g, "")
    .trim();
  const words = title.split(" ").filter((w) => /\p{L}/u.test(w));
  if (words.length < 2) return null;
  title = title.charAt(0).toUpperCase() + title.slice(1);
  return shorten(title, AUTOFILL_TITLE_MAX);
}

export function quickFill(input: QuickFillInput): QuickFillResult {
  const idea = input.idea.trim();
  const lower = idea.toLowerCase();
  const dates = findDates(lower, input.today);
  const priority = findPriority(lower);
  const points = findPoints(lower);
  const assignee = findAssignee(idea, input.members);
  const project = findProject(lower, input.projects);
  return {
    title: titleFrom(idea, [...dates.phrases, ...priority.phrases, ...points.phrases, ...assignee.phrases, ...project.phrases]),
    dueDate: dates.key,
    priority: priority.value,
    estimate: points.value,
    assigneeId: assignee.id,
    projectId: project.id,
  };
}
