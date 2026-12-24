"use client";
import { ShieldCheck } from "lucide-react";
import { useState, type FormEvent } from "react";
import { GUESTS, type Guest } from "@/lib/domain/guests";
import { api } from "./api";
import { Brand } from "./Brand";
import { ProfileFields, readProfile } from "./ProfileFields";
import { Table } from "./Table";
import { Thali } from "./Thali";

const SAMPLE = ["Mysore Masala Dosa", "Paneer Butter Masala", "Lemon Rice", "Gulab Jamun", "Sprouts Chaat"].map((name) => ({ dish_id: name, name, quantity: 1 }));

const LAID = ["Veg Thali", "Pav Bhaji", "Dal Makhani"];

/** The log in page. When an assistant sent the user here, it names that assistant. */
export function Welcome({ assistant }: { assistant?: string }) {
  const [mode, setMode] = useState<"login" | "signup" | null>(null);
  const [guest, setGuest] = useState<Guest>("veg");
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
        <Table dishes={LAID} />
        <Brand />
        <h1>Say what you feel like eating. Genie orders it.</h1>
        <p className="promise">Every dish is checked against your diet and allergies. Nothing is ordered until you say yes.</p>
        {/* One order, told once when the page opens: the wish, what was left out, the answer. */}
        <div className="scene">
          <Thali dishes={SAMPLE} />
          <p className="mine">Something spicy under ₹300, here in 30 minutes</p>
          <p className="safety"><ShieldCheck aria-hidden="true" />Left out 2 dishes with peanuts</p>
          <p className="reply">Mysore Masala Dosa, ₹272, is 23 minutes away. Shall I place it?</p>
        </div>
      </section>
      <section className="entry">
        {assistant && <h2>{assistant} wants to order food for you. Log in to decide.</h2>}
        <fieldset className="choices guests">
          <legend><h2>Try it as a guest</h2>No sign-up. Choose who you are today, and Genie follows that diet.</legend>
          {Object.entries(GUESTS).map(([id, { label }]) => (
            <label key={id}><input type="radio" name="guest" checked={guest === id} onChange={() => setGuest(id as Guest)} /><span>{label}</span></label>
          ))}
        </fieldset>
        <button className="primary" disabled={busy} onClick={() => enter("/api/auth/demo", { guest })}>Start as this guest</button>
        {mode === null ? (
          <div className="doors">
            <button className="secondary" onClick={() => setMode("login")}>Log in</button>
            <button className="secondary" onClick={() => setMode("signup")}>Create an account</button>
          </div>
        ) : (
          <form key={mode} onSubmit={submit}>
            <h2>{mode === "login" ? "Log in" : "Create your account"}</h2>
            {mode === "signup" && <label className="field">Name<input name="name" autoFocus required maxLength={80} autoComplete="name" /></label>}
            <label className="field">Email<input name="email" type="email" autoFocus={mode === "login"} required autoComplete="email" /></label>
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
        )}
      </section>
    </main>
  );
}
