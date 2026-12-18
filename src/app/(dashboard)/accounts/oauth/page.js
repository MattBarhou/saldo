import { OAuthReturn } from "@/components/accounts/bank-link";
export const metadata = {
  title: "Return to Accounts",
  referrer: "no-referrer",
};
export default function Page() {
  return <OAuthReturn />;
}
