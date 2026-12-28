import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { CallSplitIcon, CheckRow } from "@earendil-works/pi-roam/v1/web";
import { switchesPage } from "@earendil-works/pi-roam/v1/web/harness";
import { PR_SWITCHES, PrEventsKind } from "./contract.ts";
import { messages } from "./messages.ts";

export default defineFacet((_host, self) => {
	self.contribute(Translations, messages.translations);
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
