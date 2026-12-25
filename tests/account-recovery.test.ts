import { afterEach, describe, expect, it, vi } from "vitest";
import { POST as signup } from "@/app/api/auth/signup/route";
import { GET as getProfile, PATCH as updateProfile } from "@/app/api/profile/route";
import { POST as sendRecovery } from "@/app/api/auth/forgot-password/route";
import { POST as finishRecovery } from "@/app/api/auth/reset-password/route";
import { POST as login } from "@/app/api/auth/login/route";
import { createMemoryStoreForTest } from "@/lib/db";
import { requestPasswordReset, resetPassword } from "@/lib/password-recovery";
import { authenticateRequest, createEvalOrSignupUser, publicUserView } from "@/lib/request-auth";
import { verifyPassword } from "@/lib/auth";

const emailConfig = { apiKey: "fake-test-key", from: "Twiggy <sender@example.test>", origin: "https://example.test" };
const address = "tester@example.test";
const originalPassword = "initial-password-test";
const replacement = "replacement-password-test";
const jsonRequest = (path: string, method: string, body?: unknown, token?: string) => new Request("http://localhost" + path, {
  method,
  headers: { "Content-Type": "application/json", ...(token ? { Authorization: "Bearer " + token } : {}) },
  body: body ? JSON.stringify(body) : undefined,
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.useRealTimers();
});

describe("password recovery", () => {
  async function fixture() {
    const store = createMemoryStoreForTest();
    const { user, token } = await createEvalOrSignupUser(store, { email: address, password: originalPassword });
    const fetchMail = vi.fn<typeof fetch>().mockResolvedValue(new Response(null, { status: 202 }));
    vi.stubGlobal("fetch", fetchMail);
    const link = () => {
      const mail = JSON.parse(String(fetchMail.mock.calls[0]?.[1]?.body));
      const url = new URL(mail.text.split("\n\n")[1]);
      expect(url.pathname).toBe("/reset-password");
      expect(url.origin).toBe(emailConfig.origin);
      return new URLSearchParams(url.hash.slice(1)).get("token")!;
    };
    return { store, user, token, fetchMail, link };
  }

  it("stores a digest, allows one redemption, and revokes the old session", async () => {
    const { store, user, token, link } = await fixture();
    await requestPasswordReset(store, address, emailConfig);
    const secret = link();
    const stored = (await store.getUserById(user.id))!;
    expect(JSON.stringify(stored)).not.toContain(secret.split(".")[1]);
    expect(publicUserView(stored)).not.toHaveProperty("passwordReset");
    const results = await Promise.all([resetPassword(store, secret, replacement), resetPassword(store, secret, replacement)]);
    expect(results.sort()).toEqual([false, true]);
    const refreshed = (await store.getUserById(user.id))!;
    expect(verifyPassword(replacement, refreshed.passwordHash!)).toBe(true);
    expect(verifyPassword(originalPassword, refreshed.passwordHash!)).toBe(false);
    expect(await authenticateRequest(jsonRequest("/api/profile", "GET", undefined, token), store)).toBeNull();
  });

  it("ignores accounts without a password and throttles repeated requests", async () => {
    const { store, fetchMail } = await fixture();
    await createEvalOrSignupUser(store, { email: "demo@example.test", isEvalUser: true });
    await requestPasswordReset(store, "unknown@example.test", emailConfig);
    await requestPasswordReset(store, "demo@example.test", emailConfig);
    await Promise.all([requestPasswordReset(store, address, emailConfig), requestPasswordReset(store, address, emailConfig)]);
    expect(fetchMail).toHaveBeenCalledTimes(1);
  });

  it("rejects an expired token", async () => {
    vi.useFakeTimers();
    const { store, link } = await fixture();
    await requestPasswordReset(store, address, emailConfig);
    vi.setSystemTime(Date.now() + 30 * 60_000);
    expect(await resetPassword(store, link(), replacement)).toBe(false);
  });

  it("lets the user retry when the provider rejects the email", async () => {
    const { store, user, fetchMail } = await fixture();
    fetchMail.mockResolvedValueOnce(new Response(null, { status: 503 }));
    await expect(requestPasswordReset(store, address, emailConfig)).rejects.toThrow();
    expect((await store.getUserById(user.id))?.passwordReset).toBeUndefined();
    await requestPasswordReset(store, address, emailConfig);
    expect(fetchMail).toHaveBeenCalledTimes(2);
  });

  it("reports missing email configuration without returning a reset link", async () => {
    vi.stubEnv("RESEND_API_KEY", "");
    const response = await sendRecovery(jsonRequest("/api/auth/forgot-password", "POST", { email: address }));
    expect(response.status).toBe(503);
    expect(await response.json()).not.toHaveProperty("token");
    const short = await finishRecovery(jsonRequest("/api/auth/reset-password", "POST", { token: "invalid", password: "short" }));
    expect(short.status).toBe(400);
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

