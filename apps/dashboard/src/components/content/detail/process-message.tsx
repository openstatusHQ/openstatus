import { cn } from "@openstatus/ui/lib/utils";
import type { AnchorHTMLAttributes } from "react";
import { Fragment, createElement } from "react";
import { jsx, jsxs } from "react/jsx-runtime";
import rehypeReact from "rehype-react";
import remarkGfm from "remark-gfm";
import remarkParse from "remark-parse";
import remarkRehype from "remark-rehype";
import { unified } from "unified";

export function ProcessMessage({ value }: { value: string }) {
  const result = unified()
    .use(remarkParse)
    .use(remarkGfm)
    .use(remarkRehype)
    .use(rehypeReact, {
      createElement,
      Fragment,
      jsx,
      jsxs,
      components: {
        a: (props: AnchorHTMLAttributes<HTMLAnchorElement>) => {
          return (
            <a
              target="_blank"
              rel="noreferrer"
              className="underline"
              {...props}
            />
          );
        },
      } as { [key: string]: React.ComponentType<unknown> },
    })
    .processSync(value).result;

  return result;
}

/** Product copy written in markdown, such as setup steps: inline code reads without its backticks. */
export function MessageProse({
  className,
  ...props
}: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="message-prose"
      className={cn(
        // a fenced block matches `Code`: tokens, not the plugin's slate
        "prose prose-sm dark:prose-invert prose-code:before:content-none prose-code:after:content-none prose-pre:bg-muted prose-pre:text-foreground prose-pre:rounded-md prose-pre:border prose-pre:p-2 prose-pre:text-xs max-w-none text-sm",
        className,
      )}
      {...props}
    />
  );
}
