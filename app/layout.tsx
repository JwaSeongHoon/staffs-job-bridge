import type { Metadata } from "next";
import { Hanken_Grotesk, Noto_Sans_KR } from "next/font/google";
import { AppProvider } from "@/components/AppProvider";
import { loadConfig } from "@/lib/config/server";
import "./globals.css";

// STAFFS 디자인 시스템: 영문 Hanken Grotesk, 한글은 Noto Sans KR로 보완(빌드 시 내려받아 자체 제공)
const hanken = Hanken_Grotesk({ subsets: ["latin"], weight: ["400", "500", "600", "700", "800"], variable: "--font-hanken", display: "swap" });
const notoKr = Noto_Sans_KR({ subsets: ["latin"], weight: ["400", "500", "600", "700"], variable: "--font-noto-kr", display: "swap", preload: false });

export const metadata: Metadata = {
  title: "STEP-UP 상담 실무 지원",
  description: "상담 메모 → 구직역량·6대 핵심 질문 → IAP → 알선·후속 → 6개월 사후관리",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  const config = loadConfig();
  return (
    <html lang="ko" className={`${hanken.variable} ${notoKr.variable}`}>
      <body className="antialiased">
        <AppProvider config={config}>{children}</AppProvider>
      </body>
    </html>
  );
}
