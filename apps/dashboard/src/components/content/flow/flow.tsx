"use client";

import { Add, Alert, Error as ErrorIcon, Warning } from "@openstatus/icons";

import "@xyflow/react/dist/style.css";
import { cn } from "@openstatus/ui/lib/utils";
import {
  Background,
  BaseEdge,
  Controls,
  type Edge,
  EdgeLabelRenderer,
  type EdgeProps,
  type EdgeTypes,
  Handle,
  type Node,
  type NodeTypes,
  Position,
  ReactFlow,
  type ReactFlowInstance,
} from "@xyflow/react";
import * as React from "react";

import { StatusDot } from "@/components/common/status/dot";

import { type Point, gutterRoute, insertRoute } from "./route";

type Glyph = React.ComponentType<{ className?: string }>;

const pressable =
  "nodrag nopan focus-visible:ring-ring/50 outline-none transition duration-150 ease-out focus-visible:ring-3 active:scale-97 motion-reduce:transition-none";

const scrollerOf = (el: HTMLElement) => {
  for (let node = el.parentElement; node; node = node.parentElement) {
    if (/(auto|scroll)/.test(getComputedStyle(node).overflowY)) return node;
  }
  return null;
};

/**
 * The height that makes the page end exactly at the bottom of its scroller,
 * whatever sits above and below the element. Undefined until measured, and
 * where nothing scrolls: the CSS height stands in.
 */
function useRemainingHeight(ref: React.RefObject<HTMLElement | null>) {
  const [height, setHeight] = React.useState<number>();

  React.useLayoutEffect(() => {
    const el = ref.current;
    const scroller = el ? scrollerOf(el) : null;
    if (!el || !scroller) return;
    // the scroller's child the element sits in: siblings (a docked panel)
    // have their own height
    let content: Element = el;
    while (content.parentElement && content.parentElement !== scroller) {
      content = content.parentElement;
    }
    const measure = () => {
      const box = content.getBoundingClientRect();
      // everything in that child but the element itself
      const rest =
        box.bottom -
        scroller.getBoundingClientRect().top +
        scroller.scrollTop -
        el.getBoundingClientRect().height;
      setHeight(Math.floor(scroller.clientHeight - rest));
    };
    measure();
    // the content resizes when anything around the element does
    const observer = new ResizeObserver(measure);
    observer.observe(scroller);
    observer.observe(content);
    return () => observer.disconnect();
  }, [ref]);

  return height;
}

// room around the graph, and where its top sits when the canvas opens
const PAD = 24;

function useSize(ref: React.RefObject<HTMLElement | null>) {
  const [size, setSize] = React.useState<{ w: number; h: number }>();
  React.useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () => setSize({ w: el.clientWidth, h: el.clientHeight });
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [ref]);
  return size;
}

/**
 * A read-only graph the page lays out itself: nothing is dragged, connected
 * or selected. The wheel scrolls the page, or the graph once it is larger
 * than the canvas. Opens on `head` at full size.
 */
