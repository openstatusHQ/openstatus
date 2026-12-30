import { Sidebar } from "@/app/(dashboard)/status-pages/[id]/sidebar";

// One panel for every tab: mounted here, it survives a tab change.
export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <>
      {children}
      <Sidebar />
    </>
  );
}
