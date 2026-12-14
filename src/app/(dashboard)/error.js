"use client";
import { Button } from "@/components/ui/button";
export default function ErrorPage({ retry }) {
  return (
    <section role="alert" className="panel space-y-4">
      <h2>Unable to load this view</h2>
      <Button onClick={retry}>Retry</Button>
    </section>
  );
}
