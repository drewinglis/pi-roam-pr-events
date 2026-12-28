// The plugin's own names, which its facets share: no public API, so no other plugin imports them.

import { arr, bool, int, method, nul, obj, oneOf, Server, SessionId, str, union } from "@earendil-works/pi-roam/v1";
import { prEventsPlugin } from "./plugin.ts";

/** A pull request as `subscribe` answers it: where the news starts from. */
export const PrStatus = obj({
	url: str(),
	head: str(),
	/** `null`: the forge didn't say. */
	conflict: union([bool(), nul()]),
	/** `null`: the forge's token may not read them, so their results never wake the agent. */
	checks: union([obj({ passed: int(), pending: int(), failed: arr(obj({ name: str(), url: str() })) }), nul()]),
});

/** A session's subscriptions, for its own worker. */
export const Watches = prEventsPlugin.remote("watches", {
	version: 1,
	params: { session: SessionId },
	hostAddress: () => Server(),
	admission: obj({}),
	state: {},
	methods: {
		/** `asked`: whether a person's message is what the agent works on, which alone resumes a paused subscription. */
		subscribe: method(obj({ url: str(), asked: bool() }), PrStatus),
		unsubscribe: method(obj({ url: str() }), obj({ stopped: bool() })),
		list: method(obj({}), arr(obj({ url: str(), state: oneOf("watching", "paused", "failing") }))),
	},
});
