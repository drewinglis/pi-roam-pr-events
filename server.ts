// The server's side: the tools' switches, the subscriptions' store and methods, and the one loop that reads every
// watched pull request.

import { setTimeout as sleep } from "node:timers/promises";
import {
	allow,
	constant,
	contribute,
	defineFacet,
	deny,
	invalid,
	map,
	reportError,
	unknown,
} from "@earendil-works/pi-roam/v1";
import { switchesValue } from "@earendil-works/pi-roam/v1/harness";
import {
	type ConfigEntryReport,
	ConfigFiles,
	configFile,
	defineConfigFile,
	type LayerRead,
	ServerRuntime,
} from "@earendil-works/pi-roam/v1/server";
import { serveToolSwitches } from "@earendil-works/pi-roam/v1/server/harness";
import { SessionRemoved } from "@earendil-works/pi-roam/v1/server/sessions";
import { Gauges } from "pi-roam-otel/contract.server";
import { CardStore, serveCards } from "./cards.ts";
import { PR_SWITCHES, PrEventsKind } from "./contract.ts";
import { watchedGauge } from "./gauge.ts";
import { Watches } from "./own.ts";
import { prEventsPlugin } from "./plugin.ts";
import { DEFAULTS, type Settings, settingsOf } from "./settings.ts";
import { serveStore, WatchStore } from "./store.ts";
import { list, subscribe, unsubscribe } from "./subscriptions.ts";
import { pass } from "./watcher.ts";

const WATCHER = prEventsPlugin.id("watcher");

/** Below this share of a forge's request budget the loop slows, so the agents' own requests still pass. */
const BUDGET_LOW = 0.25;
const SLOW_MS = 5 * 60_000;

const Switches = prEventsPlugin.thingValue(PrEventsKind, "switches", switchesValue(PR_SWITCHES));

const SettingsFile = defineConfigFile({
	name: "drewinglis.pr-events.json",
	format: "jsonc",
	schema: map(unknown()),
	display: { "/*": "present" },
	reporters: [WATCHER],
});

/** A layer's value: the one read, the last good one while it can't be read, none when the file is absent. */
function valueIn(layer: LayerRead<Record<string, unknown>>): Record<string, unknown> | undefined {
	if (layer.kind === "read") return layer.value;
	return layer.kind === "unreadable" ? layer.held?.value : undefined;
}

export default defineFacet((host, self) => {
	/** `undefined` until the file was looked for. */
	let settings: Settings | undefined;

	serveToolSwitches(host, PrEventsKind, PR_SWITCHES, Switches);
	serveStore(host);
	serveCards(host);
	self.contribute(SessionRemoved, async (session, ctx) => {
		await (await ctx.get(WatchStore, {})).forget({ session }, ctx);
		await (await ctx.get(CardStore, {})).forget({ session }, ctx);
	});
	host.serve(
		Watches,
		({ session }) => ({
			subscribe: (args, ctx) => {
				if (settings === undefined) throw invalid("args", "pr-events: still starting, try again");
				return subscribe(session, settings, args, ctx);
			},
			unsubscribe: (args, ctx) => unsubscribe(session, args, ctx),
			list: (_args, ctx) => list(session, ctx),
		}),
		{
			admit: ({ session }, principal) =>
				constant(
					principal.kind === "worker" && principal.session === session
						? allow({})
						: deny("pr-events: the session's own worker only"),
				),
		},
	);

	self.contribute(Gauges, [watchedGauge]);
	self.contribute(ConfigFiles, [SettingsFile]);
	contribute(host, WATCHER, (own) => {
		const file = configFile(own, SettingsFile);
		const runtime = own.registry(ServerRuntime);

		own.on(own.follow(file.attach), ({ value: state }) => {
			// The Pi's own file, else the device's.
			const layer = valueIn(state.layers.pi) === undefined ? "admin" : "pi";
			const read = settingsOf(valueIn(state.layers[layer]) ?? {});
			const entries: ConfigEntryReport[] = [];
			if ("forges" in read) {
				settings = read;
				entries.push({ at: "/", layer, status: "applied", text: `watching ${read.forges.size} forges` });
			} else {
				settings ??= DEFAULTS;
				for (const { at, text } of read) entries.push({ at, layer, status: "not-applied", text });
			}
			file.report({ generation: state.generation, reporter: WATCHER, entries });
		});

		own.onLive(async (ctx) => {
			const live = () => ctx.abortSignal?.aborted !== true;
			let failing = false;
			while (live()) {
				let budget: number | undefined;
				try {
					const now = settings;
					if (now !== undefined)
						budget = await runtime.value.host.root((root) => pass(runtime.value.host, now, root), ctx);
					failing = false;
				} catch (error) {
					// Once per outage, not once per pass.
					if (!failing && live()) reportError("pr-events: a pass failed", error, ctx);
					failing = true;
				}
				const interval = settings?.intervalMs ?? 1_000;
				const wait = budget !== undefined && budget < BUDGET_LOW ? Math.max(interval, SLOW_MS) : interval;
				await sleep(wait, undefined, { signal: ctx.abortSignal, ref: false }).catch(() => {});
			}
		});
	});
});
