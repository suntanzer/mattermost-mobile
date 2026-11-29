// Copyright (c) 2015-present Mattermost, Inc. All Rights Reserved.
// See LICENSE.txt for license information.

import {act} from '@testing-library/react-native';
import React from 'react';
import {Subject} from 'rxjs';

import * as PostQueries from '@queries/servers/post';
import * as PreferenceQueries from '@queries/servers/preference';
import {renderWithEverything, waitFor} from '@test/intl-test-helper';
import TestHelper from '@test/test_helper';

import ConnectedPostList from './index';

jest.mock('./post_list', () => {
    const {createElement} = jest.requireActual('react');
    const {View} = jest.requireActual('react-native');
    return ({posts, savedPostIds}: {posts: Array<{id: string}>; savedPostIds: Set<string>}) => createElement(View, {
        testID: 'native-history',
        postIds: posts.map((post) => post.id),
        savedIds: Array.from(savedPostIds),
    });
});

it('keeps mounted history and its scroll owner while posts refresh, with live saved markers', async () => {
    const {database} = await TestHelper.setupServerDatabase();
    const savedIds = new Subject<Set<string>>();
    const preferences = new Subject<Array<{name: string}>>();

    // Cover the previous query path too: a delayed requery used to stall posts.
    const oldQuery = jest.spyOn(PostQueries, 'observeSavedPostsByIds').mockImplementation(() => savedIds);
    const newQuery = jest.spyOn(PreferenceQueries, 'querySavedPostsPreferences').mockReturnValue({
        observeWithColumns: () => preferences,
    } as unknown as ReturnType<typeof PreferenceQueries.querySavedPostsPreferences>);
    const props = {
        channelId: TestHelper.basicChannel!.id,
        posts: [TestHelper.fakePostModel({id: 'cached'})],
        lastViewedAt: 0,
        location: 'Thread' as const,
        testID: 'connected-list',
        shouldShowJoinLeaveMessages: false,
    };
    try {
        const screen = renderWithEverything(<ConnectedPostList {...props}/>, {database});
        await waitFor(() => expect(oldQuery.mock.calls.length + newQuery.mock.calls.length).toBeGreaterThan(0));
        act(() => {
            savedIds.next(new Set());
            preferences.next([]);
        });
        await waitFor(() => expect(screen.getByTestId('native-history')).toBeTruthy());
        const history = screen.getByTestId('native-history');
        const posts = [TestHelper.fakePostModel({id: 'new'}), ...props.posts];
        screen.rerender(
            <ConnectedPostList
                {...props}
                posts={posts}
            />,
        );

        // A delayed saved query must not hold back new message data.
        expect(screen.getByTestId('native-history')).toBe(history);
        expect(history.props.postIds).toEqual(['new', 'cached']);
        act(() => preferences.next([{name: 'new'}]));
        expect(screen.getByTestId('native-history')).toBe(history);
        expect(history.props.savedIds).toEqual(['new']);
        act(() => preferences.next([]));
        expect(history.props.savedIds).toEqual([]);
        expect(newQuery).toHaveBeenCalledTimes(1);
    } finally {
        savedIds.complete();
        preferences.complete();
        oldQuery.mockRestore();
        newQuery.mockRestore();
        await TestHelper.tearDown();
    }
});
