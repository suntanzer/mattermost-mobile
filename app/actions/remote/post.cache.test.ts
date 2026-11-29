// Copyright (c) 2015-present Mattermost, Inc. All Rights Reserved.
// See LICENSE.txt for license information.

import DatabaseManager from '@database/manager';
import NetworkManager from '@managers/network_manager';
import * as ChannelQueries from '@queries/servers/channel';
import * as PostQueries from '@queries/servers/post';
import * as ThreadQueries from '@queries/servers/thread';
import TestHelper from '@test/test_helper';

import {fetchPostsForChannel} from './post';

const serverUrl = 'https://channel-cache.test';
const channelId = 'channel';
const post = TestHelper.fakePost({id: 'root', channel_id: channelId, create_at: 100});
const client = {
    getPosts: jest.fn(async () => ({posts: {[post.id]: post}, order: [post.id]})),
    getPostsSince: jest.fn(async () => ({posts: {}, order: []})),
};

beforeEach(async () => {
    jest.clearAllMocks();
    await DatabaseManager.init([serverUrl]);
    jest.spyOn(NetworkManager, 'getClient').mockReturnValue(client as unknown as ReturnType<typeof NetworkManager.getClient>);
    jest.spyOn(ChannelQueries, 'getMyChannel').mockResolvedValue(TestHelper.fakeMyChannelModel({lastFetchedAt: 1000}));
    jest.spyOn(PostQueries, 'getRecentPostsInChannel').mockResolvedValue([]);
    jest.spyOn(ThreadQueries, 'getIsCRTEnabled').mockResolvedValue(true);
});

afterEach(async () => {
    jest.restoreAllMocks();
    await DatabaseManager.destroyServerDatabase(serverUrl);
});

it('reloads the newest page when cached posts were purged but the sync timestamp survived', async () => {
    const result = await fetchPostsForChannel(serverUrl, channelId, true, true);
    expect(client.getPosts).toHaveBeenCalled();
    expect(client.getPostsSince).not.toHaveBeenCalled();
    expect(result.posts?.map((p) => p.id)).toEqual(['root']);
});

it('reloads visible root posts when CRT cache only contains replies', async () => {
    jest.mocked(PostQueries.getRecentPostsInChannel).mockResolvedValue([
        TestHelper.fakePostModel({id: 'reply', rootId: 'root', createAt: 900}),
    ]);
    await fetchPostsForChannel(serverUrl, channelId, true, true);
    expect(client.getPosts).toHaveBeenCalled();
    expect(client.getPostsSince).not.toHaveBeenCalled();
});

it('keeps the sync checkpoint when visible cached roots exist, even for old thread topics', async () => {
    jest.mocked(PostQueries.getRecentPostsInChannel).mockResolvedValue([
        TestHelper.fakePostModel({id: 'root', rootId: '', createAt: 100}),
    ]);
    await fetchPostsForChannel(serverUrl, channelId, true, true);
    expect(client.getPostsSince).toHaveBeenCalledWith(channelId, 1000, true, true, undefined);
    expect(client.getPosts).not.toHaveBeenCalled();
});

it('keeps incremental sync for non-CRT channels with cached replies', async () => {
    jest.mocked(ThreadQueries.getIsCRTEnabled).mockResolvedValue(false);
    jest.mocked(PostQueries.getRecentPostsInChannel).mockResolvedValue([
        TestHelper.fakePostModel({id: 'reply', rootId: 'root', createAt: 900}),
    ]);
    await fetchPostsForChannel(serverUrl, channelId, true, true);
    expect(client.getPostsSince).toHaveBeenCalledWith(channelId, 1000, false, false, undefined);
    expect(client.getPosts).not.toHaveBeenCalled();
});
