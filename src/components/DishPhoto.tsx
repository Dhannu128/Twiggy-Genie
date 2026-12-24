/** "Veg Manchurian (Large)" is served like "Veg Manchurian". */
export const photoOf = (name: string) => `/dishes/${name.replace(/ \(.*\)$/, "").toLowerCase().replaceAll(" ", "-")}.webp`;

/**
 * A photo of this kind of dish, served on a steel plate. The dataset has no photos, so these are free ones from Pexels:
 * see public/dishes/CREDITS.md. Decorative, because the dish name is always written next to it.
 */
export function DishPhoto({ name, eager = false }: { name: string; eager?: boolean }) {
  return <img className="dish" src={photoOf(name)} alt="" width={560} height={560} decoding="async" loading={eager ? "eager" : "lazy"} />;
}
