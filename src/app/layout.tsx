import type { Metadata } from "next";
import { Public_Sans, Geist_Mono } from "next/font/google";
import "./globals.css";

const publicSans = Public_Sans({
  variable: "--font-public-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  metadataBase: new URL("https://roi-calculator-sigma-livid.vercel.app"),
  title: "Ad ROI Calculator — Cogent Analytics",
  description: "Estimate Google Ads revenue potential by industry, service mix, cost per lead, and close rate.",
  verification: {
    google: [
      "k6Xyb-um6LdWDZ1iE7k1z4-QTKGgmMrzUwRs71fZFNk",
      "F7esdOJQf0u-_KA-tEMFFo-OIj_DuyNgW5GhX3dVzks",
    ],
  },
  openGraph: {
    title: "Ad ROI Calculator — Cogent Analytics",
    description: "Estimate revenue potential by industry benchmarks, service mix, and close rate.",
    siteName: "Cogent Analytics",
    type: "website",
  },
  twitter: {
    card: "summary_large_image",
    title: "Ad ROI Calculator — Cogent Analytics",
    description: "Estimate revenue potential by industry benchmarks, service mix, and close rate.",
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="en"
      className={`${publicSans.variable} ${geistMono.variable} h-full antialiased`}
    >
      <body className="min-h-full flex flex-col">{children}</body>
    </html>
  );
}
