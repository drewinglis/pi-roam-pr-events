import { prEventsPlugin } from "./plugin.ts";

export const messages = prEventsPlugin.messages({
	en: {
		kindTitle: "Pull request events",
		toolsNote: "Agents can watch a pull request: a message wakes them when something happens on it.",
		toolsHidden: "Disabled here: agents here and below can't watch pull requests.",
		toolSubscribe: "Watch a pull request",
		toolUnsubscribe: "Stop watching one",
		toolList: "List those watched",
		widget: "Pull requests",
		merged: "Merged",
		closed: "Closed",
		conflict: "Merge conflicts",
		changes: "Changes requested",
		draft: "Draft",
		approved: "Approved",
		ready: "Ready for review",
		ciPassed: "CI passed",
		ciRunning: (passed: number, all: number) => `CI: ${passed} of ${all} done`,
		ciFailed: (failed: number, all: number) => `CI: ${failed} of ${all} failed`,
		ciHidden: "CI can't be read",
		unreadable: "Can't be read now",
		showMore: (count: number) => `Show ${count} more`,
		showLess: "Show less",
		dismiss: (title: string) => `Dismiss ${title}`,
	},
});
