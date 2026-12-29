// The plugin's own names, which its facets share: no public API, so no other plugin imports them.

import {
	arr,
	bool,
	int,
	method,
	nul,
	obj,
	oneOf,
	Server,
	SessionId,
	type Static,
	str,
	union,
} from "@earendil-works/pi-roam/v1";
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

/** A pull request as the tray shows it. Stored: change it with a version. */
export const PrCard = obj({
	url: str(),
	title: str(),
	repo: str(),
	number: int(),
	/** The one thing to say of it, the first that holds: what ended it, then what needs work, then where it stands. */
	state: oneOf("merged", "closed", "conflict", "changes", "draft", "approved", "ready"),
	/** `null`: the forge's token may not read its checks. */
	ci: union([obj({ passed: int(), pending: int(), failed: int() }), nul()]),
	/** It can't be read now: the rest is what the last read said. */
	failing: bool(),
});
export type PrCard = Static<typeof PrCard>;

/** The pull requests a session subscribed to, in the settings' order and then the newest first, for whoever is present in it. */
export const PrCards = prEventsPlugin.remote("cards", {
	version: 1,
	params: { session: SessionId },
	hostAddress: () => Server(),
	admission: obj({}),
	state: { cards: arr(PrCard) },
	methods: {
		/** Takes a merged or closed one off the list. */
		dismiss: method(obj({ url: str() })),
	},
	ticks: { edit: { gives: ["dismiss"] } },
});