export function FlowCanvas({
  nodes,
  edges,
  nodeTypes,
  edgeTypes,
  head,
  onReady,
  onPaneClick,
  className,
  children,
  ...props
}: React.ComponentProps<"div"> & {
  nodes: Node[];
  edges: Edge[];
  nodeTypes: NodeTypes;
  edgeTypes?: EdgeTypes;
  /** The x of the node the canvas centres on when it opens. */
  head: number;
  onReady?: (flow: ReactFlowInstance) => void;
  /** A click on the background, not a drag: where a selection is dropped. */
  onPaneClick?: () => void;
}) {
  const frame = React.useRef<HTMLDivElement>(null);
  const flow = React.useRef<ReactFlowInstance | null>(null);
  const down = React.useRef<{ x: number; y: number } | null>(null);
  const height = useRemainingHeight(frame);
  const size = useSize(frame);
  const xs = nodes.flatMap((n) => [
    n.position.x,
    n.position.x + (n.width ?? 0),
  ]);
  const bottom = Math.max(
    0,
    ...nodes.map((n) => n.position.y + (n.height ?? 0)),
  );
  const left = Math.min(0, ...xs) - PAD;
  const right = Math.max(0, ...xs) + PAD;
  const w = size?.w ?? 0;
  const h = size?.h ?? 0;
  // a graph that fits leaves the wheel to the page
  const overflows = size ? bottom + PAD * 2 > h || right - left > w : false;

  return (
    <div
      ref={frame}
      data-slot="flow-canvas"
      className={cn(
        "@container relative h-(--flow-canvas-height) min-h-80 overflow-hidden rounded-lg border",
        className,
      )}
      // a node reached with Tab can sit outside the view: pan to it, and undo
      // the scroll the browser applied to a frame that must not scroll
      style={height ? { height } : undefined}
      // at the graph's top or bottom the wheel goes on to the page: stopped
      // here, the canvas never sees it and so cannot swallow it
      onPointerDownCapture={(event) => {
        down.current = { x: event.clientX, y: event.clientY };
      }}
      onWheelCapture={(event) => {
        const view = flow.current?.getViewport();
        if (!view || !overflows || event.ctrlKey) return;
        if (Math.abs(event.deltaX) > Math.abs(event.deltaY)) return;
        const top = PAD * view.zoom;
        const end = h - Math.max(bottom + PAD, h - PAD) * view.zoom;
        if (
          (event.deltaY < 0 && view.y >= top - 1) ||
          (event.deltaY > 0 && view.y <= end + 1)
        ) {
          event.stopPropagation();
        }
      }}
      onFocusCapture={(event) => {
        const target = event.target as HTMLElement;
        if (!target.matches(":focus-visible")) return;
        const id = target
          .closest<HTMLElement>(".react-flow__node")
          ?.getAttribute("data-id");
        const node = id ? flow.current?.getNode(id) : undefined;
        for (const el of [
          frame.current,
          frame.current?.querySelector(".react-flow"),
        ]) {
          el?.scrollTo(0, 0);
        }
        // measured after the reset, or the browser's scroll hides that it is cut off
        const box = frame.current?.getBoundingClientRect();
        const rect = target.getBoundingClientRect();
        if (!box || !flow.current) return;
        const inside =
          rect.left >= box.left &&
          rect.right <= box.right &&
          rect.top >= box.top &&
          rect.bottom <= box.bottom;
        if (inside) return;
        // a control on an edge sits in no node: go to where it is on screen
        const centre = node
          ? {
              x: node.position.x + (node.width ?? 0) / 2,
              y: node.position.y + (node.height ?? 0) / 2,
            }
          : target.closest(".react-flow")
            ? flow.current.screenToFlowPosition({
                x: rect.left + rect.width / 2,
                y: rect.top + rect.height / 2,
              })
            : undefined;
        if (!centre) return;
        void flow.current.setCenter(centre.x, centre.y, {
          zoom: flow.current.getZoom(),
        });
      }}
      {...props}
    >
      <ReactFlow
        nodes={nodes}
        edges={edges}
        nodeTypes={nodeTypes}
        edgeTypes={edgeTypes}
        onInit={(instance) => {
          flow.current = instance;
          instance.setViewport({
            x: (frame.current?.clientWidth ?? 0) / 2 - head,
            y: PAD,
            zoom: 1,
          });
          onReady?.(instance);
        }}
        // the end of a drag on the background is not a click on it
        onPaneClick={(event) => {
          const from = down.current;
          if (
            from &&
            Math.hypot(event.clientX - from.x, event.clientY - from.y) > 4
          ) {
            return;
          }
          onPaneClick?.();
        }}
        minZoom={0.25}
        maxZoom={1.25}
        nodesDraggable={false}
        nodesConnectable={false}
        nodesFocusable={false}
        edgesFocusable={false}
        elementsSelectable={false}
        zoomOnScroll={false}
        panOnScroll={overflows}
        preventScrolling={false}
        // panning stops at the graph's edges, and where it opens is inside them
        translateExtent={[
          [Math.min(left, head - w / 2), -PAD],
          [Math.max(right, head + w / 2), Math.max(bottom + PAD, h - PAD)],
        ]}
        proOptions={{ hideAttribution: true }}
      >
        <Background gap={16} size={1} />
        <Controls showInteractive={false} />
      </ReactFlow>
      {children}
    </div>
  );
}

/**
 * A bar floating over a `FlowCanvas`, as its child: what a draft needs
 * (discard, save) without moving the page when it appears. Bottom right,
 * across from the zoom controls and clear of the steps down the middle.
 */
