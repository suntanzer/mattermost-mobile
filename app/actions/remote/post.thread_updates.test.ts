// Copyright (c) 2015-present Mattermost, Inc. All Rights Reserved.
// See LICENSE.txt for license information.

import {PER_PAGE_DEFAULT} from '@client/rest/constants';
import {ActionType} from '@constants';
import {SYSTEM_IDENTIFIERS} from '@constants/database';
import DatabaseManager from '@database/manager';
import NetworkManager from '@managers/network_manager';
import {queryThreadReplies} from '@queries/servers/post';
import TestHelper from '@test/test_helper';

import {fetchPostThread, fetchThreadUpdates} from './post';

import type ServerDataOperator from '@database/operator/server_data_operator';

const serverUrl = 'thread-updates.test.com';
const channelId = 'channelid1';
const rootId = 'rootid1';
const userId = 'userid1';

const root = TestHelper.fakePost({channel_id: channelId, id: rootId, user_id: userId, create_at: 100});
const reply = (at: number) => TestHelper.fakePost({channel_id: channelId, id: `r${at}`, root_id: rootId, user_id: userId, create_at: at});
const response = (posts: Post[]) => ({
    posts: Object.fromEntries(posts.map((p) => [p.id, p])),
    order: posts.map((p) => p.id),
});

const mockClient = {
    getPostThread: jest.fn(),
    getProfilesByIds: jest.fn(async () => []),
    getProfilesByUsernames: jest.fn(async () => []),
};

jest.mock('@queries/servers/thread', () => ({
    ...jest.requireActual('@queries/servers/thread'),
    getIsCRTEnabled: jest.fn(async () => true),
}));

describe('thread fetches', () => {
    let operator: ServerDataOperator;

    beforeEach(async () => {
        await DatabaseManager.init([serverUrl]);
        operator = DatabaseManager.serverDatabases[serverUrl]!.operator;
        await operator.handleSystem({systems: [{id: SYSTEM_IDENTIFIERS.CURRENT_USER_ID, value: userId}], prepareRecordsOnly: false});
        await operator.handleUsers({users: [TestHelper.fakeUser({id: userId})], prepareRecordsOnly: false});
        jest.spyOn(NetworkManager, 'getClient').mockReturnValue(mockClient as any);
        mockClient.getPostThread.mockReset();
    });

    afterEach(async () => {
        await DatabaseManager.destroyServerDatabase(serverUrl);
        jest.restoreAllMocks();
    });

    const storeThread = (posts: Post[]) => operator.handlePosts({
        actionType: ActionType.POSTS.RECEIVED_IN_THREAD,
        order: [],
        posts: [root, ...posts],
        prepareRecordsOnly: false,
    });
    const storedReplyIds = async () => (await queryThreadReplies(operator.database, rootId).fetch()).map((p) => p.id);

    it('shares one request between identical concurrent fetches', async () => {
        mockClient.getPostThread.mockResolvedValue(response([root, reply(200)]));
        await Promise.all([fetchPostThread(serverUrl, rootId), fetchPostThread(serverUrl, rootId)]);
        expect(mockClient.getPostThread).toHaveBeenCalledTimes(1);
        expect(await storedReplyIds()).toEqual(['r200']);
    });

    it('never runs two thread writes at the same time', async () => {
        mockClient.getPostThread.mockImplementation(async (id: string) => {
            const r = TestHelper.fakePost({channel_id: channelId, id: `${id}-root`, user_id: userId, create_at: 100});
            return response([{...r, id}, TestHelper.fakePost({channel_id: channelId, id: `${id}-reply`, root_id: id, user_id: userId, create_at: 200})]);
        });
        let active = 0;
        let maxActive = 0;
        const batch = operator.batchRecords.bind(operator);
        jest.spyOn(operator, 'batchRecords').mockImplementation(async (models, description) => {
            active += 1;
            maxActive = Math.max(maxActive, active);
            await new Promise((resolve) => setTimeout(resolve, 5));
            await batch(models, description);
            active -= 1;
        });

        await Promise.all(['t1', 't2', 't3'].map((id) => fetchPostThread(serverUrl, id)));
        expect(maxActive).toBe(1);
        expect((await queryThreadReplies(operator.database, 't3').fetch()).map((p) => p.id)).toEqual(['t3-reply']);
    });

    it('without stored replies fetches the newest page', async () => {
        mockClient.getPostThread.mockResolvedValue(response([root, reply(200)]));
        await fetchThreadUpdates(serverUrl, rootId);
        expect(mockClient.getPostThread).toHaveBeenCalledWith(rootId, expect.not.objectContaining({direction: 'down'}), undefined);
        expect(await storedReplyIds()).toEqual(['r200']);
    });

    it('skips the request when the newest stored reply is as recent as the last reply', async () => {
        await storeThread([reply(200)]);
        const result = await fetchThreadUpdates(serverUrl, rootId, {lastReplyAt: 200});
        expect(mockClient.getPostThread).not.toHaveBeenCalled();
        expect(result.posts).toEqual([]);
    });

    it('fetches only newer replies, page after page, and stores them together', async () => {
        await storeThread([reply(200)]);
        const firstPage = Array.from({length: PER_PAGE_DEFAULT}, (_, i) => reply(300 + i));
        mockClient.getPostThread.
            mockResolvedValueOnce(response([root, ...firstPage])).
            mockResolvedValueOnce(response([root, reply(1000)]));
        const batch = jest.spyOn(operator, 'batchRecords');

        await fetchThreadUpdates(serverUrl, rootId);

        expect(mockClient.getPostThread).toHaveBeenNthCalledWith(1, rootId, expect.objectContaining({direction: 'down', fromPost: 'r200', fromCreateAt: 200}), undefined);
        expect(mockClient.getPostThread).toHaveBeenNthCalledWith(2, rootId, expect.objectContaining({direction: 'down', fromPost: `r${(300 + PER_PAGE_DEFAULT) - 1}`}), undefined);
        expect(batch.mock.calls.filter(([, description]) => description === 'fetchPostThread')).toHaveLength(1);
        const stored = await storedReplyIds();
        expect(stored).toHaveLength(PER_PAGE_DEFAULT + 2);
        expect(stored[0]).toBe('r1000');
    });

    it('does not write when there are no new replies', async () => {
        await storeThread([reply(200)]);
        mockClient.getPostThread.mockResolvedValue(response([root]));
        const batch = jest.spyOn(operator, 'batchRecords');
        await fetchThreadUpdates(serverUrl, rootId);
        expect(batch.mock.calls.filter(([, description]) => description === 'fetchPostThread')).toHaveLength(0);
    });
});
