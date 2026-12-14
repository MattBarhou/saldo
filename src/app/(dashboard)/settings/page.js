import { ThemeChoice } from "@/components/shell/shell";
export const metadata = { title: "Settings" };
export default function Settings() {
  return (
    <section className="panel max-w-md">
      <h2>Appearance</h2>
      <ThemeChoice />
    </section>
  );
}
