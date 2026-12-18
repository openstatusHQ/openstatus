import { HydrateClient } from "@/lib/trpc/server";

export default function Layout({
  children,
}: {
  children: React.ReactNode;
  params: Promise<{ id: string }>;
}) {
  return <HydrateClient>{children}</HydrateClient>;
}
