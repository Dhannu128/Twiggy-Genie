import type { ReactNode } from "react";

/**
 * Every dish in the dataset, drawn from above. The dataset has no photos, and stock photos would
 * show food these restaurants do not sell. Each dish names a drawing and its colours.
 */
type Form = "curry" | "rice" | "noodles" | "dosa" | "bread" | "discs" | "balls" | "bun" | "roll" | "fillet" | "block" | "salad" | "puri" | "thali";
interface Look { form: Form; base: string; bits?: string[]; cream?: boolean; side?: string }

const HERB = "#4c8f3a";
const LOOKS: Record<string, Look> = {
  "Aloo Paratha": { form: "bread", base: "#dca04a", side: "#f6f1e4" },
  "Bhel Puri": { form: "rice", base: "#e8c069", bits: ["#c5432b", "#f3dc92", "#7d4a22"] },
  "Butter Chicken": { form: "curry", base: "#dd6a24", bits: ["#b9471b", "#c9581f"], cream: true },
  "Chettinad Chicken": { form: "curry", base: "#7c3416", bits: ["#a5552a", "#8e4320"] },
  "Chicken Kathi Roll": { form: "roll", base: "#e3b05d", bits: ["#a8481f", "#6fa545", "#b32b57"] },
  "Chilli Paneer": { form: "curry", base: "#a92f1b", bits: ["#fbf1d9", "#4f9440", "#f6e3b8"] },
  "Chocolate Brownie": { form: "block", base: "#4c2a1b", bits: ["#7a4a2f", "#f7efe2"] },
  "Chole Bhature": { form: "puri", base: "#e8b65a", side: "#7e401c" },
  "Crab Masala": { form: "curry", base: "#b5421a", bits: ["#e8662d", "#f08a4a"] },
  "Dabeli": { form: "bun", base: "#dd9c4c", bits: ["#9c3d22", "#b3173c", "#f0d28a"] },
  "Dal Makhani": { form: "curry", base: "#5b2b1a", bits: ["#7a4027", "#6b3520"], cream: true },
  "Egg Biryani": { form: "rice", base: "#f0cf7c", bits: ["#e39a2b", "#8a4a1e", "#fffaf0"], side: "#f5b81c" },
  "Egg Fried Rice": { form: "rice", base: "#f3e2b3", bits: ["#f0b429", "#5c9a45", "#d8622c"] },
  "Fish Fry": { form: "fillet", base: "#c56a26", bits: ["#e08b3b"] },
  "Fruit Custard": { form: "curry", base: "#f8dc83", bits: ["#c9263f", "#7cae4a", "#f0913a", "#5a2a57"] },
  "Grilled Chicken Bowl": { form: "salad", base: "#8fbf5d", bits: ["#a7592a", "#c97a3d", "#d9412f"] },
  "Gulab Jamun": { form: "balls", base: "#7a3214", side: "#d98d2f" },
  "Hyderabadi Chicken Biryani": { form: "rice", base: "#f4d68c", bits: ["#e58a1f", "#9a4b1d", "#fff4d9"], side: "#9a4b1d" },
  "Idli Sambar": { form: "discs", base: "#fbf8f0", side: "#cf7424" },
  "Jeera Rice": { form: "rice", base: "#fbf6e8", bits: ["#7a5230", "#e9dfc4"] },
  "Kadai Paneer": { form: "curry", base: "#c04a1c", bits: ["#fbf1d9", "#59963f", "#d33a26"] },
  "Kung Pao Chicken": { form: "curry", base: "#7d2a15", bits: ["#b8622c", "#d3331f", "#f0d9a4"] },
  "Lemon Rice": { form: "rice", base: "#f7d94c", bits: ["#fbeb9a", "#8a4a1e", "#4c8f3a"] },
  "Masala Dosa": { form: "dosa", base: "#d9953a", side: "#cf7424" },
  "Medu Vada": { form: "discs", base: "#c07c2c", side: "#cf7424" },
  "Millet Khichdi": { form: "rice", base: "#e6bf55", bits: ["#cf9c33", "#5c9a45", "#e2762f"] },
  "Mutton Biryani": { form: "rice", base: "#eec577", bits: ["#d9791a", "#6f3216", "#fbe9c0"], side: "#6f3216" },
  "Mysore Masala Dosa": { form: "dosa", base: "#cb7a2b", bits: ["#b5301b"], side: "#cf7424" },
  "Paneer Biryani": { form: "rice", base: "#f4d684", bits: ["#e58a1f", "#5c9a45", "#fff4d9"], side: "#fbf1d9" },
  "Paneer Butter Masala": { form: "curry", base: "#e0702b", bits: ["#fbf1d9", "#f6e3b8"], cream: true },
  "Paneer Tikka Salad": { form: "salad", base: "#7db350", bits: ["#ecaa4d", "#d9412f", "#b32b57"] },
  "Pani Puri": { form: "puri", base: "#dca04a", side: "#6f9434" },
  "Pav Bhaji": { form: "bun", base: "#e0a452", side: "#c3441d" },
  "Peanut Chikki": { form: "block", base: "#b8691f", bits: ["#ecc27d", "#f3d9a8"] },
  "Prawn Curry": { form: "curry", base: "#dc7a2a", bits: ["#f79b6c", "#fbb594"] },
  "Quinoa Salad": { form: "salad", base: "#94c064", bits: ["#ecdcae", "#d9412f", "#5a2a57"] },
  "Rasmalai": { form: "balls", base: "#f9e8a9", side: "#fbf2cf" },
  "Rava Upma": { form: "rice", base: "#f3e4bd", bits: ["#5c9a45", "#e2762f", "#7a5230"] },
  "Rogan Josh": { form: "curry", base: "#96240f", bits: ["#6b2a14", "#7d3519"] },
  "Schezwan Fried Rice": { form: "rice", base: "#e58c4a", bits: ["#c3331b", "#5c9a45", "#f5c08a"] },
  "Sprouts Chaat": { form: "salad", base: "#a9cd74", bits: ["#e9e0b0", "#d9412f", "#b32b57"] },
  "Vada Pav": { form: "bun", base: "#dd9c4c", bits: ["#cf8a2a", "#4c8f3a"] },
  "Veg Dum Biryani": { form: "rice", base: "#f5da90", bits: ["#e58a1f", "#5c9a45", "#d8622c"] },
  "Veg Hakka Noodles": { form: "noodles", base: "#e5b252", bits: ["#5c9a45", "#d8622c", "#b32b57"] },
  "Veg Manchurian": { form: "curry", base: "#6b2c14", bits: ["#94501f", "#a45f2a"] },
  "Veg Thali": { form: "thali", base: "#fbf6e8" },
};
const PLAIN: Look = { form: "curry", base: "#d58a2c", bits: ["#b96a1e"] };

