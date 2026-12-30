"use client";

import dynamic from "next/dynamic";

// Split recharts out of the shared MDX bundle; SSR keeps the HTML identical.
export const SimpleChart = dynamic(() =>
  import("./simple-chart").then((m) => m.SimpleChart),
);
