import { describe, expect, it } from "vitest";
import { getDb } from "@/db";
import { accessTokens, users } from "@/db/schema";
import { findUserByToken, logIn, revokeToken, signUp } from "@/lib/services/auth";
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
});