export function FlowBar({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="flow-bar"
      role="group"
      className={cn(
        "bg-background animate-in fade-in slide-in-from-bottom-1 absolute right-4 bottom-4 flex items-center gap-1 rounded-lg border p-1 shadow-sm duration-200 ease-out motion-reduce:animate-none",
        className,
      )}
      {...props}
    />
  );
}

/** The sentence in a `FlowBar`. A narrow canvas keeps it for screen readers only. */
export function FlowBarText({
  tone = "muted",
  className,
  ...props
}: React.ComponentProps<"p"> & { tone?: "muted" | "destructive" }) {
  return (
    <p
      data-slot="flow-bar-text"
      data-tone={tone}
      className={cn(
        "text-muted-foreground data-[tone=destructive]:text-destructive px-2 text-sm whitespace-nowrap @max-sm:sr-only",
        className,
      )}
      {...props}
    />
  );
}

const handle = "!size-px !min-h-0 !min-w-0 !border-0 !bg-transparent opacity-0";

/** The invisible anchors edges attach to; `loop` adds the pair a loop-back edge uses. */
export function FlowHandles({ loop = false }: { loop?: boolean }) {
  return (
    <>
      <Handle type="target" position={Position.Top} className={handle} />
      <Handle type="source" position={Position.Bottom} className={handle} />
      {loop ? (
        <>
          <Handle
            id="loop-in"
            type="target"
            position={Position.Left}
            className={handle}
          />
          <Handle
            id="loop-out"
            type="source"
            position={Position.Left}
            className={handle}
          />
          <Handle
            id="skip-out"
            type="source"
            position={Position.Right}
            className={handle}
          />
        </>
      ) : null}
    </>
  );
}

/**
 * A step: one line, selectable. `issue` colours the border and adds its mark,
 * so the state never rests on colour alone.
 */
export function FlowStep({
  icon: Icon,
  issue,
  time,
  className,
  children,
  ...props
}: React.ComponentProps<"button"> & {
  icon: Glyph;
  issue?: "error" | "warning";
  time?: React.ReactNode;
}) {
  const Mark = issue === "error" ? ErrorIcon : Warning;
  return (
    <button
      type="button"
      data-slot="flow-step"
      data-issue={issue}
      className={cn(
        pressable,
        "bg-card text-muted-foreground hover:bg-muted/50 aria-pressed:border-ring aria-pressed:ring-ring/50 data-[issue=error]:border-destructive/60 data-[issue=warning]:border-warning/60 flex h-full w-full items-center gap-2 rounded-lg border px-3 text-left text-sm shadow-xs aria-pressed:ring-3",
        className,
      )}
      {...props}
    >
      <Icon aria-hidden className="size-4 shrink-0" />
      <span className="min-w-0 flex-1 truncate">{children}</span>
      {issue ? (
        <Mark
          role="img"
          aria-label={issue === "error" ? "Has an error" : "Has a warning"}
          className={cn(
            "size-3.5 shrink-0",
            issue === "error" ? "text-destructive" : "text-warning",
          )}
        />
      ) : null}
      {time}
    </button>
  );
}

/** A value inside a step's label: what the step is set to, in the foreground. */
export function FlowValue({
  mono = false,
  className,
  ...props
}: React.ComponentProps<"span"> & { mono?: boolean }) {
  return (
    <span
      data-slot="flow-value"
      className={cn(
        "text-foreground font-medium",
        mono && "font-mono tabular-nums",
        className,
      )}
      {...props}
    />
  );
}

/** A small square inline in a label, before the word it colours: a severity, an urgency. */
export function FlowMark({
  variant,
}: {
  variant: React.ComponentProps<typeof StatusDot>["variant"];
}) {
  return (
    <StatusDot
      data-slot="flow-mark"
      variant={variant}
      shape="square"
      size="sm"
      className="mr-1 ml-0.5 align-middle"
    />
  );
}

/** A few small glyphs inline in a label: where a step sends, not what each target is called. */
export function FlowGlyphs({
  glyphs,
  className,
  ...props
}: React.ComponentProps<"span"> & {
  glyphs: { key: string; icon: Glyph; warning?: boolean }[];
}) {
  return (
    <span
      aria-hidden
      data-slot="flow-glyphs"
      className={cn(
        // muted like the step's own icon: a logo must not outweigh the label.
        // `align-middle` centres on the lowercase letters, a pixel below the
        // centre of the capital and the digit the glyphs sit between
        "relative -top-px mx-0.5 inline-flex items-center gap-1 align-middle",
        className,
      )}
      {...props}
    >
      {glyphs.map(({ key, icon: Icon, warning }) => (
        <Icon
          key={key}
          className={cn("size-3.5 shrink-0", warning && "text-warning")}
        />
      ))}
    </span>
  );
}

