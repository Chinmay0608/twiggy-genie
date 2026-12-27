import fs from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { POST as signup } from "@/app/api/auth/signup/route";
import { POST as login } from "@/app/api/auth/login/route";
import { POST as resetPasswordRoute } from "@/app/api/auth/reset-password/route";
import { POST as regenerateCodesRoute } from "@/app/api/auth/recovery-codes/route";
import { GET as getProfile, PATCH as updateProfile } from "@/app/api/profile/route";
import { hashPassword } from "@/lib/auth";
import { getStore } from "@/lib/db";
import {
  INVALID_RECOVERY_MESSAGE,
  normalizeRecoveryCode,
  RECOVERY_MAX_ATTEMPTS_PER_ACCOUNT,
  RECOVERY_MAX_ATTEMPTS_PER_IP,
} from "@/lib/password-recovery";
import { createEvalOrSignupUser, publicUserView } from "@/lib/request-auth";

const originalPassword = "correct-horse-battery";
const replacement = "another-long-secret";

function jsonRequest(pathname: string, method: string, body?: unknown, token?: string, clientIp = "198.51.100.10") {
  const headers = new Headers();
  headers.set("x-forwarded-for", clientIp);
  if (body !== undefined) headers.set("Content-Type", "application/json");
  if (token) headers.set("Authorization", `Bearer ${token}`);
  return new Request(`http://localhost${pathname}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

afterEach(() => {
  delete process.env.NEXT_PUBLIC_APP_URL;
});

describe("recovery-code account recovery", () => {
  it("removes legacy email-link and nickname recovery route handlers", () => {
    const root = process.cwd();
    expect(fs.existsSync(path.join(root, "src/app/api/auth/forgot-password/route.ts"))).toBe(false);
    expect(fs.existsSync(path.join(root, "src/app/api/auth/recovery/verify/route.ts"))).toBe(false);
    expect(fs.existsSync(path.join(root, "src/app/api/auth/recovery/reset/route.ts"))).toBe(false);
  });

  it("issues 3 unique high-entropy codes at signup, stores only hashes, and hides hashes from /api/profile", async () => {
    const email = `signup-${Date.now()}-${Math.random()}@example.test`;
    const res = await signup(jsonRequest("/api/auth/signup", "POST", {
      email,
      password: originalPassword,
      name: "Priya Sharma",
    }));
    expect(res.status).toBe(201);
    const data = await res.json();

    expect(Array.isArray(data.recoveryCodes)).toBe(true);
    expect(data.recoveryCodes).toHaveLength(3);
    expect(new Set(data.recoveryCodes).size).toBe(3);

    // 28 chars from 32-char unambiguous alphabet = 140 bits (>= 128 bits)
    for (const code of data.recoveryCodes as string[]) {
      const normalized = normalizeRecoveryCode(code);
      expect(normalized).toMatch(/^[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{28}$/);
    }

    expect(data.user).not.toHaveProperty("recoveryCodeHashes");
    expect(data.user).not.toHaveProperty("recoveryCodeHash");
    expect(data.user).not.toHaveProperty("passwordReset");
    expect(data.user).not.toHaveProperty("passwordHash");
    expect(data.user.recoveryCodesCount).toBe(3);

    const store = getStore();
    const stored = await store.getUserByEmail(email);
    expect(stored?.recoveryCodeHashes).toHaveLength(3);
    for (const code of data.recoveryCodes as string[]) {
      expect(stored?.recoveryCodeHashes).not.toContain(code);
      expect(stored?.recoveryCodeHashes).not.toContain(normalizeRecoveryCode(code));
    }

    const profileRes = await getProfile(jsonRequest("/api/profile", "GET", undefined, data.token));
    expect(profileRes.status).toBe(200);
    const profileJson = await profileRes.json();
    expect(profileJson.user).not.toHaveProperty("recoveryCodeHashes");
    expect(profileJson.user).not.toHaveProperty("recoveryCodeHash");
    expect(profileJson.user).not.toHaveProperty("passwordReset");
    expect(profileJson.user).not.toHaveProperty("passwordHash");
    expect(profileJson.user.recoveryCodesCount).toBe(3);
  });

  it("resets password once per code, revokes sessions, preserves unused codes, and prevents reuse", async () => {
    const email = `reset-${Date.now()}-${Math.random()}@example.test`;
    const signupRes = await signup(jsonRequest("/api/auth/signup", "POST", {
      email,
      password: originalPassword,
    }));
    const { token: oldToken, recoveryCodes } = await signupRes.json() as {
      token: string;
      recoveryCodes: string[];
    };

    // Unknown email vs bad code share identical error message & 401 status
    const unknownRes = await resetPasswordRoute(jsonRequest("/api/auth/reset-password", "POST", {
      email: `missing-${Date.now()}@example.test`,
      recoveryCode: recoveryCodes[0],
      password: replacement,
    }, undefined, "198.51.100.11"));
    const wrongCodeRes = await resetPasswordRoute(jsonRequest("/api/auth/reset-password", "POST", {
      email,
      recoveryCode: "AAAA-BBBB-CCCC-DDDD-EEEE-FFFF-GGGG",
      password: replacement,
    }, undefined, "198.51.100.12"));
    expect(unknownRes.status).toBe(401);
    expect(wrongCodeRes.status).toBe(401);
    expect((await unknownRes.json()).error).toBe(INVALID_RECOVERY_MESSAGE);
    expect((await wrongCodeRes.json()).error).toBe(INVALID_RECOVERY_MESSAGE);

    // Format tolerance: lowercase & spaces still work
    const formattedCode = `  ${recoveryCodes[0].toLowerCase().replaceAll("-", " ")} `;
    const resetOk = await resetPasswordRoute(jsonRequest("/api/auth/reset-password", "POST", {
      email,
      recoveryCode: formattedCode,
      password: replacement,
    }, undefined, "198.51.100.13"));
    expect(resetOk.status).toBe(200);
    expect(resetOk.headers.get("set-cookie")).toContain("Max-Age=0");

    // Old session revoked, old password fails, new password works
    expect((await getProfile(jsonRequest("/api/profile", "GET", undefined, oldToken))).status).toBe(401);
    expect((await login(jsonRequest("/api/auth/login", "POST", { email, password: originalPassword }))).status).toBe(401);
    const loginNew = await login(jsonRequest("/api/auth/login", "POST", { email, password: replacement }));
    expect(loginNew.status).toBe(200);
    const { user: loggedInUser } = await loginNew.json();
    expect(loggedInUser.recoveryCodesCount).toBe(2);

    // Code reuse rejected
    const reused = await resetPasswordRoute(jsonRequest("/api/auth/reset-password", "POST", {
      email,
      recoveryCode: recoveryCodes[0],
      password: "third-password-123",
    }, undefined, "198.51.100.14"));
    expect(reused.status).toBe(401);
    expect((await reused.json()).error).toBe(INVALID_RECOVERY_MESSAGE);

    // Unused code #2 still works
    const resetSecond = await resetPasswordRoute(jsonRequest("/api/auth/reset-password", "POST", {
      email,
      recoveryCode: recoveryCodes[1],
      password: "third-password-123",
    }, undefined, "198.51.100.15"));
    expect(resetSecond.status).toBe(200);
  });

  it("allows only one reset when two concurrent requests redeem the same code", async () => {
    const email = `concurrent-${Date.now()}-${Math.random()}@example.test`;
    const signupRes = await signup(jsonRequest("/api/auth/signup", "POST", {
      email,
      password: originalPassword,
    }));
    const { recoveryCodes } = await signupRes.json() as { recoveryCodes: string[] };

    const [first, second] = await Promise.all([
      resetPasswordRoute(jsonRequest("/api/auth/reset-password", "POST", {
        email,
        recoveryCode: recoveryCodes[0],
        password: replacement,
      }, undefined, "198.51.100.21")),
      resetPasswordRoute(jsonRequest("/api/auth/reset-password", "POST", {
        email,
        recoveryCode: recoveryCodes[0],
        password: "second-winner-pass",
      }, undefined, "198.51.100.22")),
    ]);

    const statuses = [first.status, second.status].sort();
    expect(statuses).toEqual([200, 401]);

    // Remaining unused code still valid
    const profileStoreUser = await getStore().getUserByEmail(email);
    expect(profileStoreUser?.recoveryCodeHashes).toHaveLength(2);
    const resetUnused = await resetPasswordRoute(jsonRequest("/api/auth/reset-password", "POST", {
      email,
      recoveryCode: recoveryCodes[2],
      password: "final-valid-pass",
    }, undefined, "198.51.100.23"));
    expect(resetUnused.status).toBe(200);
  });

  it("enforces persistent rate limiting per account and per IP", async () => {
    const accountEmail = `rate-acct-${Date.now()}-${Math.random()}@example.test`;
    await signup(jsonRequest("/api/auth/signup", "POST", {
      email: accountEmail,
      password: originalPassword,
    }));

    // Per-account limit across distinct IPs
    for (let i = 0; i < RECOVERY_MAX_ATTEMPTS_PER_ACCOUNT; i++) {
      const attempt = await resetPasswordRoute(jsonRequest("/api/auth/reset-password", "POST", {
        email: accountEmail,
        recoveryCode: "WRONG-CODE-1111",
        password: replacement,
      }, undefined, `203.0.113.${i + 1}`));
      expect(attempt.status).toBe(401);
    }
    const blockedAccount = await resetPasswordRoute(jsonRequest("/api/auth/reset-password", "POST", {
      email: accountEmail,
      recoveryCode: "WRONG-CODE-1111",
      password: replacement,
    }, undefined, "203.0.113.99"));
    expect(blockedAccount.status).toBe(429);
    expect(blockedAccount.headers.get("retry-after")).toBeTruthy();

    // Per-IP limit across distinct emails
    const spamIp = "192.0.2.77";
    for (let i = 0; i < RECOVERY_MAX_ATTEMPTS_PER_IP; i++) {
      const attempt = await resetPasswordRoute(jsonRequest("/api/auth/reset-password", "POST", {
        email: `spray-${i}-${Date.now()}@example.test`,
        recoveryCode: "WRONG-CODE-2222",
        password: replacement,
      }, undefined, spamIp));
      expect(attempt.status).toBe(401);
    }
    const blockedIp = await resetPasswordRoute(jsonRequest("/api/auth/reset-password", "POST", {
      email: `spray-final-${Date.now()}@example.test`,
      recoveryCode: "WRONG-CODE-2222",
      password: replacement,
    }, undefined, spamIp));
    expect(blockedIp.status).toBe(429);
  });

  it("lets existing signed-in users enroll/regenerate codes after password confirmation and invalidates old codes", async () => {
    const store = getStore();
    const legacyEmail = `legacy-${Date.now()}-${Math.random()}@example.test`;

    // Simulate a legacy DB record that predates recoveryCodeHashes and retains legacy recovery fields untouched
    const legacyUser = {
      id: `usr_legacy_${Date.now()}`,
      email: legacyEmail,
      name: "Legacy User",
      passwordHash: hashPassword(originalPassword),
      recoveryCodeHash: hashPassword("chintu"),
      passwordReset: { tokenHash: "legacy-token-hash", expiresAt: Date.now() + 60_000, requestedAt: Date.now() },
      diet: "veg" as const,
      allergens: [],
      city: "Bengaluru",
      budget: 500,
      address: { label: "Home", street: "12th Main", city: "Bengaluru", lat: 12.9716, lng: 77.5946 },
      preferences: { favorite_cuisines: [], favorite_restaurants: [], recent_dish_ids: [] },
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    await store.createUser(legacyUser as Parameters<typeof store.createUser>[0]);

    // Legacy fields are stripped from public profile even if still present on DB document
    const publicLegacy = publicUserView(legacyUser as Parameters<typeof publicUserView>[0]);
    expect(publicLegacy).not.toHaveProperty("recoveryCodeHash");
    expect(publicLegacy).not.toHaveProperty("passwordReset");
    expect(publicLegacy.recoveryCodesCount).toBe(0);

    // Log in as existing legacy user
    const loginRes = await login(jsonRequest("/api/auth/login", "POST", {
      email: legacyEmail,
      password: originalPassword,
    }));
    expect(loginRes.status).toBe(200);
    const { token } = await loginRes.json();

    // Legacy nickname rejected as recovery code
    const legacyResetAttempt = await resetPasswordRoute(jsonRequest("/api/auth/reset-password", "POST", {
      email: legacyEmail,
      recoveryCode: "chintu",
      password: replacement,
    }, undefined, "198.51.100.51"));
    expect(legacyResetAttempt.status).toBe(401);

    // Regeneration requires valid current password
    const wrongPass = await regenerateCodesRoute(jsonRequest("/api/auth/recovery-codes", "POST", {
      currentPassword: "wrong-password",
    }, token));
    expect(wrongPass.status).toBe(401);

    // Valid regeneration issues 3 codes for legacy user
    const regen1 = await regenerateCodesRoute(jsonRequest("/api/auth/recovery-codes", "POST", {
      currentPassword: originalPassword,
    }, token));
    expect(regen1.status).toBe(200);
    const { recoveryCodes: firstSet } = await regen1.json() as { recoveryCodes: string[] };
    expect(firstSet).toHaveLength(3);

    // Replacing set invalidates all previous codes
    const regen2 = await regenerateCodesRoute(jsonRequest("/api/auth/recovery-codes", "POST", {
      currentPassword: originalPassword,
    }, token));
    expect(regen2.status).toBe(200);
    const { recoveryCodes: secondSet } = await regen2.json() as { recoveryCodes: string[] };
    expect(secondSet).toHaveLength(3);
    expect(secondSet[0]).not.toBe(firstSet[0]);

    const oldCodeRejected = await resetPasswordRoute(jsonRequest("/api/auth/reset-password", "POST", {
      email: legacyEmail,
      recoveryCode: firstSet[0],
      password: replacement,
    }, undefined, "198.51.100.52"));
    expect(oldCodeRejected.status).toBe(401);

    const newCodeWorks = await resetPasswordRoute(jsonRequest("/api/auth/reset-password", "POST", {
      email: legacyEmail,
      recoveryCode: secondSet[0],
      password: replacement,
    }, undefined, "198.51.100.53"));
    expect(newCodeWorks.status).toBe(200);
  });

  it("never exposes recovery hashes for eval users either", async () => {
    const store = getStore();
    const { user } = await createEvalOrSignupUser(store, { email: "eval@example.test", isEvalUser: true });
    expect(user.recoveryCodeHashes).toBeUndefined();
    expect(publicUserView(user).recoveryCodesCount).toBe(0);
  });
});

describe("post-sign-up preference setup", () => {
  it("persists setup across logins and clears it after saving preferences", async () => {
    const email = "setup-" + Date.now() + "@example.test";
    const credentials = { email, password: originalPassword, name: "Food Tester" };
    const signupResponse = await signup(jsonRequest("/api/auth/signup", "POST", credentials));
    expect(signupResponse.status).toBe(201);
    const signupData = await signupResponse.json();
    expect(signupData.user.needsPreferenceSetup).toBe(true);
    const loginResponse = await login(jsonRequest("/api/auth/login", "POST", credentials));
    const { token } = await loginResponse.json();
    const profile = await getProfile(jsonRequest("/api/profile", "GET", undefined, token));
    expect(await profile.json()).toMatchObject({ user: { needsPreferenceSetup: true } });
    const saved = await updateProfile(jsonRequest("/api/profile", "PATCH", {
      city: "Mumbai", street: "Test delivery address", diet: "jain", allergens: ["peanut"], budget: 650, completeSetup: true,
    }, token));
    expect(await saved.json()).toMatchObject({ user: {
      city: "Mumbai", address: { street: "Test delivery address" }, diet: "jain", allergens: ["peanut"],
      budget: 650, needsPreferenceSetup: false,
    } });
  });
});
