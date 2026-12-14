import { useEffect, useState } from "react";
import { bus } from "../ipc/bus";
import type { PlotInk } from "./common/plotDialogModel";

/** Subscribe the shell to the model surface's event. */
export function useModelPlot(): { open: boolean; ink?: PlotInk; outPath?: string; close: () => void } {
  const [state, setState] = useState<{ open: boolean; ink?: PlotInk; outPath?: string }>({ open: false });
  useEffect(
    () => bus.on("plot:model", (e) => setState({ open: true, ink: e.ink, outPath: e.outPath })),
    [],
  );
  return { ...state, close: () => setState({ open: false }) };
}
