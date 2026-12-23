import { Chat } from "@/components/Chat";
import { Welcome } from "@/components/Welcome";
import { allergenLabel } from "@/lib/domain/safety";
import { getCurrentUser } from "@/lib/http";
import { getFavourites } from "@/lib/services/favourites";

export default async function Home() {
  const user = await getCurrentUser();
  if (!user) return <Welcome />;
  const [usual] = await getFavourites(user.id);
  return <Chat userId={user.id} name={user.name} address={user.profile.address} diet={user.profile.diet} allergens={user.profile.allergens.map(allergenLabel)} usual={usual ?? null} />;
}
