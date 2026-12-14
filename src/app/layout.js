import localFont from "next/font/local";
import { ThemeProvider } from "next-themes";
import "./globals.css";

const sans = localFont({
  src: "../../node_modules/next/dist/next-devtools/server/font/geist-latin.woff2",
  variable: "--font-geist-sans",
  weight: "100 900",
});
const mono = localFont({
  src: "../../node_modules/next/dist/next-devtools/server/font/geist-mono-latin.woff2",
  variable: "--font-geist-mono",
  weight: "100 900",
});
export const metadata = {
  title: { default: "Saldo", template: "%s · Saldo" },
  description: "Your spending, savings and transactions in Canadian dollars.",
};
export default function RootLayout({ children }) {
  return (
    <html
      lang="en-CA"
      suppressHydrationWarning
      className={sans.variable + " " + mono.variable + " antialiased"}
    >
      <body>
        <ThemeProvider
          attribute="class"
          defaultTheme="system"
          enableSystem
          disableTransitionOnChange
        >
          {children}
        </ThemeProvider>
      </body>
    </html>
  );
}
