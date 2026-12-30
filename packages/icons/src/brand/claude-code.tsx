export function ClaudeCodeIcon(props: React.ComponentProps<"svg">) {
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
      <title>Claude Code</title>
      <path d="M21 10.5h3v3h-3v3h-1.5v3H18v-3h-1.5v3H15v-3H9v3H7.5v-3H6v3H4.5v-3H3v-3H0v-3h3v-6h18Zm-15 0h1.5v-3H6Zm10.5 0H18v-3h-1.5z" />
    </svg>
  );
}
