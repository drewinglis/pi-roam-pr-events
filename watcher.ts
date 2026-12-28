// One pass over every subscription: what waited is sent, each pull request is read once however many sessions watch it,
// and each session is told its news. A subscription changes only here and in `subscriptions.ts`.

import { randomUUID } from "node:crypto";
import {
	type Context,
	type Ctx,
	type Host,
	type PiRoamPrincipal,
	reportError,
	type SessionId,
	withAbortSignal,
} from "@earendil-works/pi-roam/v1";
import { Things } from "@earendil-works/pi-roam/v1/server";
import { SessionControl } from "@earendil-works/pi-roam/v1/sessions";
import { CardStore, cardOf } from "./cards.ts";
import { readGitea } from "./gitea.ts";
import { readGitHub } from "./github.ts";
import { newsOf } from "./news.ts";
import { prEventsPlugin } from "./plugin.ts";
import { type Address, addressOf, type PullRequest, ReadError, reasonOf } from "./pull-request.ts";
import type { Settings } from "./settings.ts";
import { type Watch, type WatchState, WatchStore } from "./store.ts";

/** How many messages a subscription sends with no word from a person: past it an agent may be answering itself. */
const WAKES_MAX = 10;

/** How long a pull request can't be read before its session is told. */
const FAILURE_MS = 15 * 60_000;

const READ_MS = 30_000;
/** A worker may have to start for it. */
const SEND_MS = 60_000;

type Server = Pick<Host<PiRoamPrincipal>, "root">;
export type Read = {
	readonly pulls: ReadonlyMap<string, PullRequest | Error>;
	/** The least share left of a forge's request budget; `undefined`: none says. */
	readonly budget: number | undefined;
};

/** Reads the pull requests at `addresses`; one that can't be read is an error in its place. */
export async function readAll(addresses: readonly Address[], settings: Settings, signal?: AbortSignal): Promise<Read> {
	const pulls = new Map<string, PullRequest | Error>();
	const limit = AbortSignal.any([AbortSignal.timeout(READ_MS), ...(signal === undefined ? [] : [signal])]);
	let budget: number | undefined;
	const failed = (these: readonly Address[], error: unknown) => {
		for (const { url } of these) pulls.set(url, new ReadError(reasonOf(error)));
	};
	await Promise.all(
		[...Map.groupBy(addresses, ({ origin }) => origin)].map(async ([origin, these]) => {
			const type = settings.forges.get(origin)?.type;
			if (type === "github") {
				try {
					const answer = await readGitHub(these, limit);
					for (const [url, pull] of answer.read) pulls.set(url, pull);
					budget = Math.min(budget ?? 1, answer.budget ?? 1);
				} catch (error) {
					failed(these, error);
				}
			} else if (type === "gitea") {
				await Promise.all(
					these.map(async (address) => {
						try {
							pulls.set(address.url, await readGitea(address, limit));
						} catch (error) {
							failed([address], error);
						}
					}),
				);
			} else failed(these, new ReadError(`${origin} is not a forge in drewinglis.pr-events.json`));
		}),
	);
	return { pulls, budget };
}

/** One pass; answers the least share left of a forge's request budget. */
export async function pass(
	host: Server,
	settings: Settings,
	ctx: Ctx<PiRoamPrincipal>,
	now = Date.now(),
): Promise<number | undefined> {
	const store = await ctx.get(WatchStore, {});
	const all = await store.all({}, ctx);
	if (all.length === 0) return undefined;
	const sessions = [...new Set(all.map(({ session }) => session))];
	const found = await (await ctx.get(Things, {})).archivedOf({ workspaces: sessions }, ctx);
	const live = new Set<string>(found.filter(({ archived }) => !archived).map(({ workspace }) => workspace));
	// An archived session keeps its subscriptions, and hears what it missed once restored.
	for (const session of sessions)
		if (!found.some(({ workspace }) => workspace === session)) await store.forget({ session }, ctx);

	const due: Watch[] = [];
	await Promise.all(
		all
			.filter(({ session }) => live.has(session))
			.map(async (watch) => {
				const after = watch.state.outbox === null ? watch : await deliver(host, watch, ctx);
				if (after !== undefined) due.push(after);
			}),
	);
	if (due.length === 0) return undefined;
	const addresses = [...new Set(due.map(({ url }) => url))].flatMap((url) => addressOf(url) ?? []);
	const { pulls, budget } = await readAll(addresses, settings, ctx.abortSignal);
	// Stopping: a read it cut short is no failure of the forge's.
	if (ctx.abortSignal?.aborted === true) return budget;
	await Promise.all(
		due.map(async (watch) => {
			const pull = pulls.get(watch.url) ?? new ReadError("not read");
			const { state, lines } = step(watch, pull, settings, now);
			await show(watch, state, pull, ctx);
			if (watch.state.paused) {
				// Its session was told that the watching stopped: no message, only its card goes on.
				if (state.ended) await store.remove({ session: watch.session, url: watch.url, id: watch.id }, ctx);
				else if (JSON.stringify(state) !== JSON.stringify(watch.state))
					await store.update({ ...watch, state }, ctx);
			} else if (lines.length > 0) await post(host, { ...watch, state }, lines, now, ctx);
			else if (JSON.stringify(state) !== JSON.stringify(watch.state)) await store.update({ ...watch, state }, ctx);
		}),
	);
	return budget;
}

