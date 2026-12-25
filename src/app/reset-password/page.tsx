"use client";

import Link from "next/link";
import { LockKeyhole } from "lucide-react";
import { useEffect, useState, type FormEvent } from "react";
import { Brand, PasswordField } from "@/components/FoodDesign";

export default function ResetPasswordPage() {
  const [token, setToken] = useState<string | null>(null);
  const [password, setPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [pending, setPending] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    setToken(new URLSearchParams(window.location.hash.slice(1)).get("token") ?? "");
  }, []);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!token || pending) return;
    setError("");
    if (password !== confirmation) {
      setError("The passwords don’t match.");
      return;
    }
    setPending(true);
    try {
      const response = await fetch("/api/auth/reset-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token, password }),
      });
      if (!response.ok) {
        const result = await response.json();
        setError(result.error || "Could not reset your password.");
        return;
      }
      localStorage.removeItem("twiggy_token");
      window.history.replaceState(null, "", window.location.pathname);
      setDone(true);
    } catch {
      setError("Could not connect. Please try again.");
    } finally {
      setPending(false);
    }
  }

  return <main className="setup-page">
    <Brand />
    <section className="setup-card recovery-card">
      <span className="view-icon"><LockKeyhole size={23} /></span>
      <header className="auth-heading"><h1>{done ? "Password updated" : "Set a new password"}</h1>
        <p>{done ? "Log in with your new password." : "Choose a password with at least 8 characters."}</p></header>
      {done ? <Link href="/" className="button primary wide">Log in</Link> :
        token === "" ? <p className="feedback is-error" role="alert">This reset link is incomplete. Request a new link from the login screen.</p> :
        token && <form className="form-fields" onSubmit={submit}>
          <PasswordField label="New password" value={password} onChange={setPassword} autoComplete="new-password" minLength={8} />
          <PasswordField label="Confirm password" value={confirmation} onChange={setConfirmation} autoComplete="new-password" minLength={8} />
          {error && <p role="alert" className="feedback is-error">{error}</p>}
          <button type="submit" className="button primary wide" disabled={pending}>{pending ? "Updating…" : "Update password"}</button>
        </form>}
      {!done && <Link href="/" className="text-button">Back to Log In</Link>}
    </section>
  </main>;
}
