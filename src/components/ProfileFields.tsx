"use client";
import { useState } from "react";
import { AREAS } from "@/lib/domain/locations";
import { allergenLabel } from "@/lib/domain/safety";
import { ALLERGENS, CITIES, DIETS, type Allergen, type City, type Diet } from "@/lib/domain/types";

export interface ProfileValues { diet: Diet; allergens: Allergen[]; city: City; area: string; address: string; budget: number }

export const DIET_LABEL: Record<Diet, string> = { veg: "Vegetarian", jain: "Jain", eggetarian: "Eggetarian", nonveg: "Non-vegetarian" };

export function readProfile(form: FormData): ProfileValues {
  return {
    diet: form.get("diet") as Diet, allergens: form.getAll("allergens") as Allergen[], city: form.get("city") as City,
    area: String(form.get("area")), address: String(form.get("address")), budget: Number(form.get("budget")),
  };
}

export function ProfileFields({ initial }: { initial?: Partial<ProfileValues> }) {
  const [city, setCity] = useState<City>(initial?.city ?? "Bengaluru");
  return (
    <>
      <fieldset className="choices">
        <legend>What do you eat?</legend>
        {DIETS.map((d) => (
          <label key={d}><input type="radio" name="diet" value={d} defaultChecked={d === (initial?.diet ?? "veg")} /><span>{DIET_LABEL[d]}</span></label>
        ))}
      </fieldset>
      <fieldset className="choices">
        <legend>Anything you are allergic to?</legend>
        {ALLERGENS.map((a) => (
          <label key={a}><input type="checkbox" name="allergens" value={a} defaultChecked={initial?.allergens?.includes(a)} /><span>{allergenLabel(a)}</span></label>
        ))}
      </fieldset>
      <div className="pair">
        <label className="field">City
          <select name="city" value={city} onChange={(e) => setCity(e.target.value as City)}>{CITIES.map((c) => <option key={c}>{c}</option>)}</select>
        </label>
        <label className="field">Area
          <select name="area" key={city} defaultValue={city === initial?.city ? initial.area : undefined}>{AREAS[city].map((a) => <option key={a.name}>{a.name}</option>)}</select>
        </label>
      </div>
      <label className="field">House and street
        <input name="address" required minLength={5} maxLength={150} defaultValue={initial?.address} placeholder="42, 100 Feet Road" autoComplete="street-address" />
      </label>
      <label className="field">Usual budget for an order, in ₹
        <input name="budget" type="number" required min={50} max={100000} defaultValue={initial?.budget ?? 500} />
      </label>
    </>
  );
}

/** The same diet and allergy choices for a friend in a group order, who has no saved profile. */
export function DietFields({ diet, allergens, onDiet, onAllergens }: {
  diet: Diet; allergens: Allergen[]; onDiet: (diet: Diet) => void; onAllergens: (allergens: Allergen[]) => void;
}) {
  return (
    <>
      <fieldset className="choices">
        <legend>What do you eat?</legend>
        {DIETS.map((d) => <label key={d}><input type="radio" name="diet" checked={d === diet} onChange={() => onDiet(d)} /><span>{DIET_LABEL[d]}</span></label>)}
      </fieldset>
      <fieldset className="choices">
        <legend>Anything you are allergic to?</legend>
        {ALLERGENS.map((a) => (
          <label key={a}>
            <input type="checkbox" checked={allergens.includes(a)} onChange={(e) => onAllergens(e.target.checked ? [...allergens, a] : allergens.filter((x) => x !== a))} />
            <span>{allergenLabel(a)}</span>
          </label>
        ))}
      </fieldset>
    </>
  );
}