/** Brings `watch`'s card in the tray up to date, a paused one's too. */
async function show(
	{ session, url }: Watch,
	state: WatchState,
	pull: PullRequest | Error,
	ctx: Ctx<PiRoamPrincipal>,
): Promise<void> {
	const cards = await ctx.get(CardStore, {});
	const address = addressOf(url);
	if (pull instanceof Error) {
		if (state.failureTold) await cards.failing({ session, url }, ctx);
	} else if (address !== undefined)
		await cards.update({ session, card: cardOf(address, pull, state.seen.conflict) }, ctx);
}

/** What `pull` makes of `watch`, and what to tell its session. */
function step(
	{ url, state }: Watch,
	pull: PullRequest | Error,
	settings: Settings,
	now: number,
): { readonly state: WatchState; readonly lines: readonly string[] } {
	if (pull instanceof Error) {
		const failingSince = state.failingSince ?? now;
		const tell = !state.failureTold && now - failingSince >= FAILURE_MS;
		return {
			state: { ...state, failingSince, failureTold: state.failureTold || tell },
			lines: tell
				? [`It can't be read for ${FAILURE_MS / 60_000} minutes now (${pull.message}). Trying goes on.`]
				: [],
		};
	}
	const authors = settings.forges.get(new URL(url).origin)?.commentAuthors;
	const { seen, lines } = newsOf(state.seen, pull, (author) => authors?.has(author.toLowerCase()) === true);
	return { state: { ...state, seen, ended: pull.state !== "open", failingSince: null, failureTold: false }, lines };
}

/** Keeps `lines` as `watch`'s next message, then sends it. */
async function post(
	host: Server,
	watch: Watch,
	lines: readonly string[],
	now: number,
	ctx: Ctx<PiRoamPrincipal>,
): Promise<void> {
	let { wakes, countedFrom, paused, ended } = watch.state;
	const all = [`News of ${watch.url}:`, ...lines];
	wakes += 1;
	// From the first message on: the answer to who asked for the watching comes before it.
	if (wakes === 1) countedFrom = now;
	if (ended) all.push("You no longer watch it.");
	else if (wakes >= WAKES_MAX) {
		if (await personWrote(host, watch.session, countedFrom, ctx)) {
			wakes = 1;
			countedFrom = now;
		} else {
			paused = true;
			all.push(
				`This was the ${WAKES_MAX}th message with no word from a person, so watching is paused. Say so in your ` +
					"answer: you can subscribe again once a person writes to you.",
			);
		}
	}
	const outbox = { id: randomUUID(), text: all.join("\n\n") };
	const next = { ...watch, state: { ...watch.state, wakes, countedFrom, paused, outbox } };
	await (await ctx.get(WatchStore, {})).update(next, ctx);
	await deliver(host, next, ctx);
}

/** Sends `watch`'s waiting message; the subscription as it is then, `undefined`: over, or not sent (the next pass does). */
async function deliver(host: Server, watch: Watch, ctx: Ctx<PiRoamPrincipal>): Promise<Watch | undefined> {
	const { outbox } = watch.state;
	const store = await ctx.get(WatchStore, {});
	if (outbox === null) return watch;
	// It may have been ended since it was read.
	if (!(await store.ofSession({ session: watch.session }, ctx)).some(({ id }) => id === watch.id)) return undefined;
	try {
		await host.root(
			async (root) =>
				(await root.get(SessionControl, { session: watch.session })).send(
					{
						text: outbox.text,
						author: { kind: "plugin", plugin: prEventsPlugin.name, name: "Pull request events" },
						requestId: outbox.id,
						whenBusy: "steer",
					},
					root,
				),
			bounded(ctx),
		);
	} catch (error) {
		if (ctx.abortSignal?.aborted !== true) reportError(`pr-events: a message to ${watch.session} waits`, error, ctx);
		return undefined;
	}
	if (watch.state.ended) {
		const { session, url, id } = watch;
		await store.remove({ session, url, id }, ctx);
		return undefined;
	}
	const next = { ...watch, state: { ...watch.state, outbox: null } };
	await store.update(next, ctx);
	return next;
}

/** Whether a person's message was answered in `session` after `since`. */
async function personWrote(
	host: Server,
	session: SessionId,
	since: number,
	ctx: Ctx<PiRoamPrincipal>,
): Promise<boolean> {
	const { answers } = await host.root(
		async (root) => (await root.get(SessionControl, { session })).answer({ entries: 100 }, root),
		bounded(ctx),
	);
	return answers.some(({ author, at }) => author?.kind === "person" && at > since);
}

function bounded(ctx: Ctx<PiRoamPrincipal>): Context {
	const limit = AbortSignal.timeout(SEND_MS);
	return withAbortSignal(ctx.abortSignal === undefined ? limit : AbortSignal.any([ctx.abortSignal, limit]), ctx);
}
