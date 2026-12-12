"use client";

import { createContext } from "react";
import { LIVE_VIEW, type ConsoleView } from "../contracts/console-view";

export const ConsoleViewContext = createContext<ConsoleView>(LIVE_VIEW);
