"use client";
import { CloudRain, Moon, ShieldCheck, Snowflake, Sun, Sunrise, Sunset, type LucideIcon } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import type { Sky } from "@/lib/domain/moment";
import { api, type Cart, type HomePicks } from "./api";
import { DishPhoto } from "./DishPhoto";
import { DishRows, type OnChange } from "./DishRows";
import { Table } from "./Table";

/** Every cuisine in the catalogue, with one of its dishes as the picture. */
const KITCHENS = [
  ["South Indian", "Masala Dosa"], ["Biryani", "Veg Dum Biryani"], ["Street Food", "Pani Puri"], ["Chinese", "Veg Hakka Noodles"],
  ["North Indian", "Paneer Butter Masala"], ["Healthy", "Quinoa Salad"], ["Seafood", "Fish Fry"], ["Desserts", "Gulab Jamun"],
] as const;
const ONLY = [["cheap", "Under ₹200"], ["fast", "Within 30 min"], ["spicy", "Spicy"], ["mild", "Mild"]] as const;
const SKY: Record<Sky, LucideIcon> = { rain: CloudRain, hot: Sun, cold: Snowflake, morning: Sunrise, day: Sun, evening: Sunset, night: Moon };

interface Props { starters: string[]; limits: string; cart: Cart | null; busy: boolean; onSay: (text: string) => void; onChange: OnChange }

/** The first screen of a new chat: ask Genie, or look around. Looking around needs no AI, so it answers at once. */
export function Home({ starters, limits, cart, busy, onSay, onChange }: Props) {
  const [kitchen, setKitchen] = useState("");
  const [only, setOnly] = useState("");
  const [picks, setPicks] = useState<HomePicks | null>(null);
  const [problem, setProblem] = useState("");

  const load = useCallback(() => {
    const wanted = new URLSearchParams({ ...(kitchen && { cuisine: kitchen }), ...(only && { only }) });
    let stale = false;
    setProblem("");
    api<HomePicks>(`/api/home?${wanted}`).then((p) => { if (!stale) setPicks(p); }, (e: Error) => { if (!stale) setProblem(e.message); });
    return () => { stale = true; }; // A slow answer to an earlier tap must not replace a newer one.
  }, [kitchen, only]);
  useEffect(load, [load]);

  const Icon = picks && SKY[picks.sky];
  const left = picks ? picks.hidden_for_safety.allergen + picks.hidden_for_safety.diet : 0;
  return (
    <section className="ideas" aria-label="Ideas">
      <Table dishes={picks && picks.dishes.map((d) => d.name)} sky={picks?.sky} />
      <ul className="asks">{starters.map((s) => <li key={s}><button disabled={busy} onClick={() => onSay(s)}>{s}</button></li>)}</ul>
      <ul className="kitchens" aria-label="Kitchens">
        {KITCHENS.filter(([name]) => !picks || picks.kitchens.includes(name)).map(([name, dish]) => (
          <li key={name}><button aria-pressed={kitchen === name} onClick={() => setKitchen(kitchen === name ? "" : name)}><DishPhoto name={dish} />{name}</button></li>
        ))}
      </ul>
      <div className="shelf">
        <header>
          <h2>{Icon && !kitchen && <Icon aria-hidden="true" />}{picks?.title ?? "Finding dishes for you"}</h2>
          {picks && !kitchen && <p>{picks.reason}{picks.has_weather && <> <a href="https://open-meteo.com/" target="_blank" rel="noreferrer">Weather by Open-Meteo</a></>}</p>}
          <ul className="only" aria-label="Narrow it down">
            {ONLY.map(([value, label]) => <li key={value}><button aria-pressed={only === value} onClick={() => setOnly(only === value ? "" : value)}>{label}</button></li>)}
          </ul>
        </header>
        {problem && <p className="error" role="alert">{problem} <button className="link" onClick={load}>Try again</button></p>}
        {!picks && !problem && <ul className="dishes cards waiting" aria-hidden="true">{Array.from({ length: 8 }, (_, i) => <li key={i} />)}</ul>}
        {picks && picks.dishes.length > 0 && <DishRows cards dishes={picks.dishes} cart={cart} busy={busy} onChange={onChange} />}
        {picks && picks.dishes.length === 0 && <p>Nothing open near you fits that. Take one filter off, or ask Genie for something close to it.</p>}
        {left > 0 && <p className="safety"><ShieldCheck aria-hidden="true" /><span>{left} {left === 1 ? "dish" : "dishes"} left out for you: {limits}.</span></p>}
        <p className="hint">Photos show the kind of dish, not the exact plate. <a href="/dishes/CREDITS.md">Photo credits</a></p>
      </div>
    </section>
  );
}
