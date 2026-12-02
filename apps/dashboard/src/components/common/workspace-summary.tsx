/** A workspace as avatar, name and `slug plan` line. */
export function WorkspaceSummary({
  slug,
  name,
  plan,
}: {
  slug: string;
  name?: string | null;
  plan: string;
}) {
  return (
    <div data-slot="workspace-summary" className="flex items-center gap-3">
      <div className="size-8 shrink-0 overflow-hidden rounded-lg">
        <img
          src={`https://api.dicebear.com/9.x/glass/svg?seed=${slug}`}
          alt=""
        />
      </div>
      <div className="grid min-w-0 text-sm leading-tight">
        <div className="truncate font-medium">
          {name || "Untitled Workspace"}
        </div>
        <div className="truncate text-xs">
          <span className="font-commit-mono tracking-tight">{slug}</span>{" "}
          <span className="text-muted-foreground">
            {plan === "team" ? "pro" : plan}
          </span>
        </div>
      </div>
    </div>
  );
}
