// The count of watched pull requests, which pi-roam-otel exports where it is installed.

import { Things } from "@earendil-works/pi-roam/v1/server";
import type { Gauge } from "pi-roam-otel/contract.server";
import { WatchStore } from "./store.ts";
import { type ListedState, listedState } from "./subscriptions.ts";

/** A pull request several sessions watch counts once, under the first of these that one of them has it in. */
const STATES = ["watching", "failing", "paused"] as const satisfies readonly ListedState[];

export const watchedGauge: Gauge = {
	name: "pi_roam.pr_events.watched",
	unit: "{pull_request}",
	description: "Pull requests that sessions watch, by state, without those of archived sessions.",
	read: async (ctx) => {
		const all = await (await ctx.get(WatchStore, {})).all({}, ctx);
		const sessions = [...new Set(all.map(({ session }) => session))];
		const found =
			sessions.length === 0 ? [] : await (await ctx.get(Things, {})).archivedOf({ workspaces: sessions }, ctx);
		const live = new Set<string>(found.filter(({ archived }) => !archived).map(({ workspace }) => workspace));
		const byUrl = Map.groupBy(
			all.filter(({ session }) => live.has(session)),
			({ url }) => url,
		);
		const states = [...byUrl.values()].map((watches) =>
			STATES.find((state) => watches.some((watch) => listedState(watch.state) === state)),
		);
		return STATES.map((state) => ({
			attributes: { state },
			value: states.filter((each) => each === state).length,
		}));
	},
};
