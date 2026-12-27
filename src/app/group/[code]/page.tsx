"use client";

import React, { useEffect, useState } from "react";
import { MapPin, Plus, ShieldCheck, ShoppingBag } from "lucide-react";
import { Brand, dietLabel, FoodImage, orderMoney } from "@/components/FoodDesign";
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
  const [friendName, setFriendName] = useState("");
  const [dishes, setDishes] = useState<DishOption[]>([]);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [pendingDish, setPendingDish] = useState<string | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    const endpoint = "/api/group/" + encodeURIComponent(code);
    let menuRestaurant: string | null | undefined;
    let loading = false;
    async function refresh() {
      if (loading) return;
      loading = true;
      try {
        const res = await fetch(endpoint + (menuRestaurant === undefined ? "?menu" : ""), {
          cache: "no-store", signal: controller.signal,
        });
        if (!res.ok) {
          if (res.status === 404) setError("Group order not found.");
          else if (menuRestaurant === undefined) setError("Could not load the group cart. Retrying…");
          return;
        }
        let data = await res.json() as { group: GroupOrderSession; dishes?: DishOption[] };
        if (!data.dishes && data.group.restaurant_id !== menuRestaurant) {
          const menu = await fetch(endpoint + "?menu", { cache: "no-store", signal: controller.signal });
          if (menu.ok) data = await menu.json();
        }
        if (controller.signal.aborted) return;
        if (data.dishes) {
          menuRestaurant = data.group.restaurant_id;
          setDishes(data.dishes);
        }
        setError("");
        setGroup((current) => current?.code === code && current.items.length > data.group.items.length ? current : data.group);
      } catch {
        if (!controller.signal.aborted && menuRestaurant === undefined) setError("Could not load the group cart. Retrying…");
      } finally {
        loading = false;
      }
    }
    void refresh();
    const interval = window.setInterval(() => { if (!document.hidden) void refresh(); }, 5000);
    return () => { controller.abort(); window.clearInterval(interval); };
  }, [code]);

  async function addItem(dishId: string) {
    if (pendingDish) return;
    setNotice("");
    setPendingDish(dishId);
    try {
      const res = await fetch("/api/group/" + encodeURIComponent(code), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "add_item", dish_id: dishId, quantity: 1, added_by: friendName.trim() || "Friend" }),
      });
      const data = await res.json();
      if (!res.ok) {
        setNotice(data.error || "This dish could not be added.");
        return;
      }
      setGroup((current) => current && current.items.length > data.group.items.length ? current : data.group);
      setNotice("Added to the shared cart.");
    } catch {
      setNotice("Could not add the dish. Try again.");
    } finally {
      setPendingDish(null);
    }
  }

  if (error || !group) return <main className="page-state"><Brand /><p role="status">{error || "Opening the shared order…"}</p></main>;

  const itemCount = group.items.reduce((total, item) => total + item.quantity, 0);
  const subtotal = group.items.reduce((total, item) => total + item.line_total, 0);
  return (
    <main className="content-wrap group-page">
      <Brand />
      <section className="group-banner">
        <FoodImage src="/food/hero.webp" priority sizes="100vw" />
        <div><p>{group.host_name} invited you</p><h1>Order together</h1><span><MapPin size={15} /> {group.city}</span>{group.restaurant_name && <span>{group.restaurant_name}</span>}</div>
      </section>
      <div className="group-layout">
        <section className="surface-card">
          <div className="section-heading"><div><h2>Pick a dish</h2><p><ShieldCheck size={15} /> Filtered for the host’s diet and allergens</p></div></div>
          <div className="group-menu">
            {dishes.length === 0 ? <p>No matching dishes are available right now.</p> : dishes.map((dish) => (
              <article key={dish.id} className="dish-card">
                <div className="dish-content"><span className={"diet-marker " + (dish.veg_type === "veg" ? "veg" : "meat")}>{dietLabel(dish.veg_type)}</span>
                  <h3>{dish.name}</h3><p className="dish-price">{orderMoney(dish.price)}</p></div>
                <button className="button add-button" type="button" disabled={Boolean(pendingDish)} onClick={() => void addItem(dish.id)}>{pendingDish === dish.id ? "Adding…" : "Add"} <Plus size={16} /></button>
              </article>
            ))}
          </div>
        </section>
        <aside className="group-side">
          <div className="surface-card form-fields">
            <label>Your name<input value={friendName} maxLength={40} placeholder="Name for this order" onChange={(event) => setFriendName(event.target.value)} /></label>
            {notice && <p className="feedback" role="status">{notice}</p>}
          </div>
          <div className="surface-card">
            <h2>Shared cart ({itemCount})</h2>
            {group.items.length === 0 ? <div className="empty-card"><ShoppingBag /><p>No dishes added yet.</p></div> : <>
              <div className="cart-lines">{group.items.map((item, index) => <div className="cart-line" key={item.dish_id + "-" + index}>
                <div><h3>{item.quantity} × {item.dish_name}</h3><p>Added by {item.added_by}</p></div>
                <strong>{orderMoney(item.line_total)}</strong>
              </div>)}</div>
              <div className="receipt-lines"><div><span>Subtotal</span><b>{orderMoney(subtotal)}</b></div></div>
            </>}
          </div>
        </aside>
      </div>
    </main>
  );
}
