"use client";
import { useState, type FormEvent } from "react";
import { api } from "./api";
import { Brand } from "./Brand";
import { ProfileFields, readProfile } from "./ProfileFields";
import { Thali } from "./Thali";
import { VegMark } from "./VegMark";

const SAMPLE = ["Mysore Masala Dosa", "Paneer Butter Masala", "Lemon Rice", "Gulab Jamun", "Sprouts Chaat"].map((name) => ({ dish_id: name, name, quantity: 1 }));

/** The log in page. When an assistant sent the user here, it names that assistant. */
export function Welcome({ assistant }: { assistant?: string }) {
  const [mode, setMode] = useState<"login" | "signup">("login");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function enter(path: string, body?: unknown) {
    setBusy(true);
    setError("");
    try {
      await api(path, "POST", body);
      window.location.reload(); // The same address now shows what they came for.
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const account = { email: form.get("email"), password: form.get("password") };
    if (mode === "login") void enter("/api/auth/login", account);
    else void enter("/api/auth/signup", { ...account, name: form.get("name"), profile: readProfile(form) });
  }

  return (
    <main className="welcome">
      <section className="pitch">
        <Brand />
        <h1>Say what you feel like eating. Genie orders it.</h1>
        <div className="sample">
          <Thali dishes={SAMPLE} />
          <p className="mine">Something spicy under ₹300, here in 30 minutes. No peanuts.</p>
          <p className="reply"><VegMark type="veg" />Mysore Masala Dosa, ₹272. Peanut free and 23 minutes away. Shall I place it?</p>
        </div>
      </section>
      <section className="entry">
        {assistant && <h2>{assistant} wants to order food for you. Log in to decide.</h2>}
        <button className="primary" disabled={busy} onClick={() => enter("/api/auth/demo")}>Try it as a guest</button>
        <p className="hint">No sign-up. You get a sample profile: vegetarian, allergic to peanuts, in Bengaluru.</p>
        <form onSubmit={submit}>
          <h2>{mode === "login" ? "Log in" : "Create your account"}</h2>
          {mode === "signup" && <label className="field">Name<input name="name" required maxLength={80} autoComplete="name" /></label>}
          <label className="field">Email<input name="email" type="email" required autoComplete="email" /></label>
          <label className="field">Password
            <input name="password" type="password" required minLength={mode === "signup" ? 8 : 1} autoComplete={mode === "signup" ? "new-password" : "current-password"} />
          </label>
          {mode === "signup" && <ProfileFields />}
          {error && <p className="error" role="alert">{error}</p>}
          <button className="secondary" disabled={busy}>{mode === "login" ? "Log in" : "Create account"}</button>
          <button type="button" className="link" onClick={() => { setMode(mode === "login" ? "signup" : "login"); setError(""); }}>
            {mode === "login" ? "New here? Create an account" : "Already have an account? Log in"}
          </button>
        </form>
      </section>
    </main>
  );
}
