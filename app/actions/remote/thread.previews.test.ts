// Copyright (c) 2015-present Mattermost, Inc. All Rights Reserved.
// See LICENSE.txt for license information.

import {SYSTEM_IDENTIFIERS} from '@constants/database';
import DatabaseManager from '@database/manager';
import NetworkManager from '@managers/network_manager';
import {getThreadReplyPreviews} from '@queries/servers/system';
import {queryUsersById} from '@queries/servers/user';
import {pickLastReply} from '@screens/global_threads/threads_list/thread/last_reply';
import TestHelper from '@test/test_helper';
import {logInfo} from '@utils/log';

import {syncThreadReplyPreviews} from './thread';

import type ServerDataOperator from '@database/operator/server_data_operator';

jest.mock('@utils/log', () => ({...jest.requireActual('@utils/log'), logInfo: jest.fn()}));

const serverUrl = 'thread-previews.test.com';
const thread = (id: string, replyCount: number) => ({id, reply_count: replyCount}) as Thread;

const mockClient = {
    getThreadPreviews: jest.fn(),
    getProfilesByIds: jest.fn(),
    getPostThread: jest.fn(),
};

describe('syncThreadReplyPreviews', () => {
    let operator: ServerDataOperator;

    beforeEach(async () => {
        await DatabaseManager.init([serverUrl]);
        operator = DatabaseManager.serverDatabases[serverUrl]!.operator;
        await operator.handleSystem({systems: [{id: SYSTEM_IDENTIFIERS.CURRENT_USER_ID, value: 'me'}], prepareRecordsOnly: false});
        await operator.handleUsers({users: [TestHelper.fakeUser({id: 'me'}), TestHelper.fakeUser({id: 'known'})], prepareRecordsOnly: false});
        jest.spyOn(NetworkManager, 'getClient').mockReturnValue(mockClient as any);
        Object.values(mockClient).forEach((fn) => fn.mockReset());
    });

    afterEach(async () => {
        await DatabaseManager.destroyServerDatabase(serverUrl);
        jest.restoreAllMocks();
    });

    it('asks once for every thread with replies and stores previews and new authors in one write', async () => {
        mockClient.getThreadPreviews.mockResolvedValue({previews: [
            {thread_id: 't1', post_id: 'p1', user_id: 'known', message: 'hello', create_at: 10},
            {thread_id: 't2', post_id: 'p2', user_id: 'new-user', message: 'world', create_at: 20},
        ]});
        mockClient.getProfilesByIds.mockResolvedValue([TestHelper.fakeUser({id: 'new-user'})]);
        const batch = jest.spyOn(operator, 'batchRecords');

        await syncThreadReplyPreviews(serverUrl, [thread('t1', 3), thread('t2', 1), thread('t3', 0)]);

        expect(mockClient.getThreadPreviews).toHaveBeenCalledTimes(1);
        expect(mockClient.getThreadPreviews).toHaveBeenCalledWith(['t1', 't2'], undefined);
        expect(mockClient.getProfilesByIds).toHaveBeenCalledWith(['new-user'], {}, undefined);
        expect(mockClient.getPostThread).not.toHaveBeenCalled();
        expect(batch).toHaveBeenCalledTimes(1);

        const previews = await getThreadReplyPreviews(operator.database);
        expect(previews.t1).toEqual({post_id: 'p1', user_id: 'known', message: 'hello', create_at: 10});
        expect(previews.t2.message).toBe('world');
        expect(await queryUsersById(operator.database, ['new-user']).fetchCount()).toBe(1);
    });

    it('keeps previews of other threads and does not download replies when the plugin is unavailable', async () => {
        mockClient.getThreadPreviews.mockResolvedValueOnce({previews: [{thread_id: 't1', post_id: 'p1', user_id: 'known', message: 'old', create_at: 10}]});
        await syncThreadReplyPreviews(serverUrl, [thread('t1', 1)]);

        mockClient.getThreadPreviews.mockRejectedValueOnce(new Error('404'));
        const result = await syncThreadReplyPreviews(serverUrl, [thread('t1', 2), thread('t2', 1)]);

        expect(result.error).toBeTruthy();
        expect(mockClient.getPostThread).not.toHaveBeenCalled();
        expect((await getThreadReplyPreviews(operator.database)).t1.message).toBe('old');
        const events = jest.mocked(logInfo).mock.calls.map(([line]) => String(line)).filter((l) => l.includes('thread_previews'));
        expect(events.some((l) => l.includes('"event":"thread_previews_failed"'))).toBe(true);
    });
});

describe('pickLastReply', () => {
    const local = TestHelper.fakePostModel({id: 'local', userId: 'u1', message: 'local reply', createAt: 100});
    const preview = {post_id: 'remote', user_id: 'u2', message: 'remote reply', create_at: 200};

    it('uses the server preview when it is newer than the stored reply', () => {
        expect(pickLastReply(local, preview)).toEqual({id: 'remote', userId: 'u2', message: 'remote reply', createAt: 200});
    });

    it('uses the stored reply when it is as new or newer, or when there is no preview', () => {
        expect(pickLastReply(local, {...preview, create_at: 100})?.id).toBe('local');
        expect(pickLastReply(local, undefined)?.id).toBe('local');
        expect(pickLastReply(undefined, undefined)).toBeUndefined();
    });
});