/** The same dish always gets the same scatter, on the server and in the browser. */
function scatter(seed: string, count: number, radius: number) {
  let state = [...seed].reduce((n, c) => (n * 31 + c.charCodeAt(0)) >>> 0, 7);
  const next = () => (state = (state * 1664525 + 1013904223) >>> 0) / 2 ** 32;
  return Array.from({ length: count }, (_, i) => {
    const far = Math.sqrt((i + 0.5) / count) * radius;
    const angle = i * 2.4 + next() * 0.7;
    return { x: +(50 + far * Math.cos(angle)).toFixed(1), y: +(50 + far * Math.sin(angle)).toFixed(1), turn: Math.round(next() * 180) };
  });
}

const Katori = ({ x, y, r, fill }: { x: number; y: number; r: number; fill: string }) => (
  <>
    <circle cx={x} cy={y} r={r} fill="#9aa7b2" /><circle cx={x} cy={y} r={r * 0.93} fill="#eef2f5" />
    <circle cx={x} cy={y} r={r * 0.8} fill={fill} />
    <path d={`M${x - r * 0.55} ${y - r * 0.3}A${r * 0.62} ${r * 0.62} 0 0 1 ${x} ${y - r * 0.62}`} fill="none" stroke="#fff" strokeOpacity=".45" strokeWidth={r * 0.09} strokeLinecap="round" />
  </>
);
const Leaf = () => (
  <><path d="M4 56C10 20 60 4 97 30 94 74 44 98 4 56Z" fill="#4f9a48" /><path d="M6 56C36 52 66 44 95 31" fill="none" stroke="#8cc77a" strokeWidth="1.6" /></>
);
const Herbs = ({ seed, count = 6, radius = 24 }: { seed: string; count?: number; radius?: number }) => (
  <>{scatter(`${seed}herb`, count, radius).map((p, i) => <ellipse key={i} cx={p.x} cy={p.y} rx="2.6" ry="1.4" fill={HERB} transform={`rotate(${p.turn} ${p.x} ${p.y})`} />)}</>
);

