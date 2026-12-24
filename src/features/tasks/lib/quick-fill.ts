import { addDaysToKey, isDateKey } from "@/lib/dates";

import { TaskPriority } from "../types";
import { AUTOFILL_TITLE_MAX, ESTIMATE_SCALE, shorten } from "./autofill";

/**
 * Quick fill: what can be read straight from the idea, with no AI. Used when
 * every AI provider is unavailable. Each field is filled only on one clear
 * match; anything unclear stays empty. It never writes a description,
 * acceptance criteria or an estimate the text does not state.
 *
 * A date, priority or points count only when they are clearly an
 * instruction (see PART_START below); words that describe the work ("Show
 * today's orders", "users earn 5 points") set nothing and stay in the title.
 *
 * Understood: due dates (by/before/till/until/due + today, tomorrow, Friday,
 * next week, end of month, 28 December, 2026-12-28; "kal tak", "agle hafte
 * tak"; or one of those as its own part, "Fix login, tomorrow"), priority
 * ("Urgent:", asap, or ", urgent" / ", high priority" as its own part),
 * points (", 3 points", "(5 pts)", "estimate 3"; 1, 2, 3, 5, 8, 13 only), the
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
const MONTH = "(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)";

/**
 * A value counts only when it is clearly an instruction: after a deadline
 * word, with "tak", or as its own part of the text (between commas,
 * semicolons, colons, brackets, dashes or sentence ends). "Show today's
 * orders", "tasks due tomorrow are not highlighted" and "users earn 5
 * points" describe the work and set nothing.
 */
const PART_START = "(?<=^|[,;:(\\[\\n]|[.!?]\\s|\\s[-–—]\\s)\\s*";
const PART_END = "(?=\\s*(?:$|[,;:()\\[\\]\\n]|[.!?](?:\\s|$)|[-–—]\\s))";
const DATE = `(?:today|aaj(?:\\s+hi)?|tomorrow|kal|(?:this\\s+|next\\s+)?(?:${WEEKDAYS.join("|")})|next\\s+week|agle\\s+(?:hafte|week)|(?:the\\s+)?end\\s+of\\s+(?:the\\s+|this\\s+)?month|month[- ]end|mahine\\s+ke\\s+(?:end|aakhir)|\\d{1,2}(?:st|nd|rd|th)?\\s+(?:of\\s+)?${MONTH}|${MONTH}\\s+\\d{1,2}(?:st|nd|rd|th)?|\\d{4}-\\d{2}-\\d{2}|\\d{1,2}[/.]\\d{1,2}(?:[/.]\\d{2,4})?)`;

const weekdayOf = (key: string) => new Date(`${key}T12:00:00Z`).getUTCDay();
const pad = (n: number) => String(n).padStart(2, "0");
const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** One value if every match agrees, otherwise null (unclear). */
function only<T>(values: T[]): T | null {
  const unique = Array.from(new Set(values));
  return unique.length === 1 ? unique[0] : null;
}

type Range = [number, number];
interface Found<T> {
  value: T | null;
  /** Where the instruction is, removed from the title only if it set the field. */
  ranges: Range[];
}

/** Every match of each pattern, with its first group's text and its range. */
function matches(idea: string, patterns: string[]): Array<{ text: string; range: Range }> {
  const out: Array<{ text: string; range: Range }> = [];
  for (const source of patterns) {
    for (const m of idea.matchAll(new RegExp(source, "gi"))) {
      out.push({ text: (m[1] ?? m[0]).toLowerCase().replace(/\s+/g, " ").trim(), range: [m.index!, m.index! + m[0].length] });
    }
  }
  return out;
}

