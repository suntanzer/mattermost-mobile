// Copyright (c) 2015-present Mattermost, Inc. All Rights Reserved.
// See LICENSE.txt for license information.

import {firstValueFrom, of as of$} from 'rxjs';

import {ActionType} from '@constants';
import {MM_TABLES} from '@constants/database';
import DatabaseManager from '@database/manager';
import TestHelper from '@test/test_helper';

import {describeChannelCache, observeChannelHistory, observeThreadHistory} from './observe_conversation_posts';

import type ServerDataOperator from '@database/operator/server_data_operator';
import type {Database} from '@nozbe/watermelondb';
import type PostsInChannelModel from '@typings/database/models/servers/posts_in_channel';
import type PostsInThreadModel from '@typings/database/models/servers/posts_in_thread';

describe('observeChannelHistory', () => {
    const serverUrl = 'history.test.com';
    const channelId = 'channelid1';
    let database: Database;
    let operator: ServerDataOperator;

    beforeEach(async () => {
        await DatabaseManager.init([serverUrl]);
        ({database, operator} = DatabaseManager.serverDatabases[serverUrl]!);
    });

    afterEach(async () => {
        await DatabaseManager.destroyServerDatabase(serverUrl);
    });

    const store = (posts: Post[]) => operator.handlePosts({
        actionType: ActionType.POSTS.RECEIVED_IN_CHANNEL,
        order: posts.map((p) => p.id).reverse(),
        posts,
        prepareRecordsOnly: false,
    });

    it('with CRT, shows the newest chunk that has root posts when the newest holds only replies', async () => {
        const roots = [100, 200].map((at) => TestHelper.fakePost({channel_id: channelId, id: `root${at}`, create_at: at}));
        await store(roots);
        await store([TestHelper.fakePost({channel_id: channelId, id: 'reply500', root_id: 'root100', create_at: 500})]);

        expect(await describeChannelCache(database, channelId)).toBe('2|0/1,2/2|r2');

        const crt = await firstValueFrom(observeChannelHistory(database, channelId, of$(true)));
        expect(crt.posts.map((p) => p.id)).toEqual(['root200', 'root100']);

        // Without CRT replies are displayable, so the newest chunk is used as before.
        const flat = await firstValueFrom(observeChannelHistory(database, channelId, of$(false)));
        expect(flat.posts.map((p) => p.id)).toEqual(['reply500']);
    });

    it('uses the newest chunk when it has root posts', async () => {
        await store([TestHelper.fakePost({channel_id: channelId, id: 'old', create_at: 100})]);
        await store([TestHelper.fakePost({channel_id: channelId, id: 'new', create_at: 500})]);

        const crt = await firstValueFrom(observeChannelHistory(database, channelId, of$(true)));
        expect(crt.posts.map((p) => p.id)).toEqual(['new']);
    });

    it('falls back to stored root posts when the only chunk holds none of them', async () => {
        await store([TestHelper.fakePost({channel_id: channelId, id: 'stored', create_at: 100})]);

        // Simulate chunk bookkeeping narrowed to a range without posts.
        const [chunk] = await database.get<PostsInChannelModel>(MM_TABLES.SERVER.POSTS_IN_CHANNEL).query().fetch();
        await database.write(() => chunk.update((c) => {
            c.earliest = 400;
            c.latest = 500;
        }));
        expect(await describeChannelCache(database, channelId)).toBe('1|0/0|r1');

        const crt = await firstValueFrom(observeChannelHistory(database, channelId, of$(true)));
        expect(crt.posts.map((p) => p.id)).toEqual(['stored']);
    });

    it('shows every stored thread reply even when the thread chunk was narrowed', async () => {
        const root = TestHelper.fakePost({channel_id: channelId, id: 'root', create_at: 100});
        const replies = [200, 300, 400].map((at) => TestHelper.fakePost({channel_id: channelId, id: `r${at}`, root_id: 'root', create_at: at}));
        await operator.handlePosts({
            actionType: ActionType.POSTS.RECEIVED_IN_THREAD,
            order: [],
            posts: [root, ...replies],
            prepareRecordsOnly: false,
        });
        const [chunk] = await database.get<PostsInThreadModel>(MM_TABLES.SERVER.POSTS_IN_THREAD).query().fetch();
        await database.write(() => chunk.update((c) => {
            c.earliest = 400;
            c.latest = 400;
        }));

        const posts = await firstValueFrom(observeThreadHistory(database, 'root'));
        expect(posts.map((p) => p.id)).toEqual(['r400', 'r300', 'r200']);
        const newest = await firstValueFrom(observeThreadHistory(database, 'root', 2));
        expect(newest.map((p) => p.id)).toEqual(['r400', 'r300']);
    });
});
