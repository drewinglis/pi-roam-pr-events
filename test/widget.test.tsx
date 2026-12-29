// The tray's card on page stand-ins.
import assert from "node:assert/strict";
import { afterEach, beforeEach, it } from "node:test";
import { allow, constant, BACKGROUND_CONTEXT as context, defineFacet, sessionOf } from "@earendil-works/pi-roam/v1";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import { type PageStandIns, pageStandIns, standInValue } from "@earendil-works/pi-roam/v1/testing/page";
import { waitFor } from "@testing-library/dom";
import { Widgets } from "pi-roam-widgets/contract.web";
import { type PrCard, PrCards } from "../own.ts";
import web from "../web.tsx";
import { PullRequestsWidget } from "../widget.tsx";

const workspace = ids.workspace("s1");
const session = sessionOf(workspace);
const card = (number: number, change: Partial<PrCard>): PrCard => ({
	url: `https://github.com/drew/app/pull/${number}`,
	title: `Change ${number}`,
	repo: "app",
	number,
	state: "ready",
	ci: { passed: 2, pending: 0, failed: 0 },
	failing: false,
	...change,
});

let page: PageStandIns;
let cards: ReturnType<typeof standInValue<PrCard[]>>;
let dismissed: string[];
let ticks: "edit"[];

beforeEach(async () => {
	cards = standInValue<PrCard[]>([]);
	dismissed = [];
	ticks = ["edit"];
	page = await pageStandIns(
		{
			tree: { workspace, kind: ids.kind("pi.sessions.session"), name: "S" },
			serve: [
				{
					serve: (host) =>
						host.serve(
							PrCards,
							(_params, _principal, _admitted, self) => ({
								cards: cards.watch(self),
								dismiss: async ({ url }) => {
									dismissed.push(url);
									return null;
								},
							}),
							{ admit: () => constant(allow({ granted: [...ticks] })) },
						),
				},
			],
			builtIns: ["things"],
			facets: [
				{ name: "drewinglis.pr-events", facet: web },
				{ name: "drewinglis.widgets", facet: defineFacet((host) => host.serve(Widgets, { compose: () => [] })) },
			],
			address: `/w/${workspace}`,
		},
		context,
	);
});
afterEach(() => page?.close(context));

const render = () => page.render(<PullRequestsWidget session={session} />);

it("draws nothing without pull requests, then each with its link, state and CI", async () => {
	render();
	cards.set([
		card(1, { ci: { passed: 1, pending: 1, failed: 0 } }),
		card(2, { state: "conflict", ci: { passed: 3, pending: 1, failed: 2 } }),
		card(3, { state: "draft", ci: null }),
		card(4, { state: "approved", failing: true }),
		card(5, { state: "changes", ci: { passed: 0, pending: 0, failed: 0 } }),
		card(6, { state: "merged" }),
	]);
	await page.user.click(await page.screen.findByRole("button", { name: "Show 1 more" }));
	assert.deepEqual(
		page.screen.getAllByRole("listitem").map((row) => row.textContent),
		[
			"Change 2app #2Merge conflictsCI: 2 of 6 failed",
			"Change 5app #5Changes requested",
			"Change 3app #3DraftCI can't be read",
			"Change 1app #1Ready for reviewCI: 1 of 2 done",
			"Change 4app #4ApprovedCan't be read now",
			"Change 6app #6Merged",
		],
	);
	assert.equal(
		page.screen.getByRole("link", { name: "Change 1" }).getAttribute("href"),
		"https://github.com/drew/app/pull/1",
	);
	cards.set([]);
	await waitFor(() => assert.ok(page.screen.queryByRole("list") === null));
	assert.deepEqual(page.errors, []);
});

const shown = () => page.screen.getAllByRole("link").map((link) => Number(link.textContent?.replace("Change ", "")));

it("puts those that need the most work first, and the newest first among equals", async () => {
	const ci = { passed: 1, pending: 0, failed: 1 };
	cards.set([card(1, { state: "merged", ci }), card(2, {}), card(3, { state: "approved", ci }), card(4, {})]);
	render();
	await page.screen.findByText("Change 1");
	assert.deepEqual(shown(), [3, 2, 4, 1]);
	cards.set([
		card(1, { state: "merged" }),
		card(2, { state: "closed" }),
		card(3, { state: "conflict" }),
		card(4, { ci }),
	]);
	await waitFor(() => assert.deepEqual(shown(), [3, 4, 2, 1]));
});

it("shows 5, and the others while a person asks for them", async () => {
	cards.set([1, 2, 3, 4, 5].map((number) => card(number, {})));
	render();
	await page.screen.findByText("Change 5");
	assert.ok(page.screen.queryByRole("button") === null);

	cards.set([1, 2, 3, 4, 5, 6, 7].map((number) => card(number, {})));
	await page.user.click(await page.screen.findByRole("button", { name: "Show 2 more", expanded: false }));
	assert.deepEqual(shown(), [1, 2, 3, 4, 5, 6, 7]);
	await page.user.click(page.screen.getByRole("button", { name: "Show less", expanded: true }));
	assert.deepEqual(shown(), [1, 2, 3, 4, 5]);
});

it("offers to dismiss only what merged or closed", async () => {
	cards.set([card(1, {}), card(2, { state: "closed" })]);
	render();
	await page.user.click(await page.screen.findByRole("button", { name: "Dismiss Change 2" }));
	await waitFor(() => assert.deepEqual(dismissed, ["https://github.com/drew/app/pull/2"]));
	assert.equal(page.screen.getAllByRole("button").length, 1);
});

it("offers no dismissal to those who may only read", async () => {
	ticks = [];
	cards.set([card(2, { state: "closed" })]);
	render();
	await page.screen.findByText("Change 2");
	assert.ok(page.screen.queryByRole("button") === null);
});
