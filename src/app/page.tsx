import { cookies } from "next/headers";
import GenieWorkspace from "@/components/GenieWorkspace";
import { loadInitialSession } from "@/lib/initial-session";

export default async function HomePage({
  searchParams,
}: {
  searchParams: Promise<{ view?: string }>;
}) {
  const [cookieStore, params] = await Promise.all([cookies(), searchParams]);
  const token = cookieStore.get("twiggy_token")?.value;
  const initialSession = await loadInitialSession(token);
  const initialView = params.view === "orders" ? "orders" : "browse";
  return <GenieWorkspace initialSession={initialSession} initialView={initialView} />;
}
