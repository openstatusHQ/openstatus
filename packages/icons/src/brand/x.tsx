export function XIcon(props: React.ComponentProps<"svg">) {
  return (
    <svg
      role="img"
      // Simple Icons draw to the edge of the box; the line icons keep a
      // margin. Padding the box sizes this mark like the icons beside it.
      viewBox="-2 -2 28 28"
      xmlns="http://www.w3.org/2000/svg"
      fill="currentColor"
      {...props}
    >
      <title>X</title>
      <path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z" />
    </svg>
  );
}
