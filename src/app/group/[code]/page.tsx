"use client";

import React, { useEffect, useState } from "react";
import { useParams } from "next/navigation";
import type { GroupOrderSession } from "@/lib/types";

interface DishOption {
  id: string;
  name: string;
  price: number;
  veg_type: string;
}

export default function GroupOrderPage() {
  const { code } = useParams<{ code: string }>();
  const [group, setGroup] = useState<GroupOrderSession | null>(null);
  const [friendName, setFriendName] = useState("Aarav");
  const [dishes, setDishes] = useState<DishOption[]>([]);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  async function load() {
    const res = await fetch(`/api/group/${encodeURIComponent(code)}`);
    if (!res.ok) {
      setError("Group order not found.");
      return;
    }
    const data = await res.json();
    setGroup(data.group);

    if (data.group.restaurant_id) {
      const mRes = await fetch(`/api/restaurants/${encodeURIComponent(data.group.restaurant_id)}/menu`);
      if (mRes.ok) {
        const mData = await mRes.json();
        setDishes((mData.safe_dishes || []).slice(0, 12));
      }
    } else {
      const rRes = await fetch(`/api/restaurants?city=${encodeURIComponent(data.group.city)}&open_only=true&limit=1`);
      if (rRes.ok) {
        const rData = await rRes.json();
        const firstRest = rData.restaurants?.[0];
        if (firstRest) setDishes(firstRest.matching_dishes || []);
      }
    }
  }

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [code]);

  async function addItem(dishId: string) {
    setNotice("");
    const res = await fetch(`/api/group/${encodeURIComponent(code)}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "add_item", dish_id: dishId, quantity: 1, added_by: friendName }),
    });
    const data = await res.json();
    if (!res.ok) {
      setNotice(data.error || "Dish blocked by host safety guardrails");
      return;
    }
    setGroup(data.group);
    setNotice("Added to shared group cart!");
  }

  if (error) {
    return <div className="p-8 text-center text-sm text-red-600">{error}</div>;
  }
  if (!group) {
    return <div className="p-8 text-center text-sm text-slate-500">Loading group order...</div>;
  }

  return (
    <main className="mx-auto max-w-2xl space-y-5 p-6">
      <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
        <h1 className="text-xl font-bold text-slate-900">Twiggy Group Order · {group.code}</h1>
        <p className="mt-1 text-xs text-slate-600">
          Host: {group.host_name} · City: {group.city}
          {group.restaurant_name ? ` · Locked Restaurant: ${group.restaurant_name}` : ""}
        </p>

        <div className="mt-4 flex items-center gap-2 text-xs">
          <span className="font-medium text-slate-700">Your name:</span>
          <input
            type="text"
            value={friendName}
            onChange={(e) => setFriendName(e.target.value)}
            className="rounded-lg border border-slate-300 px-2.5 py-1"
          />
        </div>
        {notice && (
          <div className="mt-3 rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-800">{notice}</div>
        )}
      </div>

      <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm space-y-2">
        <h2 className="text-sm font-semibold text-slate-900">Shared Cart ({group.items.length} items)</h2>
        {group.items.length === 0 ? (
          <p className="text-xs text-slate-500">No items added yet.</p>
        ) : (
          group.items.map((item, idx) => (
            <div key={`${item.dish_id}-${idx}`} className="flex justify-between text-xs border-b border-slate-100 py-1.5">
              <span>
                {item.quantity}x {item.dish_name} <span className="text-slate-400">by {item.added_by}</span>
              </span>
              <span className="font-semibold">₹{item.line_total}</span>
            </div>
          ))
        )}
      </div>

      <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm space-y-2">
        <h2 className="text-sm font-semibold text-slate-900">Add Dishes (Host Safety Guardrails Enforced)</h2>
        <div className="grid gap-2 sm:grid-cols-2">
          {dishes.map((d) => (
            <div key={d.id} className="flex items-center justify-between rounded-lg border border-slate-200 p-2.5 text-xs">
              <div>
                <div className="font-medium text-slate-900">{d.name}</div>
                <div className="text-slate-500">₹{d.price} · {d.veg_type}</div>
              </div>
              <button
                type="button"
                onClick={() => addItem(d.id)}
                className="rounded-lg bg-orange-600 px-2.5 py-1 font-medium text-white hover:bg-orange-700"
              >
                + Add
              </button>
            </div>
          ))}
        </div>
      </div>
    </main>
  );
}