function draw(name: string, { form, base, bits = [], cream, side }: Look): ReactNode {
  const bit = (i: number) => bits[i % bits.length] ?? base;
  switch (form) {
    case "curry": return (
      <>
        <Katori x={50} y={50} r={47} fill={base} />
        {scatter(name, 9, 28).map((p, i) => <rect key={i} x={p.x - 6} y={p.y - 6} width="12" height="12" rx="3.5" fill={bit(i)} transform={`rotate(${p.turn} ${p.x} ${p.y})`} />)}
        {cream && <path d="M30 52c4-14 28-18 36-4 5 12-14 20-22 11-5-7 6-14 12-8" fill="none" stroke="#fff6e3" strokeWidth="3" strokeLinecap="round" />}
        <Herbs seed={name} />
      </>
    );
    case "rice": return (
      <>
        <Katori x={50} y={50} r={47} fill={base} />
        {scatter(name, 80, 35).map((p, i) => <ellipse key={i} cx={p.x} cy={p.y} rx="3.4" ry="1.3" fill={i % 3 === 0 ? bit(i / 3) : "#fff"} fillOpacity={i % 3 === 0 ? 1 : 0.55} transform={`rotate(${p.turn} ${p.x} ${p.y})`} />)}
        {side && [[40, 42], [60, 46], [48, 62]].map(([x, y], i) => <ellipse key={i} cx={x} cy={y} rx="8.5" ry="6.5" fill={side} stroke="#fff" strokeOpacity=".5" transform={`rotate(${i * 50} ${x} ${y})`} />)}
        <Herbs seed={name} />
      </>
    );
    case "noodles": return (
      <>
        <Katori x={50} y={50} r={47} fill="#b97a2a" />
        {scatter(name, 26, 24).map((p, i) => <path key={i} d={`M${p.x - 12} ${p.y}q6-9 12 0t12 0`} fill="none" stroke={i % 3 ? base : "#f3cf85"} strokeWidth="2.6" strokeLinecap="round" transform={`rotate(${p.turn} ${p.x} ${p.y})`} />)}
        {scatter(`${name}veg`, 12, 26).map((p, i) => <rect key={i} x={p.x - 5} y={p.y - 1.3} width="10" height="2.6" rx="1.3" fill={bit(i)} transform={`rotate(${p.turn} ${p.x} ${p.y})`} />)}
      </>
    );
    case "dosa": return (
      <>
        <Leaf />
        <path d="M13 62 78 20c7 2 12 9 11 16L29 77c-8 1-15-6-16-15Z" fill={base} /><path d="M13 62 78 20c3 1 5 2 7 5L18 70c-3-2-4-5-5-8Z" fill="#f0bd69" />
        {[0, 1, 2, 3].map((i) => <path key={i} d={`M${28 + i * 14} ${60 - i * 9}q5 2 7 9`} fill="none" stroke={bits[0] ?? "#a9641d"} strokeWidth="1.8" strokeLinecap="round" />)}
        <Katori x={67} y={71} r={14} fill={side!} /><Katori x={32} y={31} r={11} fill="#f4f6e6" />
      </>
    );
    case "bread": return (
      <>
        <circle cx="46" cy="54" r="40" fill="#b97c2d" /><circle cx="46" cy="52" r="39" fill={base} />
        {scatter(name, 16, 30).map((p, i) => <ellipse key={i} cx={p.x - 4} cy={p.y + 2} rx={2 + (i % 3)} ry="2" fill="#9d6220" fillOpacity=".7" transform={`rotate(${p.turn} ${p.x} ${p.y})`} />)}
        <rect x="38" y="45" width="13" height="11" rx="2" fill="#fbe58e" transform="rotate(-14 44 50)" /><Katori x={79} y={26} r={18} fill={side!} />
      </>
    );
    case "discs": return (
      <>
        <Leaf />
        {[[30, 42], [58, 34], [44, 64]].map(([x, y], i) => (
          <g key={i}><circle cx={x} cy={y! + 2} r="16" fill="#00000026" /><circle cx={x} cy={y} r="16" fill={base} /><circle cx={x! - 3} cy={y! - 4} r="9" fill="#fff" fillOpacity=".25" />
            {name === "Medu Vada" && <circle cx={x} cy={y} r="5" fill="#4f9a48" stroke="#8d5517" strokeWidth="1.6" />}</g>
        ))}
        <Katori x={74} y={64} r={17} fill={side!} />
      </>
    );
    case "balls": return (
      <>
        <Katori x={50} y={50} r={47} fill={side!} />
        {[[37, 40], [63, 42], [50, 65]].map(([x, y], i) => <g key={i}><circle cx={x} cy={y} r="13.5" fill={base} stroke="#0000001f" /><path d={`M${x! - 7} ${y! - 4}q3-5 8-5`} fill="none" stroke="#fff" strokeOpacity=".7" strokeWidth="2.4" strokeLinecap="round" /></g>)}
        {scatter(name, 8, 28).map((p, i) => <rect key={i} x={p.x} y={p.y} width="4" height="1.8" rx=".9" fill={i % 2 ? "#6f9d3f" : "#e58a1f"} transform={`rotate(${p.turn} ${p.x} ${p.y})`} />)}
      </>
    );
    case "bun": return (
      <>
        {side ? <Katori x={62} y={62} r={33} fill={side} /> : <ellipse cx="50" cy="56" rx="42" ry="34" fill="#eef2f5" stroke="#9aa7b2" strokeWidth="1.6" />}
        {(side ? [[30, 30], [58, 22]] : [[50, 48]]).map(([x, y], i) => {
          const r = side ? 17 : 27;
          return <g key={i}>{bits.map((c, n) => <ellipse key={n} cx={x} cy={y! + 13 - n * 3} rx={r * 1.12} ry={r * 0.72} fill={c} />)}
            <rect x={x! - r} y={y! - r * 0.85} width={r * 2} height={r * 1.6} rx={r * 0.55} fill={base} /><path d={`M${x! - r * 0.6} ${y! - r * 0.4}q${r * 0.5}-${r * 0.35} ${r}-${r * 0.1}`} fill="none" stroke="#fbdca4" strokeWidth="3" strokeLinecap="round" /></g>;
        })}
        {side && <><rect x="56" y="55" width="11" height="9" rx="2" fill="#fbe58e" /><g transform="translate(12 14)"><Herbs seed={name} count={5} radius={16} /></g></>}
      </>
    );
    case "roll": return (
      <>
        <ellipse cx="50" cy="52" rx="45" ry="37" fill="#eef2f5" stroke="#9aa7b2" strokeWidth="1.6" />
        {[-13, 13].map((dy) => (
          <g key={dy} transform={`rotate(-24 50 50) translate(0 ${dy})`}><rect x="13" y="39" width="70" height="22" rx="11" fill={base} /><path d="M24 43q22-4 46 0" fill="none" stroke="#f7d597" strokeWidth="3" strokeLinecap="round" />
            <ellipse cx="80" cy="50" rx="6" ry="11" fill="#f3d9a8" />{bits.map((c, i) => <circle key={c} cx="80" cy={44 + i * 6} r="3.2" fill={c} />)}<rect x="13" y="39" width="27" height="22" rx="5" fill="#fff" /></g>
        ))}
      </>
    );
    case "fillet": return (
      <>
        <Leaf />
        {[[38, 40], [54, 60]].map(([x, y], i) => <g key={i} transform={`rotate(-20 ${x} ${y})`}><path d={`M${x! - 26} ${y}q8-15 30-12 16 3 22 12-6 10-22 12-22 2-30-12Z`} fill={base} />{[-10, 0, 10].map((d) => <path key={d} d={`M${x! + d} ${y! - 8}q4 8 0 16`} fill="none" stroke="#7c3a12" strokeWidth="2" strokeLinecap="round" />)}</g>)}
        <circle cx="76" cy="36" r="10" fill="#f8e06a" stroke="#d9b52b" strokeWidth="2" /><path d="M76 28v16M68 36h16" stroke="#fff8d0" strokeWidth="1.4" />
      </>
    );
    case "block": return (
      <>
        <circle cx="50" cy="50" r="46" fill="#eef2f5" stroke="#9aa7b2" strokeWidth="1.6" />
        {[[24, 30], [46, 44]].map(([x, y], n) => <g key={n} transform={`rotate(${n ? 12 : -8} ${x! + 17} ${y! + 15})`}><rect x={x} y={y! + 4} width="34" height="28" rx="3" fill="#00000040" /><rect x={x} y={y} width="34" height="28" rx="3" fill={base} />
          {scatter(`${name}${n}`, 9, 11).map((p, i) => <circle key={i} cx={p.x - 50 + x! + 17} cy={p.y - 50 + y! + 14} r="2.3" fill={bit(i)} />)}</g>)}
      </>
    );
    case "salad": return (
      <>
        <Katori x={50} y={50} r={47} fill="#5b8f3b" />
        {scatter(name, 16, 31).map((p, i) => <path key={i} d={`M${p.x - 9} ${p.y}q9-11 18 0-9 9-18 0Z`} fill={i % 2 ? base : "#6fa545"} transform={`rotate(${p.turn} ${p.x} ${p.y})`} />)}
        {scatter(`${name}top`, 15, 28).map((p, i) => <circle key={i} cx={p.x} cy={p.y} r={i % 3 ? 3.4 : 5} fill={bit(i)} />)}
      </>
    );
    case "puri": return (
      <>
        <circle cx="50" cy="50" r="47" fill="#eef2f5" stroke="#9aa7b2" strokeWidth="1.6" />
        {(name === "Pani Puri" ? [[24, 34], [46, 22], [70, 28], [24, 60], [42, 78]].map(([x, y]) => [x, y, 11]) : [[36, 36, 27]]).map(([x, y, r], i) => (
          <g key={i}><circle cx={x} cy={y} r={r} fill={base} /><circle cx={x! - r! * 0.25} cy={y! - r! * 0.3} r={r! * 0.5} fill="#fbe0a4" fillOpacity=".75" />{name === "Pani Puri" && <circle cx={x! + 2} cy={y! + 2} r="4.4" fill={side} />}</g>
        ))}
        <Katori x={66} y={65} r={21} fill={side!} />{name !== "Pani Puri" && scatter(name, 9, 13).map((p, i) => <circle key={i} cx={p.x + 16} cy={p.y + 15} r="2.7" fill="#d59a4c" />)}
      </>
    );
    case "thali": return (
      <>
        <circle cx="50" cy="50" r="48" fill="#9aa7b2" /><circle cx="50" cy="50" r="46" fill="#eef2f5" />
        {["#dd6a24", "#5b2b1a", "#6f9434", "#f6f1e4", "#d98d2f"].map((c, i) => <Katori key={c} x={50 + 31 * Math.round(Math.cos(i * 0.8 - 2.6) * 100) / 100} y={50 + 31 * Math.round(Math.sin(i * 0.8 - 2.6) * 100) / 100} r={11.5} fill={c} />)}
        <circle cx="62" cy="68" r="16" fill="#dca04a" /><ellipse cx="38" cy="62" rx="15" ry="11" fill={base} stroke="#e6dcc0" />
      </>
    );
  }
}

/** Decorative: the dish name is always written next to it. */
export function DishArt({ name, ...place }: { name: string; x?: number; y?: number; width?: number; height?: number }) {
  const dish = name.replace(/ \(.*\)$/, ""); // "Veg Manchurian (Large)" looks like "Veg Manchurian".
  return <svg className="dish-art" viewBox="0 0 100 100" aria-hidden="true" {...place}>{draw(dish, LOOKS[dish] ?? PLAIN)}</svg>;
}
