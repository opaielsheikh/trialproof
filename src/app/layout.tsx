import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "TrialProof | Subscription Trial Audits",
  description: "Audit ad promises, paywall disclosures, and billing with Jev and deterministic checks.",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="en"><body>{children}</body></html>;
}
