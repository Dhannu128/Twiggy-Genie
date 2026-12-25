import { describe, expect, it } from "vitest";
import { getDb } from "@/db";
import { accessTokens, users } from "@/db/schema";
import { createToken, findUserByToken, logIn, revokeToken, signUp } from "@/lib/services/auth";
import { recordEvent } from "@/lib/services/rate-limit";
import { toEvalProfile, evalProfileInput } from "@/lib/services/profile-input";

const profile = toEvalProfile(evalProfileInput.parse({ diet: "veg" }));
const signUpAs = (email: string) => signUp({ email, name: "Asha", password: "correct horse", profile });

describe("accounts", () => {
  it("logs in with the right password only, and ends a session on log out", async () => {
    await signUpAs("Asha@example.com");
    await expect(logIn("asha@example.com", "wrong")).rejects.toThrow("Email or password is incorrect");
    const token = await logIn("ASHA@example.com", "correct horse");
    expect((await findUserByToken(token))!.user.email).toBe("asha@example.com");
    await revokeToken(token);
    expect(await findUserByToken(token)).toBeNull();
    await expect(signUpAs("asha@example.com")).rejects.toThrow("already exists");
  });

  it("stores neither passwords nor tokens in readable form", async () => {
    const token = await signUpAs("ravi@example.com");
    const db = await getDb();
    const stored = JSON.stringify([await db.select().from(users), await db.select().from(accessTokens)]);
    expect(stored).not.toContain("correct horse");
    expect(stored).not.toContain(token);
  });

  it("stops password guessing after ten tries, for that email only", async () => {
    await signUpAs("meera@example.com");
    for (let i = 0; i < 10; i++) await expect(logIn("meera@example.com", "guess")).rejects.toThrow("incorrect");
    await expect(logIn("meera@example.com", "correct horse")).rejects.toThrow("Too many wrong passwords");
    await signUpAs("kabir@example.com");
    expect(await logIn("kabir@example.com", "correct horse")).toBeTruthy();
  });

  it("stops one address from trying many accounts, and leaves other addresses alone", async () => {
    await signUpAs("isha@example.com");
    await Promise.all(Array.from({ length: 50 }, () => recordEvent("login-from:203.0.113.7")));
    await expect(logIn("isha@example.com", "correct horse", "203.0.113.7")).rejects.toThrow("from this address");
    expect(await logIn("isha@example.com", "correct horse", "203.0.113.8")).toBeTruthy();
  });

  it("tells a login from an assistant's token", async () => {
    const session = await signUpAs("dev@example.com");
    const { user, kind } = (await findUserByToken(session))!;
    expect(kind).toBe("session");
    expect((await findUserByToken(await createToken(user.id, "mcp")))!.kind).toBe("mcp");
  });
});
