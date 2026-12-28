import { prEventsPlugin } from "./plugin.ts";

export const messages = prEventsPlugin.messages({
	en: {
		kindTitle: "Pull request events",
		toolsNote: "Agents can watch a pull request: a message wakes them when something happens on it.",
		toolsHidden: "Disabled here: agents here and below can't watch pull requests.",
		toolSubscribe: "Watch a pull request",
		toolUnsubscribe: "Stop watching one",
		toolList: "List those watched",
	},
});
