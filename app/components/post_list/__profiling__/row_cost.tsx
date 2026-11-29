// Copyright (c) 2015-present Mattermost, Inc. All Rights Reserved.
// See LICENSE.txt for license information.

/* eslint-disable no-console, no-loop-func */

// Offline cost model for the first message rows of a conversation.
// Each row_cost.*.test.tsx renders the same ten realistic rows with one part of
// the row replaced (ablation). Compare React render time (Profiler
// actualDuration, excludes async DB waits) and database reads per scenario.
// Absolute times are Node/LokiJS, not Hermes/JSI; use ratios and read counts.
// Run: RUN_ROW_PROFILE=1 npx jest app/components/post_list/__profiling__

import {act} from '@testing-library/react-native';
import React, {Profiler} from 'react';

import {ActionType, Screens} from '@constants';
import {renderWithEverything, waitFor} from '@test/intl-test-helper';
import TestHelper from '@test/test_helper';

import {createInitialPostBatch} from '../initial_post_batch';
import {PostObservationCacheContext, type PostObservationCache} from '../post/observation_cache';

import type ServerDataOperator from '@database/operator/server_data_operator';
import type {Database} from '@nozbe/watermelondb';
import type {PostList} from '@typings/components/post_list';
import type PostModel from '@typings/database/models/servers/post';

// eslint-disable-next-line no-process-env
export const ROW_PROFILE_ENABLED = process.env.RUN_ROW_PROFILE === '1';
const ROWS = 10;
const ITERATIONS = 7;

const longBotMessage = (i: number) => [
    `**📌 Deploy ${i}**`,
    '',
    `Checked [runbook](https://example.com/runbook/${i}) and [dashboard](https://example.com/d/${i}) with @user1 and @user2 in ~town-square.`,
    '',
    '- step one is done',
    '- step two **pending**',
    '',

    // Fenced code blocks need a native highlighter that Jest cannot load.
    `> quoted status for svc-${i}`,
    '',
    `Result: see https://example.com/result/${i} and \`code-${i}\`.`,
].join('\n');

async function seed(database: Database, operator: ServerDataOperator) {
    const channelId = TestHelper.basicChannel!.id;
    const author = TestHelper.basicUser!;
    const users = [
        {...TestHelper.fakeUser(), id: 'user1id', username: 'user1'},
        {...TestHelper.fakeUser(), id: 'user2id', username: 'user2'},
    ];
    await operator.handleUsers({users, prepareRecordsOnly: false});
    const root = TestHelper.fakePost({channel_id: channelId, user_id: author.id, id: 'profroot', create_at: 1000, message: longBotMessage(0)});
    const posts = [root];
    for (let i = 1; i < ROWS; i++) {
        posts.push(TestHelper.fakePost({
            channel_id: channelId,
            user_id: i % 3 === 0 ? 'user1id' : author.id,
            id: `profpost${i}`,
            root_id: root.id,
            create_at: 1000 + (i * 1000),
            message: longBotMessage(i),
            metadata: i % 4 === 0 ? {reactions: [{user_id: 'user1id', post_id: `profpost${i}`, emoji_name: 'smile', create_at: 1}]} : undefined,
        }));
    }
    await operator.handlePosts({
        actionType: ActionType.POSTS.RECEIVED_IN_THREAD,
        order: posts.map((p) => p.id).reverse(),
        posts,
        prepareRecordsOnly: false,
    });
    const models = await Promise.all(posts.map((p) => database.get<PostModel>('Post').find(p.id)));
    return models;
}

function countReads(database: Database) {
    const adapter = (database.adapter as unknown as {underlyingAdapter: Record<string, unknown>}).underlyingAdapter;
    let reads = 0;
    const restore: Array<() => void> = [];
    for (const method of ['query', 'queryIds', 'unsafeQueryRaw', 'count', 'find']) {
        const original = adapter[method];
        if (typeof original === 'function') {
            adapter[method] = (...args: unknown[]) => {
                reads += 1;
                return (original as (...a: unknown[]) => unknown).apply(adapter, args);
            };
            restore.push(() => {
                adapter[method] = original;
            });
        }
    }
    return {reads: () => reads, restore: () => restore.forEach((r) => r())};
}

export async function profileRows(scenario: string, {warm = false}: {warm?: boolean} = {}) {
    const serverUrl = 'https://appv1.mattermost.com';
    const {database, operator} = await TestHelper.setupServerDatabase(serverUrl);
    const models = await seed(database, operator);

    // Imported here so each scenario's jest.mock applies to the row tree.
    const Post = require('@components/post_list/post').default;

    const ordered = [...models].reverse();

    // Warm: rows prepared ahead of mounting, as the conversation warm-up does.
    let cache: PostObservationCache | undefined;
    let warmSubscription: {unsubscribe: () => void} | undefined;
    if (warm) {
        const items = ordered.map((post, i) => ({type: 'post', value: {currentPost: post, previousPost: ordered[i + 1], nextPost: ordered[i - 1]}})) as unknown as PostList;
        const batch = createInitialPostBatch(database, items, Screens.THREAD, true);
        cache = batch.cache;
        await new Promise<void>((resolve) => {
            warmSubscription = batch.source!.subscribe(() => resolve());
        });
    }
    const renderOnce = async () => {
        let renderMs = 0;
        const onRender = (_id: string, _phase: string, actual: number) => {
            renderMs += actual;
        };
        const rows = (
            <PostObservationCacheContext.Provider value={cache}>
                <Profiler
                    id='rows'
                    onRender={onRender}
                >
                    {ordered.map((post, i) => (
                        <Post
                            key={post.id}
                            appsEnabled={false}
                            customEmojiNames={[]}
                            isCRTEnabled={true}
                            isPostAcknowledgementEnabled={false}
                            location={Screens.THREAD}
                            post={post}
                            previousPost={ordered[i + 1]}
                            nextPost={ordered[i - 1]}
                            rootId='profroot'
                            shouldRenderReplyButton={false}
                            testID={`prof.${post.id}`}
                            isChannelAutotranslated={false}
                        />
                    ))}
                </Profiler>
            </PostObservationCacheContext.Provider>
        );
        const counter = countReads(database);
        const view = renderWithEverything(rows, {database, serverUrl});
        await waitFor(() => expect(view.getAllByText(/Result: see/).length).toBe(ROWS), {timeout: 10000});
        await act(async () => {
            await new Promise((resolve) => setTimeout(resolve, 50));
        });
        const reads = counter.reads();
        counter.restore();
        view.unmount();
        return {renderMs, reads};
    };

    // The first pass also pays JIT warm-up; report the median of later passes.
    const passes = [];
    for (let i = 0; i < ITERATIONS; i++) {
        // eslint-disable-next-line no-await-in-loop
        passes.push(await renderOnce());
    }
    const later = passes.slice(1).map((p) => p.renderMs).sort((a, b) => a - b);
    const renderMs = later[Math.floor(later.length / 2)];
    const reads = passes[passes.length - 1].reads;
    warmSubscription?.unsubscribe();
    await TestHelper.tearDown();

    const result = {scenario, rows: ROWS, renderMsMedian: Math.round(renderMs * 10) / 10, dbReads: reads, passes: ITERATIONS};
    console.log(`[rowcost] ${JSON.stringify(result)}`);
    return result;
}
