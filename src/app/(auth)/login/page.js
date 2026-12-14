import { Brand } from "@/components/shell/brand";
import { AuthForm } from "@/components/shell/auth";
export const metadata = { title: "Sign in" };
export default function Login() {
  return (
    <main className="grid min-h-dvh place-items-center p-4">
      <div className="panel grid w-full max-w-sm gap-6">
        <Brand />
        <h1>Sign in</h1>
        <AuthForm />
        <p className="text-sm text-muted-foreground">
          Access is by invitation only. Registration is closed.
        </p>
      </div>
    </main>
  );
}
