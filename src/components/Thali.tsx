import { DishArt } from "./DishArt";

export interface Served { dish_id: string; name: string; quantity: number }

const RIM = 190;
const MOST_SHOWN = 6;

/** Where each dish sits: one in the middle, two side by side, more in a ring like katoris on a thali. */
function places(count: number) {
  if (count === 1) return [{ x: 200, y: 200, size: 230 }];
  const size = [0, 0, 158, 146, 130, 118, 112][count]!;
  const ring = [0, 0, 82, 92, 98, 106, 110][count]!;
  return Array.from({ length: count }, (_, i) => {
    const angle = (i / count) * 2 * Math.PI - (count === 2 ? Math.PI : Math.PI / 2);
    return { x: Math.round(200 + ring * Math.cos(angle)), y: Math.round(200 + ring * Math.sin(angle)), size };
  });
}

/**
 * The order as a steel plate seen from above. `progress` (0 to 1) fills the rim while food is on its way.
 * It is a picture of the list below it, so screen readers skip it.
 */
export function Thali({ dishes, progress }: { dishes: Served[]; progress?: number }) {
  const shown = dishes.slice(0, MOST_SHOWN);
  const spots = places(shown.length);
  return (
    <div className="thali">
      <svg viewBox="0 0 400 400" aria-hidden="true">
        <circle cx="200" cy="200" r="199" fill="#a9b5bf" />
        <circle cx="200" cy="200" r="197" fill="#f5f8fa" />
        <circle cx="200" cy="200" r={RIM} fill="none" stroke="#cfd8df" strokeWidth="11" />
        {progress !== undefined && (
          <circle className="rim" cx="200" cy="200" r={RIM} fill="none" strokeWidth="11" strokeLinecap="round" pathLength="100"
            strokeDasharray={`${progress * 100} 100`} transform="rotate(-90 200 200)" />
        )}
        <circle cx="200" cy="200" r="178" fill="#c3cdd5" /><circle cx="200" cy="202" r="176" fill="#e9eef2" />
        <path d="M58 150A150 150 0 0 1 150 58" fill="none" stroke="#fff" strokeWidth="9" strokeLinecap="round" />
        {shown.length === 0 && places(5).map(({ x, y }) => <circle key={`${x},${y}`} cx={x} cy={y} r="52" fill="#dde4e9" stroke="#c3cdd5" strokeWidth="3" />)}
        {shown.map((dish, i) => {
          const { x, y, size } = spots[i]!;
          return (
            <g key={dish.dish_id} className="served">
              <DishArt name={dish.name} x={x - size / 2} y={y - size / 2} width={size} height={size} />
              {dish.quantity > 1 && (
                <><circle cx={x + size * 0.36} cy={y - size * 0.36} r="20" fill="#2a1420" />
                  <text x={x + size * 0.36} y={y - size * 0.36 + 7} textAnchor="middle" fontSize="21" fontWeight="700" fill="#fff">×{dish.quantity}</text></>
              )}
            </g>
          );
        })}
      </svg>
    </div>
  );
}
