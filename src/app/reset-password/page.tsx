"use client";

import Link from "next/link";
import { useState } from "react";
import { Brand, PasswordField } from "@/components/FoodDesign";

export default function ResetPasswordPage() {
  const [email, setEmail] = useState("");
  const [recoveryCode, setRecoveryCode] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [pending, setPending] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState("");

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setError("");
    if (password !== confirm) {
      setError("The passwords don’t match.");
      return;
    }
    setPending(true);
    try {
      const response = await fetch("/api/auth/reset-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, recoveryCode, password }),
      });
      const data = await response.json();
      if (!response.ok) {
        setError(data.error || "Email or recovery code is incorrect.");
        return;
      }
      localStorage.removeItem("twiggy_token");
      setDone(true);
    } catch {
      setError("Could not connect. Please try again.");
    } finally {
      setPending(false);
    }
  }

  return (
    <main className="setup-page">
      <Brand />
      <section className="setup-card recovery-card" aria-labelledby="reset-heading">
        <div className="auth-heading">
          <h1 id="reset-heading">Reset your password</h1>
          <p>Enter your account email, one unused recovery code, and your new password.</p>
        </div>
        {done ? (
          <>
            <p className="feedback recovery-success" role="status">
              Password updated. Your older sessions have been signed out.
            </p>
            <Link className="button primary wide" href="/">
              Go to Log In
            </Link>
          </>
        ) : (
          <form className="form-fields" onSubmit={submit}>
            <label>
              Account email
              <input
                type="email"
                autoComplete="email"
                required
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                placeholder="name@example.com"
              />
            </label>
            <label>
              Recovery code
              <input
                autoComplete="off"
                required
                value={recoveryCode}
                onChange={(event) => setRecoveryCode(event.target.value)}
                placeholder="XXXX-XXXX-XXXX-XXXX-XXXX-XXXX-XXXX"
              />
            </label>
            <PasswordField
              label="New password"
              value={password}
              onChange={setPassword}
              autoComplete="new-password"
              minLength={8}
            />
            <PasswordField
              label="Confirm password"
              value={confirm}
              onChange={setConfirm}
              autoComplete="new-password"
              minLength={8}
            />
            <p className="recovery-note">
              Lost both your password and all three recovery codes? Automatic recovery is unavailable.
              Accounts created before recovery codes must generate a set while signed in under Account &amp; preferences.
            </p>
            {error && (
              <p className="feedback is-error" role="alert">
                {error}
              </p>
            )}
            <button className="button primary wide" type="submit" disabled={pending}>
              {pending ? "Updating…" : "Update password"}
            </button>
            <Link className="text-button" href="/">
              Back to Log In
            </Link>
          </form>
        )}
      </section>
    </main>
  );
}
