import { Chat } from "@/components/Chat";
import { Welcome } from "@/components/Welcome";
import { allergenLabel } from "@/lib/domain/safety";
import { getCurrentUser } from "@/lib/http";
import { getFavourites } from "@/lib/services/favourites";

/** `ask` fills the message box, for "Order again" on the account page. It is never sent on its own. */
export default async function Home({ searchParams }: { searchParams: Promise<{ ask?: string | string[] }> }) {
  const user = await getCurrentUser();
  if (!user) return <Welcome />;
  const { ask } = await searchParams;
  const hour = Number(new Date().toLocaleString("en-IN", { timeZone: "Asia/Kolkata", hour: "2-digit", hour12: false })) % 24;
  const [usual] = await getFavourites(user.id);
  return <Chat userId={user.id} name={user.name} address={user.profile.address} diet={user.profile.diet} allergens={user.profile.allergens.map(allergenLabel)} usual={usual ?? null}
    hour={hour} ask={typeof ask === "string" ? ask.slice(0, 1000) : ""} />;
}
