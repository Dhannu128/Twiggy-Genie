import type { Metadata } from "next";
import { Brand } from "@/components/Brand";
import { Welcome } from "@/components/Welcome";
import { getCurrentUser } from "@/lib/http";
import { authorization, findClient } from "@/lib/services/oauth";

export const metadata: Metadata = { title: "Connect to Twiggy" };

/** Where an assistant such as Claude sends the user to connect it. */
export default async function AuthorizePage({ searchParams }: { searchParams: Promise<Record<string, string | string[]>> }) {
  const asked = authorization.safeParse(await searchParams);
  const assistant = asked.success ? findClient(asked.data) : null;
  if (!asked.success || !assistant) {
    return <main className="connect"><Brand /><h1>This link cannot connect an assistant</h1><p>Go back to the assistant and connect to Twiggy again from there.</p></main>;
  }
  const user = await getCurrentUser();
  if (!user) return <Welcome assistant={assistant.name} />;
  return (
    <main className="connect">
      <Brand />
      <h1>Let {assistant.name} order food for you?</h1>
      <p>It can search menus, fill your cart, and place, track and cancel orders. Your diet and allergies apply to all of it.</p>
      <p>Allow takes you back to <strong>{assistant.destination}</strong>. If you did not start this there, press Cancel.</p>
      <form action="/oauth/approve" method="post">
        {Object.entries(asked.data).map(([name, value]) => <input key={name} type="hidden" name={name} value={value} />)}
        <button className="primary" name="answer" value="allow">Allow</button>
        <button className="secondary" name="answer" value="cancel">Cancel</button>
      </form>
      <p className="hint">You are logged in as {user.name}. You can disconnect assistants from your profile at any time.</p>
    </main>
  );
}
