export function NtfyIcon(props: React.ComponentProps<"svg">) {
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
      <title>ntfy</title>
      <path d="M12.597 13.693v2.156h6.205v-2.156ZM5.183 6.549v2.363l3.591 1.901l.023.01l-.023.009l-3.591 1.901v2.35l.386-.211l5.456-2.969V9.729ZM3.659 2.037C1.915 2.037.42 3.41.42 5.154v.002L.438 18.73L0 21.963l5.956-1.583h14.806c1.744 0 3.238-1.374 3.238-3.118V5.154c0-1.744-1.493-3.116-3.237-3.117h-.001zm0 2.2h17.104c.613.001 1.037.447 1.037 1.017v10.517c0 .57-.424 1.017-1.037 1.017H5.666L3.659 19.34V5.254c0-.57.424-1.017 1.037-1.017Z" />
    </svg>
  );
}
