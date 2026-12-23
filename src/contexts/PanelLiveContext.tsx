import { createContext, useContext, useEffect } from 'react';

/** Keeps the slide-out around the caller live until the returned function runs */
type HoldPanel = () => () => void;

const PanelLiveContext = createContext<HoldPanel | null>(null);

export const PanelLiveProvider = PanelLiveContext.Provider;

/**
 * A closed slide-out stops updating (see SlideOut), and so does whatever it
 * drew elsewhere on the page. A pop-up a panel opens over the whole window
 * calls this, so it keeps working if the panel behind it closes (a panel
 * shortcut does that). Does nothing outside a slide-out.
 */
export function useKeepPanelLive(active = true) {
  const hold = useContext(PanelLiveContext);
  useEffect(() => {
    if (active && hold) return hold();
  }, [active, hold]);
}
