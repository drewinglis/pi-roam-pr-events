// A session's worker: the tools, which act on the session's own subscriptions on the server.

import {
	agentTool,
	arr,
	bool,
	type Ctx,
	defineFacet,
	described,
	obj,
	oneOf,
	type PiRoamPrincipal,
	str,
} from "@earendil-works/pi-roam/v1";
import { inputAuthor } from "@earendil-works/pi-roam/v1/harness";
import { chord } from "@earendil-works/pi-roam/v1/worker";
import { answered, defineTool, switchedTools, switchesTools } from "@earendil-works/pi-roam/v1/worker/harness";
import { PR_SWITCHES, PrEventsKind } from "./contract.ts";
import { PrStatus, Watches } from "./own.ts";

const Url = described(str({ min: 1, max: 500 }), "The pull request's full address");

/** How far back the newest input is looked for: past a run's tool calls. */
const ENTRIES = 1_000;

async function watches(ctx: Ctx<PiRoamPrincipal>) {
	const principal = ctx.principal;
	if (principal?.kind !== "worker") throw new Error("pr-events: not in a session's worker");
	return ctx.get(Watches, { session: principal.session });
}

const subscribe = defineTool({
	name: agentTool(PrEventsKind.name, "subscribe"),
	scope: "main",
	description:
		"Watches an open GitHub or Gitea pull request for this session. A message wakes you when its CI has finished " +
		"(passed or failed), a person you work for comments or reviews, it starts to conflict, or it merges or closes, " +
		"which also ends the watching. So end your turn instead of polling. Answers how it stands now: only what " +
		"changes from here on wakes you. `checks: null`: the token may not read them, so CI never wakes you.",
	parameters: obj({ url: Url }),
	structuredOutputSchema: PrStatus,
	execute: async ({ url }, api, context) => {
		const { items } = await api.commit(
			(tx) => tx.scanEntries({ conversationId: api.conversationId, order: "descending" }, ENTRIES),
			context,
		);
		const newest = items.map((entry) => inputAuthor(entry)).find((author) => author !== undefined);
		const asked = newest?.kind === "person";
		return answered(await chord(async (ctx) => (await watches(ctx)).subscribe({ url, asked }, ctx), context));
	},
});

const unsubscribe = defineTool({
	name: agentTool(PrEventsKind.name, "unsubscribe"),
	scope: "main",
	description: "Stops watching a pull request. `stopped: false`: this session wasn't watching it, or it is paused.",
	parameters: obj({ url: Url }),
	structuredOutputSchema: obj({ stopped: bool() }),
	execute: async ({ url }, _api, context) =>
		answered(await chord(async (ctx) => (await watches(ctx)).unsubscribe({ url }, ctx), context)),
});

const list = defineTool({
	name: agentTool(PrEventsKind.name, "list"),
	scope: "main",
	description:
		"The pull requests this session watches. `paused`: too many messages with no word from a person. `failing`: it " +
		"can't be read now, which is tried again.",
	parameters: obj({}),
	structuredOutputSchema: obj({
		watched: arr(obj({ url: str(), state: oneOf("watching", "paused", "failing") })),
	}),
	replay: "safe",
	execute: async (_args, _api, context) =>
		answered({ watched: await chord(async (ctx) => (await watches(ctx)).list({}, ctx), context) }),
});

export default defineFacet((_host, self) => {
	switchedTools(self, PrEventsKind, [subscribe, unsubscribe, list]);
	switchesTools(self, PrEventsKind, {
		description:
			"Pull request events: watch a GitHub or Gitea pull request, and be woken when CI finishes, a comment comes, or " +
			"it conflicts, merges or closes. Subscribe after opening one, instead of polling.",
		names: PR_SWITCHES,
		seed: "Pull request events",
		scope: "main",
	});
});
