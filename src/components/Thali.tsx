import { DishPhoto } from "./DishPhoto";

export interface Served { dish_id: string; name: string; quantity: number }

const MOST_SHOWN = 6;

/** Where each plate sits, in percent of the thali: one in the middle, two side by side, more in a ring. */
function places(count: number) {
  if (count === 1) return [{ x: 50, y: 50, size: 62 }];
  const size = [0, 0, 39, 36, 32, 29, 27][count]!;
  const ring = [0, 0, 19.5, 21, 23, 25, 26][count]!;
  return Array.from({ length: count }, (_, i) => {
    const angle = (i / count) * 2 * Math.PI - (count === 2 ? Math.PI : Math.PI / 2);
    return { x: Math.round(50 + ring * Math.cos(angle)), y: Math.round(50 + ring * Math.sin(angle)), size };
  });
}

/**
 * The order as a steel thali seen from above. `progress` (0 to 1) fills the rim while food is on its way.
 * It is a picture of the list below it, so screen readers skip it.
 */
export function Thali({ dishes, progress }: { dishes: Served[]; progress?: number }) {
  const shown = dishes.slice(0, MOST_SHOWN);
  const spots = places(shown.length || 5);
  return (
    <div className="thali" aria-hidden="true">
      {progress !== undefined && (
        <svg viewBox="0 0 100 100"><circle className="rim" cx="50" cy="50" r="47.6" pathLength="100" strokeDasharray={`${progress * 100} 100`} transform="rotate(-90 50 50)" /></svg>
      )}
      {spots.map(({ x, y, size }, i) => {
        const dish = shown[i];
        const place = { left: `${x}%`, top: `${y}%`, width: `${size}%` };
        if (!dish) return <i key={i} style={place} />;
        return <span key={dish.dish_id} className="served" style={place}><DishPhoto name={dish.name} eager />{dish.quantity > 1 && <b>×{dish.quantity}</b>}</span>;
      })}
    </div>
  );
}
