import type { VegType } from "@/lib/domain/types";

const LABEL: Record<VegType, string> = { veg: "Vegetarian", egg: "Contains egg", nonveg: "Non-vegetarian" };

/** The mark printed on every food packet in India: a dot for veg, a triangle for non-veg. */
export function VegMark({ type }: { type: VegType }) {
  return (
    <svg className={`vegmark ${type}`} viewBox="0 0 16 16" role="img" aria-label={LABEL[type]}>
      <rect x="1" y="1" width="14" height="14" rx="1.5" fill="none" stroke="currentColor" strokeWidth="1.6" />
      {type === "nonveg" ? <path d="M8 4 12.2 11.5H3.8Z" fill="currentColor" /> : <circle cx="8" cy="8" r="3.6" fill="currentColor" />}
    </svg>
  );
}
