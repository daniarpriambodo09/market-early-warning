import type { Metadata } from "next";
import { Inter_Tight, Inter, Instrument_Serif } from "next/font/google";
import { SmoothScrollProvider } from "@/components/SmoothScrollProvider";
import "./globals.css";

const interTight = Inter_Tight({
  variable: "--font-display",
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
});

const inter = Inter({
  variable: "--font-body",
  subsets: ["latin"],
  weight: ["400", "500", "600"],
});

const instrumentSerif = Instrument_Serif({
  variable: "--font-italic",
  subsets: ["latin"],
  weight: "400",
  style: "italic",
});

export const metadata: Metadata = {
  title: "GarudaPulse — Sistem Peringatan Dini Gejolak Pasar Modal Indonesia",
  description:
    "Sistem peringatan dini risiko pasar modal Indonesia (^JKSE & USD/IDR) berbasis fusi multimodal IndoBERT ONNX INT8 dan LightGBM 4-Fold CV.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="id"
      className={`${interTight.variable} ${inter.variable} ${instrumentSerif.variable} h-full antialiased`}
    >
      <body className="min-h-full bg-[#F8FAFC] text-[#090D16] font-sans selection:bg-[#090D16] selection:text-[#F8FAFC]">
        <SmoothScrollProvider>{children}</SmoothScrollProvider>
      </body>
    </html>
  );
}
