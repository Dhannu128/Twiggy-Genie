import type { Sky } from "@/lib/domain/moment";
import { DishPhoto } from "./DishPhoto";

const LAID = 5;

/**
 * Plates on a table, running off its edges. Empty while the dishes are on their way.
 * It is only a picture, so screen readers skip it and nothing in it can be pressed.
 */
export function Table({ dishes, sky }: { dishes: string[] | null; sky?: Sky }) {
  const plates = dishes ? dishes.slice(0, LAID) : Array.from({ length: LAID }, () => null);
  return <div className="table" data-sky={sky} aria-hidden="true">{plates.map((name, i) => <span key={name ?? i}>{name && <DishPhoto name={name} eager />}</span>)}</div>;
}
