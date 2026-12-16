import { useCallback, useMemo, useState } from "react";

import { fieldOf } from "../../shared";
import { allTimepoints, toggleTimepoint } from "../timepoints";

export interface TimepointChoice {
  /** Every timepoint of the image, in order. */
  timepoints: number[];
  /** The ones chosen for the video, in ascending order, as it plays them. All of them at first. */
  chosen: number[];
  toggle: (t: number) => void;
  chooseAll: () => void;
  chooseNone: () => void;
}

/**
 * Which timepoints the video uses. Every one is chosen at first, and a new FOV starts again
 * with all of them.
 */
export function useTimepointChoice(count: number, sourceUrl: string | null): TimepointChoice {
  const timepoints = useMemo(() => allTimepoints(count), [count]);
  const [chosen, setChosen] = useState(timepoints);

  const owner = fieldOf(sourceUrl);
  const [choiceOwner, setChoiceOwner] = useState({ owner, timepoints });
  if (owner !== choiceOwner.owner || timepoints !== choiceOwner.timepoints) {
    setChoiceOwner({ owner, timepoints });
    setChosen(timepoints);
  }

  const toggle = useCallback((t: number) => setChosen((current) => toggleTimepoint(current, t)), []);
  const chooseAll = useCallback(() => setChosen(timepoints), [timepoints]);
  const chooseNone = useCallback(() => setChosen([]), []);

  return { timepoints, chosen, toggle, chooseAll, chooseNone };
}
