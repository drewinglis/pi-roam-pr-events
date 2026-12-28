import { toolSwitches } from "@earendil-works/pi-roam/v1/harness";
import { prEventsPlugin } from "./plugin.ts";

export { messages } from "./messages.ts";

export const PR_SWITCHES = ["subscribe", "unsubscribe", "list"] as const;

/** Which of the tools agents get: a switch each, which a place can override or hide. */
export const PrEventsKind = prEventsPlugin.thing("tools", toolSwitches(PR_SWITCHES, "Pull request events"));
