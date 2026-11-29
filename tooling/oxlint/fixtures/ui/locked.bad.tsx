import { cn } from "@openstatus/ui/lib/utils"; // expect: ui-no-class-helpers
import { cva } from "class-variance-authority"; // expect: ui-no-class-helpers
import { createElement } from "react";

declare const Button: any;
declare const motion: any;
declare const DataTable: any;

export function Page() {
  return (
    <div> {/* expect: ui-no-raw-html */}
      <Button className="w-full">Save</Button> {/* expect: ui-no-style-props */}
      <Button style={{ width: 10 }}>Save</Button> {/* expect: ui-no-style-props */}
      <DataTable headerClassName="sticky" /> {/* expect: ui-no-style-props */}
      <motion.span /> {/* expect: ui-no-raw-html */}
      <Button {...{ className: "w-full" }}>Save</Button> {/* expect: ui-no-style-props */}
    </div>
  );
}

export const raw = createElement("section"); // expect: ui-no-raw-html

export const classes = [cn, cva];
