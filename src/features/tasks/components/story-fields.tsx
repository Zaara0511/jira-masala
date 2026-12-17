"use client";

import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { ESTIMATE_OPTIONS, PRIORITY_OPTIONS } from "@/lib/story-scales";

import { TaskPriority } from "../types";
import { TaskPriorityBadge } from "./story-badges";

const NONE = "none";

/** Estimate (points). Keeps an unusual legacy value selectable so editing never drops it. */
export const EstimateSelect = ({
  value,
  onChange,
  id,
}: {
  value: number | null | undefined;
  onChange: (value: number | undefined) => void;
  id?: string;
}) => {
  const legacy = typeof value === "number" && !ESTIMATE_OPTIONS.some((o) => o.value === value) ? value : null;
  return (
    <Select value={value ? String(value) : NONE} onValueChange={(v) => onChange(v === NONE ? undefined : Number(v))}>
      <SelectTrigger id={id}>
        <SelectValue placeholder="No estimate" />
      </SelectTrigger>
      <SelectContent>
        <SelectItem value={NONE}>
          <span className="text-muted-foreground">No estimate</span>
        </SelectItem>
        {ESTIMATE_OPTIONS.map((o) => (
          <SelectItem key={o.value} value={String(o.value)}>
            {o.label}
          </SelectItem>
        ))}
        {legacy !== null && <SelectItem value={String(legacy)}>{legacy} · (existing value)</SelectItem>}
      </SelectContent>
    </Select>
  );
};

export const PrioritySelect = ({
  value,
  onChange,
  id,
}: {
  value: TaskPriority | null | undefined;
  onChange: (value: TaskPriority) => void;
  id?: string;
}) => (
  <Select value={value ?? TaskPriority.NONE} onValueChange={(v) => onChange(v as TaskPriority)}>
    <SelectTrigger id={id}>
      <SelectValue placeholder="No priority" />
    </SelectTrigger>
    <SelectContent>
      {PRIORITY_OPTIONS.map((o) => (
        <SelectItem key={o.value} value={o.value}>
          <TaskPriorityBadge priority={o.value} showNone className="border-0 bg-transparent px-0" />
        </SelectItem>
      ))}
    </SelectContent>
  </Select>
);
