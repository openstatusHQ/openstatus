export type Point = [number, number];

/** Down the source's column, across `lift` above the target, then into it. */
export function insertRoute(source: Point, target: Point, lift: number) {
  const turn = target[1] - lift;
  return [source, [source[0], turn], [target[0], turn], target] as Point[];
}

/**
 * Sideways into a gutter `reach` past the node the edge is drawn around, then
 * back into that node's side (`back`, a loop) or on to the top of the target.
 */
export function gutterRoute(
  source: Point,
  target: Point,
  { reach, lift, back }: { reach: number; lift: number; back: boolean },
) {
  const x = back ? target[0] - reach : source[0] + reach;
  const turn = target[1] - lift;
  const route: Point[] = back
    ? [source, [x, source[1]], [x, target[1]], target]
    : [source, [x, source[1]], [x, turn], [target[0], turn], target];
  return route;
}
