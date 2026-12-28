import { createContext, use } from "react";

/** Whether the screen is the one showing: a kept screen stays mounted while another one shows. */
export const ScreenShown = createContext(true);

/**
 * For what a screen puts over the page, outside its own element: it is there only while the screen
 * shows.
 */
export const useScreenShown = () => use(ScreenShown);