/** The date a phrase names, or null when it is unclear. */
function resolveDate(text: string, today: string, withTak: boolean): string | null {
  const dow = weekdayOf(today);
  const [y, m] = today.split("-").map(Number);
  if (/^(?:today|aaj(?: hi)?)$/.test(text)) return today;
  if (text === "tomorrow") return addDaysToKey(today, 1);
  // "kal" alone means both yesterday and tomorrow; "kal tak" is tomorrow.
  if (text === "kal") return withTak ? addDaysToKey(today, 1) : null;
  // "next Friday" could mean this coming Friday or the one after.
  if (/^next (?!week)/.test(text)) return null;
  const day = WEEKDAYS.indexOf(text.replace(/^this /, ""));
  if (day >= 0) return addDaysToKey(today, (day - dow + 7) % 7);
  if (/^(?:next week|agle (?:hafte|week))$/.test(text)) {
    const nextMonday = addDaysToKey(today, ((8 - dow) % 7) || 7);
    return addDaysToKey(nextMonday, 4);
  }
  if (/month|mahine/.test(text)) return `${y}-${pad(m)}-${pad(new Date(Date.UTC(y, m, 0)).getUTCDate())}`;
  if (/^\d{4}-\d{2}-\d{2}$/.test(text)) return isDateKey(text) ? text : null;
  const named = text.match(new RegExp(`^(\\d{1,2})(?:st|nd|rd|th)? (?:of )?(${MONTH})$`)) ?? text.match(new RegExp(`^(${MONTH}) (\\d{1,2})(?:st|nd|rd|th)?$`));
  if (named) {
    const [dayText, monthText] = /^\d/.test(named[1]) ? [named[1], named[2]] : [named[2], named[1]];
    const month = MONTHS.indexOf(monthText.slice(0, 3)) + 1;
    let key = `${y}-${pad(month)}-${pad(Number(dayText))}`;
    if (!isDateKey(key)) return null;
    if (key < today) key = `${y + 1}-${pad(month)}-${pad(Number(dayText))}`;
    return isDateKey(key) ? key : null;
  }
  // 05/06 is 5 June or May 6 depending on the reader.
  return null;
}

function findDates(idea: string, today: string): Found<string> {
  const hits = [
    // "by Friday", "due 28 December", "due on Monday": ending its part.
    ...matches(idea, [`\\b(?:by|before|till|until|due(?:\\s+(?:on|by|before))?)\\s+(${DATE})\\b${PART_END}`]).map((h) => ({ ...h, tak: false })),
    // "kal tak", "friday tak", "agle hafte tak".
    ...matches(idea, [`\\b(${DATE})\\s+tak\\b`]).map((h) => ({ ...h, tak: true })),
    // Its own part at the start or the end: "Tomorrow: fix login", "Fix login, tomorrow".
    ...matches(idea, [
      `^\\s*(${DATE})\\b(?=\\s*(?:[,;:(\\n]|[-–—]\\s))`,
      `(?<=[,;:(\\[\\n]|\\s[-–—])\\s*(${DATE})\\b(?=\\s*[)\\]]?\\s*[.!]?\\s*$)`,
    ]).map((h) => ({ ...h, tak: false })),
  ];
  const keys = hits.map((h) => resolveDate(h.text, today, h.tak));
  const key = keys.includes(null) ? null : only(keys);
  const value = key && key >= today ? key : null;
  return { value, ranges: hits.map((h) => h.range) };
}

type QuickPriority = QuickFillResult["priority"] & string;
function findPriority(idea: string): Found<QuickPriority> {
  const hits = matches(idea, [
    // "Urgent: checkout crashes", "ASAP - fix login".
    `^\\s*(urgent|asap)\\s*(?:[:!]|[-–—]\\s)`,
    // "asap" is never part of the task itself.
    `\\b(asap)\\b`,
    // Its own part: ", urgent", "(high priority)", "priority: low", "urgent hai".
    `${PART_START}(?:(?:this\\s+is|it'?s|make\\s+it|mark(?:\\s+it)?(?:\\s+as)?)\\s+)?(urgent(?:ly)?|high[- ]priority|priority[:\\s]+high|low[- ]priority|priority[:\\s]+low)(?:\\s+hai)?${PART_END}`,
  ]);
  const values = hits.map((h): QuickPriority => (/urgent|asap/.test(h.text) ? TaskPriority.URGENT : /high/.test(h.text) ? TaskPriority.HIGH : TaskPriority.LOW));
  return { value: only(values), ranges: hits.map((h) => h.range) };
}

function findPoints(idea: string): Found<number> {
  const hits = matches(idea, [
    // Its own part: ", 3 points", "(5 pts)", "; 13 story points".
    `${PART_START}(\\d{1,3})\\s*(?:story\\s+)?(?:points?|pts?|sp)${PART_END}`,
    // "estimate 3", "weight: 5", ending its part.
    `\\b(?:estimate[ds]?|estimated\\s+at|weight|points?)[:\\s]+(\\d{1,3})(?:\\s*(?:story\\s+)?(?:points?|pts?|sp))?${PART_END}`,
  ]);
  const value = only(hits.map((h) => Number(h.text)));
  return { value: value !== null && (ESTIMATE_SCALE as readonly number[]).includes(value) ? value : null, ranges: hits.map((h) => h.range) };
}

