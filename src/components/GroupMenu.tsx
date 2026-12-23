"use client";
import { useCallback, useEffect, useState } from "react";
import type { getGroupMenu } from "@/lib/services/group";
import type { Allergen, Diet } from "@/lib/domain/types";
import { api, rupees } from "./api";
import { Brand } from "./Brand";
import { DishArt } from "./DishArt";
import { Spice } from "./Message";
import { DietFields } from "./ProfileFields";
import { VegMark } from "./VegMark";

type Menu = Awaited<ReturnType<typeof getGroupMenu>>;

/** The page a friend opens from a shared link. */
export function GroupMenu({ code }: { code: string }) {
  const [menu, setMenu] = useState<Menu | null>(null);
  const [friend, setFriend] = useState("");
  const [diet, setDiet] = useState<Diet>("nonveg");
  const [allergens, setAllergens] = useState<Allergen[]>([]);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const send = useCallback(async (pick?: { friend: string; dish_id: string; quantity: number }) => {
    setBusy(true);
    setError("");
    try {
      setMenu(await api<Menu>(`/api/group/${code}`, "POST", { diet, allergens, ...pick }));
      return true;
    } catch (e) {
      setError((e as Error).message);
      return false;
    } finally { setBusy(false); }
  }, [code, diet, allergens]);

  useEffect(() => { void send(); }, [send]);

  async function add(dish: Menu["dishes"][number]) {
    setNotice("");
    if (!friend.trim()) { setError("Enter your name first, so your friend knows who this is for."); return; }
    if (await send({ friend: friend.trim(), dish_id: dish.id, quantity: 1 })) setNotice(`Added ${dish.name}.`);
  }

  if (!menu) return <main className="group">{error ? <p className="error" role="alert">{error}</p> : <p role="status">Loading the menu.</p>}</main>;
  return (
    <main className="group">
      <Brand />
      <h1>Add to {menu.host}’s order from {menu.restaurant}</h1>
      <label className="field">Your name<input value={friend} maxLength={40} onChange={(e) => setFriend(e.target.value)} autoComplete="given-name" /></label>
      <DietFields diet={diet} allergens={allergens} onDiet={setDiet} onAllergens={setAllergens} />
      {error && <p className="error" role="alert">{error}</p>}
      {notice && <p className="saved" role="status">{notice}</p>}
      {menu.picks.length > 0 && <section><h2>Added so far</h2><ul>{menu.picks.map((p, i) => <li key={i}>{p.friend}: {p.quantity} × {p.dish}</li>)}</ul></section>}
      <section>
        <h2>Menu</h2>
        {menu.hidden_count > 0 && <p className="hint">{menu.hidden_count} dishes are hidden because they do not suit everyone in this order.</p>}
        <ul className="dishes">
          {menu.dishes.map((d) => (
            <li key={d.id}>
              <DishArt name={d.name} />
              <h3><VegMark type={d.veg_type} />{d.name}</h3>
              <p className="facts"><Spice level={d.spice_level} /></p>
              <button disabled={busy} onClick={() => add(d)}>Add for {rupees(d.price)}</button>
            </li>
          ))}
        </ul>
      </section>
    </main>
  );
}