/** When a step starts, counted from the trigger; `meaning` is read out and shown on hover. */
export function FlowTime({
  meaning,
  className,
  children,
  ...props
}: React.ComponentProps<"span"> & { meaning: string }) {
  return (
    <span
      data-slot="flow-time"
      title={meaning}
      className={cn(
        "text-muted-foreground shrink-0 font-mono text-xs tabular-nums",
        className,
      )}
      {...props}
    >
      {children}
      <span className="sr-only">. {meaning}</span>
    </span>
  );
}

/** The head of one arm of a branch: "If …", "Otherwise". `issue` marks it as a step is marked. */
export function FlowArm({
  label,
  issue,
  className,
  children,
  ...props
}: React.ComponentProps<"button"> & {
  label: string;
  issue?: "error" | "warning";
}) {
  const Mark = issue === "error" ? ErrorIcon : Warning;
  return (
    <button
      type="button"
      data-slot="flow-arm"
      data-issue={issue}
      className={cn(
        pressable,
        "bg-muted text-muted-foreground hover:text-foreground aria-pressed:border-ring aria-pressed:ring-ring/50 data-[issue=error]:border-destructive/60 data-[issue=warning]:border-warning/60 flex h-full w-full items-center justify-center gap-1.5 rounded-full border border-transparent px-3 text-xs aria-pressed:ring-3",
        className,
      )}
      {...props}
    >
      <span className="text-foreground shrink-0 font-medium whitespace-nowrap">
        {label}
      </span>
      {children ? <span className="truncate">{children}</span> : null}
      {issue ? (
        <Mark
          role="img"
          aria-label={issue === "error" ? "Has an error" : "Has a warning"}
          className={cn(
            "size-3.5 shrink-0",
            issue === "error" ? "text-destructive" : "text-warning",
          )}
        />
      ) : null}
    </button>
  );
}

/** What starts the graph. Not a step: dashed, with a title and one line under it. */
export function FlowTrigger({
  title,
  className,
  children,
  ...props
}: React.ComponentProps<"button"> & { title: string }) {
  return (
    <button
      type="button"
      data-slot="flow-trigger"
      className={cn(
        pressable,
        "text-muted-foreground hover:bg-muted/50 aria-pressed:border-ring aria-pressed:ring-ring/50 flex h-full w-full flex-col justify-center gap-0.5 rounded-lg border border-dashed px-3 text-left text-sm aria-pressed:border-solid aria-pressed:ring-3",
        className,
      )}
      {...props}
    >
      <span className="flex items-center gap-2">
        <Alert aria-hidden className="size-4 shrink-0" />
        <span className="text-foreground truncate font-medium">{title}</span>
      </span>
      <span className="truncate pl-6 text-xs">{children}</span>
    </button>
  );
}

/** The dashed button that ends the graph: add a step after the last one. */
export function FlowAdd({
  className,
  children,
  ...props
}: React.ComponentProps<"button">) {
  return (
    <button
      type="button"
      data-slot="flow-add"
      className={cn(
        pressable,
        "text-muted-foreground hover:bg-muted hover:text-foreground flex h-full w-full items-center justify-center gap-1.5 rounded-lg border border-dashed text-sm",
        className,
      )}
      {...props}
    >
      <Add aria-hidden className="size-4" />
      {children}
    </button>
  );
}

/** The "+" on a connector. Always shown: a control that waits for hover does not exist on touch. */
export function FlowInsert({
  className,
  ...props
}: React.ComponentProps<"button">) {
  return (
    <button
      type="button"
      data-slot="flow-insert"
      className={cn(
        pressable,
        // the hit area stops short of the next control, 26px away at the
        // closest. A finger gets 44px across and the 32px between two steps.
        "bg-background text-muted-foreground hover:bg-muted hover:text-foreground relative flex size-5 items-center justify-center rounded-full border before:absolute before:-inset-0.75 pointer-coarse:before:-inset-x-3 pointer-coarse:before:-inset-y-1.5",
        className,
      )}
      {...props}
    >
      <Add aria-hidden className="size-3" />
    </button>
  );
}

