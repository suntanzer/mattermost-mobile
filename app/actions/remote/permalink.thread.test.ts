// Copyright (c) 2015-present Mattermost, Inc. All Rights Reserved.
// See LICENSE.txt for license information.

import {switchToThread} from '@actions/local/thread';
import {ActionType} from '@constants';
import DatabaseManager from '@database/manager';
import NetworkManager from '@managers/network_manager';
import {getIsCRTEnabled} from '@queries/servers/thread';
import TestHelper from '@test/test_helper';
import {displayPermalink} from '@utils/permalink';

import {openPermalinkOrThread} from './permalink';

import type ServerDataOperator from '@database/operator/server_data_operator';

jest.mock('@actions/local/thread', () => ({switchToThread: jest.fn(async () => ({}))}));
jest.mock('@utils/permalink', () => ({displayPermalink: jest.fn()}));
jest.mock('@queries/servers/thread', () => ({
    ...jest.requireActual('@queries/servers/thread'),
    getIsCRTEnabled: jest.fn(async () => true),
}));

const serverUrl = 'permalink-thread.test.com';
const teamId = 'teamid1';
const channelId = 'channelid1';
const user = TestHelper.fakeUser({id: 'userid1'});
const root = TestHelper.fakePost({id: 'rootid1', channel_id: channelId, user_id: user.id, root_id: '', create_at: 1});
const reply = TestHelper.fakePost({id: 'replyid1', channel_id: channelId, user_id: user.id, root_id: root.id, create_at: 2});

const mockClient = {getPost: jest.fn(), getProfilesByIds: jest.fn(async () => []), getProfilesByUsernames: jest.fn(async () => [])};

describe('openPermalinkOrThread', () => {
    let operator: ServerDataOperator;

    beforeEach(async () => {
        await DatabaseManager.init([serverUrl]);
        operator = DatabaseManager.serverDatabases[serverUrl]!.operator;
        jest.spyOn(NetworkManager, 'getClient').mockReturnValue(mockClient as any);
        mockClient.getPost.mockReset();
        jest.mocked(switchToThread).mockClear();
        jest.mocked(displayPermalink).mockClear();
        jest.mocked(getIsCRTEnabled).mockResolvedValue(true);

        const channel = TestHelper.fakeChannel({id: channelId, team_id: teamId});
        await operator.handleChannel({channels: [channel], prepareRecordsOnly: false});
        await operator.handleMyChannel({channels: [channel], myChannels: [TestHelper.fakeChannelMember({channel_id: channelId, user_id: user.id})], prepareRecordsOnly: false});
    });

    afterEach(async () => {
        await DatabaseManager.destroyServerDatabase(serverUrl);
        jest.restoreAllMocks();
    });

    const storeThread = async (replyCount: number) => {
        await operator.handlePosts({actionType: ActionType.POSTS.RECEIVED_IN_CHANNEL, order: [root.id], posts: [root], prepareRecordsOnly: false});
        await operator.handleThreads({
            threads: [{id: root.id, reply_count: replyCount, last_reply_at: 2, last_viewed_at: 0, participants: [user], post: root, unread_replies: 0, unread_mentions: 0, delete_at: 0, lastFetchedAt: 0}],
            prepareRecordsOnly: false,
            teamId,
        });
    };

    it('opens the thread directly for a stored root that has replies, without asking the server', async () => {
        await storeThread(5);
        const result = await openPermalinkOrThread(serverUrl, 'team', root.id);
        expect(result).toEqual({thread: true});
        expect(switchToThread).toHaveBeenCalledWith(serverUrl, root.id, true);
        expect(displayPermalink).not.toHaveBeenCalled();
        expect(mockClient.getPost).not.toHaveBeenCalled();
    });

    it('asks the server when the root is not stored, and opens the thread when it has replies', async () => {
        mockClient.getPost.mockResolvedValue({...root, reply_count: 3});
        await openPermalinkOrThread(serverUrl, 'team', root.id);
        expect(mockClient.getPost).toHaveBeenCalledTimes(1);
        expect(switchToThread).toHaveBeenCalledWith(serverUrl, root.id, true);
        expect(displayPermalink).not.toHaveBeenCalled();
    });

    it('keeps the permalink for replies, roots without replies, unjoined channels, errors and CRT off', async () => {
        await operator.handlePosts({actionType: ActionType.POSTS.RECEIVED_IN_THREAD, order: [], posts: [root, reply], prepareRecordsOnly: false});
        await openPermalinkOrThread(serverUrl, 'team', reply.id);

        mockClient.getPost.mockResolvedValueOnce({...root, id: 'lonelyroot1', reply_count: 0});
        await openPermalinkOrThread(serverUrl, 'team', 'lonelyroot1');

        mockClient.getPost.mockResolvedValueOnce({...root, id: 'otherroot1', channel_id: 'notjoined1', reply_count: 4});
        await openPermalinkOrThread(serverUrl, 'team', 'otherroot1');

        mockClient.getPost.mockRejectedValueOnce(new Error('offline'));
        await openPermalinkOrThread(serverUrl, 'team', 'missingroot1');

        jest.mocked(getIsCRTEnabled).mockResolvedValueOnce(false);
        await openPermalinkOrThread(serverUrl, 'team', root.id);

        expect(switchToThread).not.toHaveBeenCalled();
        expect(displayPermalink).toHaveBeenCalledTimes(5);
        expect(jest.mocked(displayPermalink).mock.calls.map(([, postId]) => postId)).toEqual([reply.id, 'lonelyroot1', 'otherroot1', 'missingroot1', root.id]);
    });

    it('falls back to the permalink when opening the thread fails', async () => {
        await storeThread(2);
        jest.mocked(switchToThread).mockResolvedValueOnce({error: new Error('Channel not found')});
        await openPermalinkOrThread(serverUrl, 'team', root.id);
        expect(displayPermalink).toHaveBeenCalledWith('team', root.id, true);
    });
});
