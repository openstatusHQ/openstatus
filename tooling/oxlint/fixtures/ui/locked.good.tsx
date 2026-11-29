import { formatDate } from "@/lib/utils";
import { createElement } from "react";

declare const Button: any;
declare const Stack: any;
declare const Tabs: any;

export function Page() {
  return (
    <>
      <Stack gap="2" align="center">
        <Button variant="outline" size="sm">
          Save
        </Button>
        <Tabs.List {...{ value: "a" }} />
      </Stack>
    </>
  );
}

export const composed = createElement(Button);

export const format = formatDate;
