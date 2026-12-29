// The plugin's config file, `drewinglis.pr-events.json`, checked by hand so each problem names its field.

import { DEFAULT_ORDER, type Rank } from "./order.ts";

export type Forge = {
	readonly type: "github" | "gitea";
	/** The logins whose comments wake an agent, in lower case. */
	readonly commentAuthors: ReadonlySet<string>;
};

export type Settings = {
	/** By origin (`https://github.com`). */
	readonly forges: ReadonlyMap<string, Forge>;
	readonly intervalMs: number;
	/** The list's order, with every rank. */
	readonly order: readonly Rank[];
};

/** A field that keeps the file from applying. */
export type Problem = { readonly at: string; readonly text: string };

const INTERVAL_SECONDS = 30;

/** Without a file: GitHub, with nobody's comments. */
export const DEFAULTS: Settings = {
	forges: new Map([["https://github.com", { type: "github", commentAuthors: new Set() }]]),
	intervalMs: INTERVAL_SECONDS * 1000,
	order: DEFAULT_ORDER,
};

/** The settings `value` (the file's raw object) makes, or every problem it has. */
export function settingsOf(value: Readonly<Record<string, unknown>>): Settings | readonly Problem[] {
	const problems: Problem[] = [];
	const { $schema: _schema, forges = {}, intervalSeconds = INTERVAL_SECONDS, order = [], ...unknown } = value;
	for (const key of Object.keys(unknown)) problems.push({ at: pointer(key), text: "unknown field" });
	if (typeof intervalSeconds !== "number" || !(intervalSeconds >= 1 && intervalSeconds <= 3600))
		problems.push({ at: "/intervalSeconds", text: "must be a number from 1 to 3600" });
	const ranked =
		Array.isArray(order) && order.every(isRank) && new Set(order).size === order.length ? order : undefined;
	if (ranked === undefined)
		problems.push({ at: "/order", text: `must be a list of some of these, each once: ${DEFAULT_ORDER.join(", ")}` });
	const read = new Map(DEFAULTS.forges);
	if (!isObject(forges)) problems.push({ at: "/forges", text: "must be an object" });
	else {
		for (const [origin, forge] of Object.entries(forges)) {
			const at = pointer("forges", origin);
			if (URL.parse(origin)?.origin !== origin || !/^https?:/.test(origin))
				problems.push({ at, text: "must be named by an origin, such as https://github.com" });
			else if (!isObject(forge)) problems.push({ at, text: "must be an object" });
			else {
				const { type, commentAuthors = [], ...unknown } = forge;
				for (const key of Object.keys(unknown))
					problems.push({ at: pointer("forges", origin, key), text: "unknown field" });
				if (type !== "github" && type !== "gitea")
					problems.push({ at: pointer("forges", origin, "type"), text: 'must be "github" or "gitea"' });
				else if (!Array.isArray(commentAuthors) || !commentAuthors.every((each) => typeof each === "string"))
					problems.push({ at: pointer("forges", origin, "commentAuthors"), text: "must be a list of logins" });
				else read.set(origin, { type, commentAuthors: new Set(commentAuthors.map((each) => each.toLowerCase())) });
			}
		}
	}
	if (problems.length > 0 || ranked === undefined) return problems;
	return {
		forges: read,
		intervalMs: (intervalSeconds as number) * 1000,
		order: [...ranked, ...DEFAULT_ORDER.filter((rank) => !ranked.includes(rank))],
	};
}

const isRank = (value: unknown): value is Rank => (DEFAULT_ORDER as readonly unknown[]).includes(value);

const isObject = (value: unknown): value is Record<string, unknown> =>
	typeof value === "object" && value !== null && !Array.isArray(value);

/** A JSON pointer to a field. */
const pointer = (...path: readonly string[]) =>
	path.map((key) => `/${key.replaceAll("~", "~0").replaceAll("/", "~1")}`).join("");
