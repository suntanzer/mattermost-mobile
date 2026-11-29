// Copyright (c) 2015-present Mattermost, Inc. All Rights Reserved.
// See LICENSE.txt for license information.

import {ActionType} from '@constants';
import DatabaseManager from '@database/manager';
import {queryPostsById, queryPostsChunk, queryPostsInChannel} from '@queries/servers/post';
import TestHelper from '@test/test_helper';

import {fetchPostAuthors, fetchPostsForChannel} from './post';
import {processChannelPostsByTeam} from './post.auxiliary';

import type ServerDataOperator from '@database/operator/server_data_operator';

jest.mock('./post');

const user1 = {id: 'userid1', username: 'user1', email: 'user1@mattermost.com', roles: ''} as UserProfile;
const user2 = {id: 'userid2', username: 'user2', email: 'user2@mattermost.com', roles: ''} as UserProfile;

const post1 = TestHelper.fakePost({channel_id: 'channelid1', id: 'postid1', user_id: user1.id});
const post2 = TestHelper.fakePost({channel_id: 'channelid1', id: 'postid2', user_id: user2.id});
const post3 = TestHelper.fakePost({channel_id: 'channelid2', id: 'postid3', user_id: user2.id});

describe('post.auxilary', () => {
    let operator: ServerDataOperator;
    let spyOnBatchRecords: jest.SpyInstance;
    const serverUrl = 'baseHandler.test.com';
    beforeEach(async () => {
        jest.clearAllMocks();

        await DatabaseManager.init([serverUrl]);
        operator = DatabaseManager.serverDatabases[serverUrl]!.operator;
        spyOnBatchRecords = jest.spyOn(operator, 'batchRecords');
    });

    afterEach(async () => {
        DatabaseManager.destroyServerDatabase('baseHandler.test.com');
    });

    it('should batch record once for multiple posts', async () => {
        (fetchPostsForChannel as jest.Mock).mockResolvedValue({
            posts: Array.from({length: 20}, (_, index) => TestHelper.fakePost({channel_id: 'channelid1', id: `postid${index}`, user_id: user1.id})),
        });
        await processChannelPostsByTeam(serverUrl, ['channelid1']);
        expect(spyOnBatchRecords).toHaveBeenCalledTimes(1);

        const postsByChannel = await queryPostsChunk(operator.database, 'channelid1', 0, Date.now());
        expect(postsByChannel.length).toBe(20);
    });

    it('extends the cached chunk with incremental results instead of detaching them', async () => {
        const cached = [100, 200].map((at) => TestHelper.fakePost({channel_id: 'channelid1', id: `cached${at}`, user_id: user1.id, create_at: at}));
        await operator.handlePosts({
            actionType: ActionType.POSTS.RECEIVED_IN_CHANNEL,
            order: cached.map((p) => p.id).reverse(),
            posts: cached,
            prepareRecordsOnly: false,
        });
        const since = [300, 400].map((at) => TestHelper.fakePost({channel_id: 'channelid1', id: `reply${at}`, user_id: user1.id, create_at: at, root_id: 'cached100'}));
        (fetchPostsForChannel as jest.Mock).mockResolvedValue({posts: since, order: ['reply400', 'reply300'], actionType: ActionType.POSTS.RECEIVED_SINCE});

        await processChannelPostsByTeam(serverUrl, ['channelid1']);

        const chunks = await queryPostsInChannel(operator.database, 'channelid1').fetch();
        expect(chunks.map(({earliest, latest}) => [earliest, latest])).toEqual([[100, 400]]);
    });

    it('should fetch post authors', async () => {
        (fetchPostsForChannel as jest.Mock).mockResolvedValue({
            posts: [post1, post2],
        });
        await processChannelPostsByTeam(serverUrl, ['channelid1']);

        expect(fetchPostAuthors).toHaveBeenCalledWith(serverUrl, [post1, post2], false, undefined);
    });

    it('should not fetch post authors if skipAuthors is true', async () => {
        (fetchPostsForChannel as jest.Mock).mockResolvedValue({
            posts: [post1, post2],
        });
        await processChannelPostsByTeam(serverUrl, ['channelid1'], true);
        expect(fetchPostAuthors).not.toHaveBeenCalled();
    });

    it('should not batch record if no channels are passed', async () => {
        await processChannelPostsByTeam(serverUrl, []);
        expect(spyOnBatchRecords).not.toHaveBeenCalled();
    });

    it('should not batch record if no posts fetched from server', async () => {
        (fetchPostsForChannel as jest.Mock).mockResolvedValue({});
        await processChannelPostsByTeam(serverUrl, ['channelid1']);
        expect(spyOnBatchRecords).not.toHaveBeenCalled();
    });

    it('should not fetch authors if no posts returned', async () => {
        (fetchPostsForChannel as jest.Mock).mockResolvedValue({});
        await processChannelPostsByTeam(serverUrl, ['channelid1']);
        expect(fetchPostAuthors).not.toHaveBeenCalled();
    });

    it('should still batch record even if some posts are returning errors', async () => {
        (fetchPostsForChannel as jest.Mock).mockRejectedValueOnce(new Error('error'));
        (fetchPostsForChannel as jest.Mock).mockResolvedValue({
            posts: [post3],
        });
        await processChannelPostsByTeam(serverUrl, ['channelid1', 'channelid2']);
        expect(spyOnBatchRecords).toHaveBeenCalledWith(
            expect.arrayContaining([
                expect.objectContaining({
                    _raw: expect.objectContaining({
                        channel_id: 'channelid2',
                    }),
                }),
            ]),
            'processTeamChannels',
        );

        const postsChannel1 = await queryPostsById(operator.database, ['postid1']);
        expect(postsChannel1.length).toBe(0);

        const postsChannel2 = await queryPostsById(operator.database, ['postid3']);
        expect(postsChannel2.length).toBe(1);
    });
});
