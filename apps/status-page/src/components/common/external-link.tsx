// No `data-slot`: as the child of a `Button asChild` it would replace the button's own.
export function ExternalLink({
  target = "_blank",
  rel = "noreferrer",
  ...props
}: React.ComponentProps<"a">) {
  return <a target={target} rel={rel} {...props} />;
}
