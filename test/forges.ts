// A forge to test against: Gitea's REST paths and GitHub's GraphQL one over one pull request, and a git credential.

import assert from "node:assert/strict";
import { writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { join } from "node:path";

export const TOKEN = "t0ken";

export type Fake = {
	readonly origin: string;
	/** What Gitea answers, by path under `/api/v1/repos/`, without the query. */
	readonly gitea: Record<string, unknown>;
	/** What GraphQL answers. */
	graphql: unknown;
	/** Each request's path. */
	readonly asked: string[];
	/** Answers every request with this status instead. */
	down: number | undefined;
	close(): void;
};

export async function fakeForge(): Promise<Fake> {
	const server = createServer((request, response) => {
		const path = new URL(request.url!, "http://x").pathname;
		fake.asked.push(path);
		const basic = `Basic ${Buffer.from(`bot:${TOKEN}`).toString("base64")}`;
		const allowed = request.headers.authorization === (path === "/api/graphql" ? `Bearer ${TOKEN}` : basic);
		const body = path === "/api/graphql" ? fake.graphql : fake.gitea[path.replace("/api/v1/repos/", "")];
		const status = fake.down ?? (allowed ? (body === undefined ? 404 : 200) : 401);
		request.resume();
		response.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify(body ?? {}));
	});
	await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
	const fake: Fake = {
		origin: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
		gitea: {},
		graphql: undefined,
		asked: [],
		down: undefined,
		close: () => {
			server.closeAllConnections();
			server.close();
		},
	};
	return fake;
}

/** Has git give the fake forge's token, from a config in `folder`, until the answered function runs. */
export async function gitCredential(folder: string): Promise<() => void> {
	const config = join(folder, "gitconfig");
	await writeFile(config, `[credential]\n\thelper = "!f() { echo username=bot; echo password=${TOKEN}; }; f"\n`);
	const before = process.env.GIT_CONFIG_GLOBAL;
	process.env.GIT_CONFIG_GLOBAL = config;
	return () => {
		if (before === undefined) delete process.env.GIT_CONFIG_GLOBAL;
		else process.env.GIT_CONFIG_GLOBAL = before;
	};
}

/** Pull request 7 of `drew/app` on Gitea. */
export class GiteaPull {
	private readonly fake: Fake;
	private readonly comments: unknown[] = [];
	readonly url: string;

	constructor(fake: Fake) {
		this.fake = fake;
		this.url = `${fake.origin}/drew/app/pulls/7`;
		this.is({});
		this.checks([]);
		fake.gitea["drew/app/issues/7/comments"] = this.comments;
		fake.gitea["drew/app/pulls/7/reviews"] = [];
	}

	is(change: object): void {
		const base = {
			title: "Add a thing",
			state: "open",
			merged: false,
			draft: false,
			mergeable: true,
			head: { sha: "abcdef1234" },
		};
		this.fake.gitea["drew/app/pulls/7"] = { ...base, ...change };
	}

	checks(statuses: readonly (readonly [context: string, status: string])[]): void {
		this.fake.gitea["drew/app/commits/abcdef1234/status"] = {
			statuses: statuses.map(([context, status], id) => ({ id, context, status, target_url: `/runs/${id}` })),
		};
	}

	review(login: string, state: string, more: object = {}): void {
		const reviews = this.fake.gitea["drew/app/pulls/7/reviews"] as unknown[];
		const at = { submitted_at: "2026-01-02T03:04:05Z", html_url: "u", comments_count: 0, dismissed: false };
		reviews.push({ id: reviews.length + 1, user: { login }, state, body: "", ...at, ...more });
	}

	comment(login: string, body: string): void {
		const id = this.comments.length + 1;
		assert.ok(id < 1_000);
		this.comments.push({
			id,
			user: { login },
			body,
			html_url: `${this.url}#${id}`,
			created_at: new Date().toISOString(),
		});
	}
}
