// The Settings part on page stand-ins.
import assert from "node:assert/strict";
import { afterEach, beforeEach, it } from "node:test";
import { BACKGROUND_CONTEXT as context, defineFacet } from "@earendil-works/pi-roam/v1";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import { type PageStandIns, pageStandIns, standIn, standInValue } from "@earendil-works/pi-roam/v1/testing/page";
import { PageView, usePageView } from "@earendil-works/pi-roam/v1/web";
import { waitFor } from "@testing-library/dom";
import { Widgets } from "pi-roam-widgets/contract.web";
import { PrEventsKind } from "../contract.ts";
import web from "../web.tsx";

const pi = ids.workspace("pi");
const thing = ids.thing("a1", PrEventsKind);

function Page() {
	return <PageView current page={usePageView()} />;
}

let page: PageStandIns;
let writes: unknown[];

beforeEach(async () => {
	writes = [];
	page = await pageStandIns(
		{
			tree: {
				workspace: pi,
				kind: ids.kind("pi.things.pi"),
				name: "Pi",
				things: [{ thing, kind: PrEventsKind.name, name: "Pull request events", ticks: ["read", "edit"] }],
			},
			serve: [
				standIn(PrEventsKind, ({ self }) => ({
					disabled: () => standInValue<("subscribe" | "unsubscribe" | "list" | "manage")[]>([]).watch(self),
					switchTool: async (change) => {
						writes.push(change);
						return ["subscribe" as const];
					},
				})),
			],
			builtIns: ["things"],
			facets: [
				{ name: "drewinglis.pr-events", facet: web },
				{ name: "drewinglis.widgets", facet: defineFacet((host) => host.serve(Widgets, { compose: () => [] })) },
			],
			address: `/w/${pi}/t/${thing}/settings`,
		},
		context,
	);
	page.render(<Page />);
});

afterEach(() => page?.close(context));

it("switches subscribing off", async () => {
	await page.user.click(await page.screen.findByRole("switch", { name: "Watch a pull request" }));
	await waitFor(() => assert.deepEqual(writes, [{ tool: "subscribe", on: false }]));
	assert.deepEqual(page.errors, []);
});
