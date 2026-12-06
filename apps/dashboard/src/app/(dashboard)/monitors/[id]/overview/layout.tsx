import { Sidebar } from "@/app/(dashboard)/monitors/[id]/sidebar";
import {
  AppPageSplit,
  AppPageSplitAside,
  AppPageSplitContent,
} from "@/components/content/layout/app-page";
import {
  RIGHT_SIDEBAR_COOKIE,
  getSidebarDefaultOpen,
} from "@/lib/sidebar-cookie";

export default async function Layout({
  children,
}: {
  children: React.ReactNode;
}) {
  const defaultOpen = await getSidebarDefaultOpen(RIGHT_SIDEBAR_COOKIE, false);
  return (
    <AppPageSplit defaultOpen={defaultOpen} cookieName={RIGHT_SIDEBAR_COOKIE}>
      <AppPageSplitContent>{children}</AppPageSplitContent>
      <AppPageSplitAside>
        <Sidebar />
      </AppPageSplitAside>
    </AppPageSplit>
  );
}
