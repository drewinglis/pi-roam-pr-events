// What a session's agent does to its own subscriptions.

import { randomUUID } from "node:crypto";
import { type Ctx, invalid, type PiRoamPrincipal, type SessionId, type Static } from "@earendil-works/pi-roam/v1";
import { CardStore, cardOf } from "./cards.ts";
import { startOf } from "./news.ts";
import type { PrStatus } from "./own.ts";
import { type Address, addressOf, type PullRequest, reasonOf } from "./pull-request.ts";
import type { Settings } from "./settings.ts";
import { type WatchState, WatchStore } from "./store.ts";
import { readAll } from "./watcher.ts";

const PER_SESSION = 20;

export async function subscribe(
	session: SessionId,
	settings: Settings,
	{ url: text, asked }: { readonly url: string; readonly asked: boolean },
	ctx: Ctx<PiRoamPrincipal>,
): Promise<Static<typeof PrStatus>> {
	const address = addressIn(text);
	const store = await ctx.get(WatchStore, {});
	const mine = await store.ofSession({ session }, ctx);
	const before = mine.find(({ url }) => url === address.url);
	if (before?.state.paused === true && !asked)
		throw invalid("args", "pr-events: watching it is paused until a person writes to you");
	if (before === undefined && mine.length >= PER_SESSION)
		throw invalid("args", `pr-events: a session watches at most ${PER_SESSION} pull requests`);
	const pull = (await readAll([address], settings, ctx.abortSignal)).pulls.get(address.url);
	if (pull === undefined || pull instanceof Error)
		throw invalid("args", `pr-events: it can't be read: ${reasonOf(pull)}`);
	if (pull.state !== "open") throw invalid("args", `pr-events: it is ${pull.state} already`);
	// One under way keeps what it has yet to tell.
	if (before === undefined || before.state.paused) {
		const state = {
			seen: startOf(pull),
			outbox: null,
			ended: false,
			paused: false,
			wakes: 0,
			countedFrom: 0,
			failingSince: null,
			failureTold: false,
		};
		await store.put({ session, url: address.url, id: randomUUID(), state }, ctx);
		const cards = await ctx.get(CardStore, {});
		await cards.add({ session, card: cardOf(address, pull, state.seen.conflict) }, ctx);
	}
	return statusOf(address, pull);
}

export async function unsubscribe(
	session: SessionId,
	{ url: text }: { readonly url: string },
	ctx: Ctx<PiRoamPrincipal>,
): Promise<{ stopped: boolean }> {
	const { url } = addressIn(text);
	const store = await ctx.get(WatchStore, {});
	const watch = (await store.ofSession({ session }, ctx)).find((each) => each.url === url);
	// A paused one stays, or subscribing anew would get around the pause.
	if (watch === undefined || watch.state.paused) return { stopped: false };
	await store.remove({ session, url, id: watch.id }, ctx);
	await (await ctx.get(CardStore, {})).remove({ session, url, ended: false }, ctx);
	return { stopped: true };
}

export async function list(session: SessionId, ctx: Ctx<PiRoamPrincipal>) {
	const mine = await (await ctx.get(WatchStore, {})).ofSession({ session }, ctx);
	return mine.map(({ url, state }) => ({ url, state: listedState(state) }));
}

export type ListedState = "paused" | "watching" | "failing";

export function listedState({ paused, failingSince }: WatchState): ListedState {
	if (paused) return "paused";
	return failingSince === null ? "watching" : "failing";
}

function addressIn(text: string): Address {
	const address = addressOf(text);
	if (address === undefined) throw invalid("args", "pr-events: `url` is a pull request's full address");
	return address;
}

function statusOf({ url }: Address, { head, conflict, checks }: PullRequest): Static<typeof PrStatus> {
	const of = (state: string) => (checks ?? []).filter((check) => check.state === state);
	return {
		url,
		head,
		conflict,
		checks:
			checks === null
				? null
				: {
						passed: of("passed").length,
						pending: of("pending").length,
						failed: of("failed").map(({ name, url }) => ({ name, url })),
					},
	};
}
