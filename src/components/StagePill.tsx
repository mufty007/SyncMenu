import { STAGE, stageItems, stageLabel, stageOf } from "../lib/kitchen";
import { useIsLive } from "../lib/live";

/** An order's progress. The same words and color on every screen. */
export function StagePill({ status, items }: { status: string; items: Parameters<typeof stageItems>[0] }) {
  const list = stageItems(items);
  const stage = stageOf(status, list);
  return (
    <span className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-1 text-xs font-medium ${STAGE[stage].soft}`}>
      <span className={`size-1.5 rounded-full ${STAGE[stage].dot}`} />
      {stageLabel(stage, list)}
    </span>
  );
}

/** Shows whether changes from the other screens arrive instantly. */
export function LiveDot({ restaurantId }: { restaurantId: string }) {
  const live = useIsLive(restaurantId);
  return (
    <span className="flex items-center gap-2 whitespace-nowrap text-sm text-smoke" title={live ? "Changes on other screens show up instantly" : "Checking for changes every few seconds"}>
      <span className={`size-2.5 rounded-full border-2 border-white ring-1 ${live ? "bg-live ring-live/40" : "bg-amber ring-amber/40"}`} />
      {live ? "Live" : "Connecting"}
    </span>
  );
}
