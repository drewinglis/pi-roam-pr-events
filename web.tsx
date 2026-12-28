import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { CallSplitIcon, CheckRow } from "@earendil-works/pi-roam/v1/web";
import { switchesPage } from "@earendil-works/pi-roam/v1/web/harness";
import { Widgets } from "pi-roam-widgets/contract.web";
import { PR_SWITCHES, PrEventsKind } from "./contract.ts";
import { messages } from "./messages.ts";
import { prEventsPlugin } from "./plugin.ts";
import { PullRequestsWidget } from "./widget.tsx";

export default defineFacet((_host, self) => {
	self.contribute(Translations, messages.translations);
	self.contribute(Widgets, [
		{
			part: prEventsPlugin.id("pull-requests"),
			title: messages.message("widget"),
			icon: CallSplitIcon,
			order: 10,
			component: PullRequestsWidget,
		},
	]);
	switchesPage(self, PrEventsKind, {
		makeRow: CheckRow,
		title: messages.message("kindTitle"),
		icon: CallSplitIcon,
		switches: PR_SWITCHES,
		note: messages.message("toolsNote"),
		hiddenLine: messages.message("toolsHidden"),
		labels: {
			subscribe: { label: messages.message("toolSubscribe") },
			unsubscribe: { label: messages.message("toolUnsubscribe") },
			list: { label: messages.message("toolList") },
		},
	});
});
