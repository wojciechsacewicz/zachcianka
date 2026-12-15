import { createContext, type RefObject } from "react";

export const PortalHost = createContext<
  RefObject<HTMLElement | null> | undefined
>(undefined);
