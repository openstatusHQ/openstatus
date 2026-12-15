import { CodeList } from "@/components/common/code-list";

export function CodeListFixture() {
  return (
    <CodeList
      items={[
        {
          label: "Check the health of a monitor before a release.",
          code: "How did the checkout API perform over the last 7 days?",
        },
        {
          label: "Status reports",
          code: "list_status_reports\nget_status_report\ncreate_status_report",
        },
      ]}
    />
  );
}