/** A path through the points, its corners rounded. */
function cornered(points: Point[], radius = 5) {
  const pts = points.filter(
    (p, i) =>
      i === 0 || p[0] !== points[i - 1]?.[0] || p[1] !== points[i - 1]?.[1],
  );
  return pts
    .map(([x, y], i) => {
      const prev = pts[i - 1];
      const next = pts[i + 1];
      if (!prev) return `M ${x} ${y}`;
      if (!next) return `L ${x} ${y}`;
      const toward = (p: Point) => {
        const length = Math.hypot(p[0] - x, p[1] - y);
        const r = Math.min(radius, length / 2);
        return `${x + ((p[0] - x) / length) * r} ${y + ((p[1] - y) / length) * r}`;
      };
      return `L ${toward(prev)} Q ${x} ${y} ${toward(next)}`;
    })
    .join(" ");
}

function EdgeControl({
  x,
  y,
  children,
}: {
  x: number;
  y: number;
  children: React.ReactNode;
}) {
  return (
    <EdgeLabelRenderer>
      <div
        data-slot="flow-insert-edge"
        className="nodrag nopan pointer-events-auto absolute"
        style={{ transform: `translate(-50%, -50%) translate(${x}px, ${y}px)` }}
      >
        {children}
      </div>
    </EdgeLabelRenderer>
  );
}

/**
 * An edge that runs down its source's column and turns `lift` above the node
 * it enters, where its control sits. Edges into one node all turn there, so
 * none crosses the columns between.
 */
export function FlowInsertEdge({
  id,
  sourceX,
  sourceY,
  targetX,
  targetY,
  style,
  lift,
  children,
}: EdgeProps & { lift: number; children?: React.ReactNode }) {
  const turn = targetY - lift;
  const path = cornered(
    insertRoute([sourceX, sourceY], [targetX, targetY], lift),
  );
  return (
    <>
      <BaseEdge id={id} path={path} style={style} />
      {children ? (
        <EdgeControl x={targetX} y={turn}>
          {children}
        </EdgeControl>
      ) : null}
    </>
  );
}

/**
 * An edge that leaves its source sideways and runs in a gutter, `reach` past
 * the node it is drawn around: a loop back up, or a way past what is below.
 */
export function FlowGutterEdge({
  id,
  sourceX,
  sourceY,
  targetX,
  targetY,
  targetPosition,
  style,
  reach,
  lift,
  label,
  children,
}: EdgeProps & { reach: number; lift: number; children?: React.ReactNode }) {
  const back = targetPosition !== Position.Top;
  const route = gutterRoute([sourceX, sourceY], [targetX, targetY], {
    reach,
    lift,
    back,
  });
  const turn = targetY - lift;
  const x = route[1]?.[0] ?? sourceX;
  const path = cornered(route);
  return (
    <>
      <BaseEdge
        id={id}
        path={path}
        label={label}
        labelX={x}
        labelY={(sourceY + (back ? targetY : turn)) / 2}
        style={{ strokeDasharray: "4 4", ...style }}
      />
      {children && !back ? (
        <EdgeControl x={targetX} y={turn}>
          {children}
        </EdgeControl>
      ) : null}
    </>
  );
}

/** A problem as a property value: its mark, the step it is about, which it leads to, and what is wrong. */
export function FlowIssue({
  issue,
  detail,
  className,
  children,
  ...props
}: React.ComponentProps<"button"> & {
  issue: "error" | "warning";
  detail?: string;
}) {
  const Mark = issue === "error" ? ErrorIcon : Warning;
  return (
    <button
      type="button"
      data-slot="flow-issue"
      className={cn(
        "hover:text-foreground focus-visible:ring-ring/50 relative flex min-w-0 flex-col gap-0.5 rounded-sm text-left transition-colors duration-150 ease-out outline-none before:absolute before:-inset-x-1 before:-inset-y-2 focus-visible:ring-3",
        className,
      )}
      {...props}
    >
      <span className="flex min-w-0 items-center gap-1.5">
        <Mark
          aria-hidden
          className={cn(
            "size-3.5 shrink-0",
            issue === "error" ? "text-destructive" : "text-warning",
          )}
        />
        <span className="truncate">{children}</span>
      </span>
      {detail ? (
        <span className="text-muted-foreground font-sans text-xs text-pretty">
          {detail}
        </span>
      ) : null}
    </button>
  );
}
