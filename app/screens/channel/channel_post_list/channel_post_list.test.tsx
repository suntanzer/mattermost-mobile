// Copyright (c) 2015-present Mattermost, Inc. All Rights Reserved.
// See LICENSE.txt for license information.

import {act, render} from '@testing-library/react-native';
import React, {createRef} from 'react';
import {type FlatList} from 'react-native';

import {fetchPosts, fetchPostsBefore} from '@actions/remote/post';
import PostList from '@components/post_list';
import TestHelper from '@test/test_helper';

import ChannelPostList from './channel_post_list';

import type PostModel from '@typings/database/models/servers/post';

jest.mock('@actions/remote/channel');
jest.mock('@actions/remote/post');
jest.mock('@components/post_list', () => jest.fn(() => null));
jest.mock('./intro', () => 'Intro');
jest.mock('@context/server', () => ({useServerUrl: () => 'https://cache.test'}));
jest.mock('@hooks/device', () => ({useAppState: () => 'active', useIsTablet: () => false}));
jest.mock('@hooks/utils', () => ({useDebounce: (callback: () => void) => callback}));

const posts = [TestHelper.fakePostModel({id: 'oldest-cached-post', createAt: 1})];
const props = {
    channelId: 'channel',
    isCRTEnabled: true,
    lastViewedAt: 0,
    posts,
    shouldShowJoinLeaveMessages: false,
    listRef: createRef<FlatList<string | PostModel>>(),
};

beforeEach(() => jest.clearAllMocks());

it('shows a short cached channel without fetching the latest page again', () => {
    render(<ChannelPostList {...props}/>);
    expect(PostList).toHaveBeenCalled();
    expect(fetchPosts).not.toHaveBeenCalled();
    expect(jest.mocked(PostList).mock.calls[0][0].posts).toEqual(posts);
});

it('still loads messages when the local channel cache is empty', async () => {
    render(
        <ChannelPostList
            {...props}
            posts={[]}
        />,
    );
    await act(async () => {});
    expect(fetchPosts).toHaveBeenCalledWith('https://cache.test', 'channel');
});

it('continues to page older history when the end of cached messages is reached', async () => {
    jest.mocked(fetchPostsBefore).mockResolvedValueOnce({posts: [], order: [], previousPostId: undefined});
    render(<ChannelPostList {...props}/>);
    const onEndReached = jest.mocked(PostList).mock.calls[0][0].onEndReached;
    await act(async () => {
        await onEndReached?.();
    });
    expect(fetchPostsBefore).toHaveBeenCalledWith('https://cache.test', 'channel', 'oldest-cached-post');
});

it('does not show an empty-channel welcome page before the first download completes', async () => {
    let finish!: (value: {posts: Post[]}) => void;
    jest.mocked(fetchPosts).mockReturnValueOnce(new Promise((resolve) => {
        finish = resolve;
    }));
    render(
        <ChannelPostList
            {...props}
            posts={[]}
        />,
    );
    const lastProps = () => jest.mocked(PostList).mock.calls.slice(-1)[0][0];
    expect(lastProps().footer?.type).not.toBe('Intro');
    await act(async () => finish({posts: []}));
    expect(lastProps().footer?.type).toBe('Intro');
});

it('offers retry after an empty-cache load fails instead of showing a welcome page', async () => {
    jest.mocked(fetchPosts).mockResolvedValueOnce({error: new Error('offline')});
    render(
        <ChannelPostList
            {...props}
            posts={[]}
        />,
    );
    await act(async () => {});
    const footer = jest.mocked(PostList).mock.calls.slice(-1)[0][0].footer;
    expect(footer?.props.testID).toBe('channel.posts.retry');
    jest.mocked(fetchPosts).mockResolvedValueOnce({posts: []});
    await act(async () => footer?.props.onPress());
    expect(fetchPosts).toHaveBeenCalledTimes(2);
});
