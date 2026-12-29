import { map, unknown } from "@earendil-works/pi-roam/v1";
import { type ConfigState, defineConfigFile, type LayerRead } from "@earendil-works/pi-roam/v1/server";
import { prEventsPlugin } from "./plugin.ts";
import { type Problem, type Settings, settingsOf } from "./settings.ts";

export const WATCHER = prEventsPlugin.id("watcher");

export const SettingsFile = defineConfigFile({
	name: "drewinglis.pr-events.json",
	format: "jsonc",
	schema: map(unknown()),
	display: { "/*": "present" },
	reporters: [WATCHER],
});

type Values = Record<string, unknown>;

/** What the file says, and the layer that says it: the Pi's own file, else the device's. */
export function settingsIn({ layers }: ConfigState<Values, Values>): {
	readonly layer: "pi" | "admin";
	readonly read: Settings | readonly Problem[];
} {
	const layer = valueIn(layers.pi) === undefined ? "admin" : "pi";
	return { layer, read: settingsOf(valueIn(layers[layer]) ?? {}) };
}

/** A layer's value: the one read, the last good one while it can't be read, none when the file is absent. */
function valueIn(layer: LayerRead<Values>): Values | undefined {
	if (layer.kind === "read") return layer.value;
	return layer.kind === "unreadable" ? layer.held?.value : undefined;
}
