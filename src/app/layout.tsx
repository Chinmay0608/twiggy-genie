import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Twiggy Genie · Find your next meal",
  description: "Explore nearby restaurants, find a dish that fits your preferences, and order with Twiggy Genie.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body className="min-h-screen antialiased">{children}</body>
    </html>
  );
}
