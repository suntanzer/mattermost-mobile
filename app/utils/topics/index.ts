// Copyright (c) 2015-present Mattermost, Inc. All Rights Reserved.
// See LICENSE.txt for license information.

// Thread topics from the thread-topic server plugin (0.10+): a two-level topic
// tree and, per thread, one primary topic plus up to two extra ones. Kept per
// server in memory, refreshed from the plugin; the same counting and filtering
// rules as the plugin's web client.

import NetworkManager from '@managers/network_manager';
import {logDebug} from '@utils/log';

export type TopicNode = {name: string; children: string[]; note?: string};
export type TopicAssignment = {primary: string; extra?: string[]; by?: string};
export type CatalogThread = {
    thread_id: string;
    title: string;
    channel?: string;
    reply_count?: number;
    last_reply_at?: number;
    task?: string;
};
export type TopicSummary = {name: string; count: number; unread: number; subs: Array<{name: string; count: number}>};
export type TopicThread = CatalogThread & {sub: string; related: boolean};

export type TopicData = {
    tree: TopicNode[];
    assignments: Record<string, TopicAssignment>;
    catalog: Record<string, CatalogThread>;
    loaded: boolean;
    fetchedAt: number;
};

const topOf = (path: string) => path.split('/')[0];
const subOf = (path: string) => path.split('/')[1] || '';

// Where a thread shows: its primary topic, then extras in other top-level topics.
function placements(a: TopicAssignment): Array<{top: string; sub: string; related: boolean}> {
    const out = [{top: topOf(a.primary), sub: subOf(a.primary), related: false}];
    for (const e of a.extra || []) {
        if (!out.some((p) => p.top === topOf(e))) {
            out.push({top: topOf(e), sub: subOf(e), related: true});
        }
    }
    return out;
}

export function summarizeTopics(tree: TopicNode[], assignments: Record<string, TopicAssignment>, unread: Set<string>): TopicSummary[] {
    const byTop = new Map<string, TopicSummary>();
    for (const n of tree) {
        byTop.set(n.name, {name: n.name, count: 0, unread: 0, subs: (n.children || []).map((c) => ({name: c, count: 0}))});
    }
    for (const [id, a] of Object.entries(assignments)) {
        for (const p of placements(a)) {
            const s = byTop.get(p.top);
            if (!s) {
                continue;
            }
            s.count++;
            if (unread.has(id)) {
                s.unread++;
            }
            const sub = s.subs.find((x) => x.name === p.sub);
            if (sub) {
                sub.count++;
            }
        }
    }
    return tree.map((n) => byTop.get(n.name)!);
}

// Threads of a topic (optionally one subtopic), newest activity first.
export function threadsForTopic(top: string, sub: string, assignments: Record<string, TopicAssignment>, catalog: Record<string, CatalogThread>): TopicThread[] {
    const out: TopicThread[] = [];
    for (const [id, a] of Object.entries(assignments)) {
        const p = placements(a).find((x) => x.top === top);
        if (!p || (sub && p.sub !== sub)) {
            continue;
        }
        out.push({...(catalog[id] || {title: ''}), thread_id: id, sub: p.sub, related: p.related});
    }
    return out.sort((a, b) => (b.last_reply_at || 0) - (a.last_reply_at || 0));
}

// Subtopics worth offering as a filter: only those with threads, in tree order.
export function subtopicsFor(summary: TopicSummary | undefined) {
    return (summary?.subs || []).filter((s) => s.count > 0);
}

export function describeAssignment(a: TopicAssignment | undefined) {
    return a ? a.primary.replace('/', ' · ') : '';
}

// --- per-server cache -------------------------------------------------------

const STALE_MS = 60_000;
const empty = (): TopicData => ({tree: [], assignments: {}, catalog: {}, loaded: false, fetchedAt: 0});
const data = new Map<string, TopicData>();
const inflight = new Map<string, Promise<void>>();
const listeners = new Set<(serverUrl: string) => void>();

export const getTopicData = (serverUrl: string) => data.get(serverUrl) || empty();

export function setTopicData(serverUrl: string, next: Partial<TopicData>) {
    data.set(serverUrl, {...getTopicData(serverUrl), ...next});
    listeners.forEach((l) => l(serverUrl));
}

export function refreshTopics(serverUrl: string, force = false): Promise<void> {
    const current = getTopicData(serverUrl);
    if (!force && current.loaded && Date.now() - current.fetchedAt < STALE_MS) {
        return Promise.resolve();
    }
    let p = inflight.get(serverUrl);
    if (!p) {
        p = (async () => {
            try {
                const client = NetworkManager.getClient(serverUrl);
                const [topics, catalog] = await Promise.all([
                    client.getThreadTopics(),
                    client.getThreadCatalog().catch(() => ({threads: []})),
                ]);
                const byId: Record<string, CatalogThread> = {};
                for (const t of (catalog?.threads || []) as CatalogThread[]) {
                    byId[t.thread_id] = t;
                }
                setTopicData(serverUrl, {
                    tree: (topics?.tree || []) as TopicNode[],
                    assignments: (topics?.assignments || {}) as Record<string, TopicAssignment>,
                    catalog: byId,
                    loaded: true,
                    fetchedAt: Date.now(),
                });
            } catch (error) {
                logDebug('refreshTopics failed', error);
            } finally {
                inflight.delete(serverUrl);
            }
        })();
        inflight.set(serverUrl, p);
    }
    return p;
}

export function subscribeTopics(listener: (serverUrl: string) => void) {
    listeners.add(listener);
    return () => {
        listeners.delete(listener);
    };
}

// --- the topic being browsed on the Threads screen --------------------------

export type ActiveTopic = {serverUrl: string; top: string; sub: string} | null;
let active: ActiveTopic = null;
const activeListeners = new Set<() => void>();

export const getActiveTopic = () => active;

export function setActiveTopic(next: ActiveTopic) {
    if (JSON.stringify(next) === JSON.stringify(active)) {
        return;
    }
    active = next;
    activeListeners.forEach((l) => l());
}

export function subscribeActiveTopic(listener: () => void) {
    activeListeners.add(listener);
    return () => {
        activeListeners.delete(listener);
    };
}

export function resetTopicsForTests() {
    data.clear();
    inflight.clear();
    active = null;
}
