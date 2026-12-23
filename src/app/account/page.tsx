import { redirect } from "next/navigation";
import { Account } from "@/components/Account";
import { getCurrentUser } from "@/lib/http";
import { listOrders } from "@/lib/services/orders";

export default async function AccountPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/");
  const { userId: _, ...profile } = user.profile;
  return <Account name={user.name} profile={profile} orders={await listOrders(user.id)} />;
}
