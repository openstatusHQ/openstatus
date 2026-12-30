import { redirect } from "next/navigation";

import RootLoading from "@/app/loading";

export default function Page() {
  redirect("/overview");
  return <RootLoading />;
}
