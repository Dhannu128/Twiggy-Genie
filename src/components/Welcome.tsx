"use client";
import { useState, type FormEvent } from "react";
import { api } from "./api";
import { ProfileFields, readProfile } from "./ProfileFields";
import { VegMark } from "./VegMark";

export function Welcome() {
  const [mode, setMode] = useState<"login" | "signup">("login");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function enter(path: string, body?: unknown) {
    setBusy(true);
    setError("");
    try {
      await api(path, "POST", body);
      window.location.assign("/");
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
        <p className="brand">Twiggy Genie</p>
        <h1>Say it the way you’d say it to a friend.</h1>
        <div className="docket sample" aria-label="Example order">
          <p className="ask">“Something spicy under ₹300, here in 30 minutes. No peanuts, I’m vegetarian.”</p>
          <ul className="lines">
            <li><VegMark type="veg" /><span>Mysore Masala Dosa</span><b>₹272</b></li>
          </ul>
          <p>Peanut free, 23 minutes away. Genie orders only after you say yes.</p>
        </div>
      </section>
      <section className="entry">
        <button className="primary" disabled={busy} onClick={() => enter("/api/auth/demo")}>Try it as a guest</button>
        <p className="hint">You get a ready profile: vegetarian, allergic to peanuts, in Bengaluru.</p>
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