const ME_RE = /\b(?:assign(?:ed)?(?:\s+(?:it|this))?\s+to\s+(?:me|myself)|assign\s+me|(?:mujhe|mujhko|me\s+ko)\s+assign(?:\s+(?:karo|kar\s+do|kardo|karna))?)\b/;
const NAME_RES = [
  /\bassign(?:ed)?(?:\s+(?:it|this))?\s+to\s+([\p{L}][\p{L}'-]*(?:\s+[\p{L}][\p{L}'-]*)?)/giu,
  /\b([\p{L}][\p{L}'-]*(?:\s+[\p{L}][\p{L}'-]*)?)\s+ko\s+assign(?:\s+(?:karo|kar\s+do|kardo|karna))?\b/giu,
];

function findAssignee(idea: string, members: QuickFillInput["members"]): Found<string> {
  const lower = idea.toLowerCase();
  const ids: string[] = [];
  const ranges: Range[] = [];
  if (ME_RE.test(lower)) {
    for (const m of idea.matchAll(new RegExp(ME_RE.source, "gi"))) ranges.push([m.index!, m.index! + m[0].length]);
    const me = members.find((m) => m.isMe);
    ids.push(me ? me.id : "?");
  }
  // "assign to me and Anya": more than one person is not one clear match.
  if (/\bassign(?:ed)?(?:\s+(?:it|this))?\s+to\s+[\p{L}'-]+(?:\s+[\p{L}'-]+)?\s*(?:&|\band\b|\baur\b)\s*[\p{L}]/iu.test(idea)) ids.push("?");
  for (const re of NAME_RES) {
    for (const match of idea.matchAll(re)) {
      const words = match[1].toLowerCase().trim().split(/\s+/);
      if (["me", "myself", "mujhe", "mujhko"].includes(words[0])) continue;
      const full = words.join(" ");
      const exact = members.filter((m) => m.name.toLowerCase() === full);
      const byFirst = members.filter((m) => m.name.toLowerCase().split(/\s+/)[0] === words[0]);
      const pick = exact.length === 1 ? exact : byFirst;
      ids.push(pick.length === 1 ? pick[0].id : "?");
      ranges.push([match.index!, match.index! + match[0].length]);
    }
  }
  const id = only(ids);
  return { value: id && id !== "?" ? id : null, ranges };
}

function findProject(idea: string, projects: QuickFillInput["projects"]): Found<string> {
  const lower = idea.toLowerCase();
  const matches = projects
    .filter((p) => p.name.trim().length >= 3)
    .filter((p) => new RegExp(`(?:^|[^\\p{L}\\p{N}])${escape(p.name.trim().toLowerCase())}(?:$|[^\\p{L}\\p{N}])`, "u").test(lower));
  // "Mobile App Launch" wins over "Mobile App" when both appear in it.
  const best = matches.filter((p) => !matches.some((o) => o !== p && o.name.toLowerCase().includes(p.name.toLowerCase())));
  if (best.length !== 1) return { value: null, ranges: [] };
  const name = escape(best[0].name.trim());
  const re = new RegExp(`\\s*\\b(?:in|for|under)\\s+(?:the\\s+)?${name}(?:\\s+project)?\\b`, "giu");
  return { value: best[0].id, ranges: Array.from(idea.matchAll(re), (m): Range => [m.index!, m.index! + m[0].length]) };
}

/** The idea without the instructions that set a field: first sentence, tidied. */
function titleFrom(idea: string, remove: Range[]): string | null {
  let text = "";
  let at = 0;
  for (const [from, to] of [...remove].sort((a, b) => a[0] - b[0])) {
    if (from > at) text += idea.slice(at, from);
    text += " ";
    at = Math.max(at, to);
  }
  text += idea.slice(at);
  const first = text.split(/(?<=[.!?])\s+|\n/).map((s) => s.trim()).find(Boolean) ?? "";
  let title = first
    .replace(/\(\s*\)|\[\s*\]/g, " ")
    .replace(/\s+([,;:])/g, "$1")
    .replace(/[,;:](?:\s*[,;:])+/g, ",")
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
  const fields = {
    dueDate: findDates(idea, input.today),
    priority: findPriority(idea),
    estimate: findPoints(idea),
    assigneeId: findAssignee(idea, input.members),
    projectId: findProject(idea, input.projects),
  };
  // Words leave the title only when they set a field.
  const remove = Object.values(fields).flatMap((f) => (f.value !== null ? f.ranges : []));
  return {
    title: titleFrom(idea, remove),
    dueDate: fields.dueDate.value,
    priority: fields.priority.value,
    estimate: fields.estimate.value,
    assigneeId: fields.assigneeId.value,
    projectId: fields.projectId.value,
  };
}
