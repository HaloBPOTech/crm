import type { Metadata } from "next";
import { Geist } from "next/font/google";
import { cookies } from "next/headers";
import { Providers } from "@/components/providers";
import type { Theme } from "@/components/theme-provider";
import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "yourCRM",
  description: "Accounts, intake, and team for Solar Exit.",
};

function themeFromCookie(value: string | undefined): Theme {
  return value === "light" || value === "dark" ? value : "dark"
}

export default async function RootLayout({
  children,
}: {
  children: React.ReactNode
}) {
  const theme = themeFromCookie((await cookies()).get("theme")?.value)
  return (
    <html
      lang="en"
      className={`${geistSans.variable} ${theme} h-full antialiased`}
      style={{ colorScheme: theme }}
      suppressHydrationWarning
    >
      <body className={`${geistSans.className} min-h-full flex flex-col`}>
        <Providers initialTheme={theme}>{children}</Providers>
      </body>
    </html>
  );
}
