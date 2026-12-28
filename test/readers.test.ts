// Both forges' answers, read into the one shape.
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, it } from "node:test";
import { readGitea } from "../gitea.ts";
import { readGitHub } from "../github.ts";
import { addressOf, ReadError } from "../pull-request.ts";
import { type Fake, fakeForge, GiteaPull, gitCredential } from "./forges.ts";

let fake: Fake;
let folder: string;
let restore: () => void;
const signal = AbortSignal.timeout(60_000);

beforeEach(async () => {
	folder = await mkdtemp(join(tmpdir(), "pi-roam-pr-events-"));
	restore = await gitCredential(folder);
	fake = await fakeForge();
});

afterEach(async () => {
	restore();
	fake.close();
	await rm(folder, { recursive: true, force: true });
});

const AT = "2026-01-02T03:04:05Z";
const gitea = () => addressOf(`${fake.origin}/drew/app/pulls/7`)!;
const github = (n: number) => addressOf(`${fake.origin}/drew/app/pull/${n}`)!;

it("reads Gitea's reviews with their lines, and leaves drafts of them out", async () => {
	const pull = new GiteaPull(fake);
	pull.checks([
		["build", "failure"],
		["lint", "skipped"],
		["test", "pending"],
	]);
	const review = {
		user: { login: "drew" },
		body: "",
		html_url: "u",
		submitted_at: AT,
		comments_count: 0,
		dismissed: false,
	};
	fake.gitea["drew/app/pulls/7/reviews"] = [
		{ ...review, id: 1, state: "REQUEST_CHANGES", comments_count: 1 },
		{ ...review, id: 2, state: "PENDING" },
		{ ...review, id: 3, state: "REQUEST_REVIEW" },
	];
	fake.gitea["drew/app/pulls/7/reviews/1/comments"] = [{ path: "a.ts", body: "typo" }];
	const read = await readGitea(gitea(), signal);
	assert.deepEqual(
		read.checks?.map(({ state }) => state),
		["failed", "passed", "pending"],
	);
	assert.equal(read.checks?.[0]?.url, `${fake.origin}/runs/0`);
	assert.deepEqual(
		read.notes.map(({ id, lines }) => [id, lines]),
		[["review-1", [{ path: "a.ts", body: "typo" }]]],
	);
});

it("doesn't call a Gitea draft a conflict", async () => {
	const pull = new GiteaPull(fake);
	pull.is({ mergeable: false });
	assert.equal((await readGitea(gitea(), signal)).conflict, true);
	pull.is({ mergeable: false, draft: true });
	assert.equal((await readGitea(gitea(), signal)).conflict, null);
});

it("takes each person's last review that decides, on Gitea", async () => {
	const pull = new GiteaPull(fake);
	const review = async () => (await readGitea(gitea(), signal)).review;
	pull.review("ann", "COMMENT");
	assert.equal(await review(), null);
	pull.review("ann", "REQUEST_CHANGES");
	pull.review("drew", "APPROVED");
	assert.equal(await review(), "changes");
	pull.review("ann", "APPROVED");
	assert.equal(await review(), "approved");
	pull.review("bob", "REQUEST_CHANGES", { dismissed: true });
	assert.equal(await review(), "approved");
});

it("fails a Gitea read whole, rather than leave a part out", async () => {
	new GiteaPull(fake);
	delete fake.gitea["drew/app/pulls/7/reviews"];
	await assert.rejects(readGitea(gitea(), signal), ReadError);
});

it("reads many GitHub pull requests at once, tells an App from a person, and hidden checks from none", async () => {
	const comment = (typename: string, id: string) => ({
		id,
		author: { __typename: typename, login: "drewinglis" },
		createdAt: AT,
		body: "b",
		url: "u",
	});
	const pull = {
		title: "T",
		isDraft: true,
		reviewDecision: null,
		latestOpinionatedReviews: { nodes: [{ state: "APPROVED" }, { state: "CHANGES_REQUESTED" }] },
		state: "OPEN",
		mergeable: "UNKNOWN",
		headRefOid: "abc",
		commits: { nodes: [{ commit: { statusCheckRollup: null } }] },
		comments: { nodes: [comment("User", "c1"), comment("Bot", "c2")] },
		reviews: { nodes: [] },
	};
	const run = { __typename: "CheckRun", id: "r1", name: "t", detailsUrl: null };
	const contexts = {
		totalCount: 102,
		nodes: [
			{ ...run, status: "COMPLETED", conclusion: "TIMED_OUT" },
			{ ...run, status: "IN_PROGRESS", conclusion: null },
			{ __typename: "StatusContext", id: "s1", context: "s", state: "SUCCESS", targetUrl: "t" },
		],
	};
	const rollup = { commit: { statusCheckRollup: { state: "FAILURE", contexts } } };
	const path = ["pullRequest", "commits", "nodes", 0, "commit", "statusCheckRollup"];
	fake.graphql = {
		data: {
			rateLimit: { limit: 100, remaining: 20 },
			p0: { pullRequest: pull },
			p1: { pullRequest: { ...pull, reviewDecision: "APPROVED", commits: { nodes: [rollup] } } },
			p2: null,
		},
		errors: [
			{ type: "FORBIDDEN", message: "no", path: ["p0", ...path] },
			{ type: "NOT_FOUND", message: "Could not resolve", path: ["p2"] },
		],
	};
	const { read, budget } = await readGitHub([github(1), github(2), github(3)], signal);
	assert.equal(fake.asked.length, 1);
	assert.equal(budget, 0.2);
	const [first, second, third] = [...read.values()];
	assert.ok(first !== undefined && !(first instanceof Error) && second !== undefined && !(second instanceof Error));
	assert.equal(first.checks, null);
	assert.equal(first.conflict, null);
	assert.deepEqual([first.title, first.draft, first.review, second.review], ["T", true, "changes", "approved"]);
	assert.deepEqual(
		first.notes.map(({ author }) => author),
		["drewinglis", "drewinglis[bot]"],
	);
	assert.deepEqual(
		second.checks?.map(({ name, state }) => [name, state]),
		[
			["t", "failed"],
			["t", "pending"],
			["s", "passed"],
			["99 more checks", "failed"],
		],
	);
	assert.ok(third instanceof ReadError && third.message.includes("Could not resolve"));
});
