"use client";
import { useCallback, useEffect, useState } from "react";
import type { getGroupMenu } from "@/lib/services/group";
import type { Allergen, Diet } from "@/lib/domain/types";
import { api } from "./api";
import { Brand } from "./Brand";
import { DishRows, type CartChange } from "./DishRows";
import { DietFields } from "./ProfileFields";

type Menu = Awaited<ReturnType<typeof getGroupMenu>>;

/** The page a friend opens from a shared link. */
export function GroupMenu({ code }: { code: string }) {
  const [menu, setMenu] = useState<Menu | null>(null);
  const [friend, setFriend] = useState("");
  const [diet, setDiet] = useState<Diet>("nonveg");
  const [allergens, setAllergens] = useState<Allergen[]>([]);
  const [error, setError] = useState("");

  const send = useCallback(async (pick?: { friend: string; dish_id: string; quantity: number }) => {
    setMenu(await api<Menu>(`/api/group/${code}`, "POST", { diet, allergens, ...pick }));
  }, [code, diet, allergens]);

  useEffect(() => { send().then(() => setError(""), (e: Error) => setError(e.message)); }, [send]);

  const host = menu?.host === "Guest" ? "your friend" : menu?.host;

  async function add({ dish_id, quantity }: CartChange) {
    if (!friend.trim()) throw new Error("Enter your name at the top first, so your friend knows who this is for.");
    await send({ friend: friend.trim(), dish_id, quantity });
    return `Added to ${host}’s order`;
  }

  if (!menu) return <main className="group">{error ? <p className="error" role="alert">{error}</p> : <p role="status">Loading the menu.</p>}</main>;
  return (
    <main className="group">
      <Brand />
      <h1>Add to {host}’s order from {menu.restaurant}</h1>
      <label className="field">Your name<input value={friend} maxLength={40} onChange={(e) => setFriend(e.target.value)} autoComplete="given-name" /></label>
      <DietFields diet={diet} allergens={allergens} onDiet={setDiet} onAllergens={setAllergens} />
      {error && <p className="error" role="alert">{error}</p>}
      {menu.picks.length > 0 && <section><h2>Added so far</h2><ul>{menu.picks.map((p, i) => <li key={i}>{p.friend}: {p.quantity} × {p.dish}</li>)}</ul></section>}
      <section>
        <h2>Menu</h2>
        {menu.hidden_count > 0 && <p className="hint">{menu.hidden_count} dishes are hidden because they do not suit everyone in this order.</p>}
        <DishRows dishes={menu.dishes} onChange={add} />
      </section>
    </main>
  );
}
