// Copyright (c) 2015-present Mattermost, Inc. All Rights Reserved.
// See LICENSE.txt for license information.

import {act} from '@testing-library/react-native';
import React, {createRef, type ComponentProps} from 'react';
import {DeviceEventEmitter, type FlatList, Platform} from 'react-native';

import * as localPostFunctions from '@actions/local/post';
import * as postFunctions from '@actions/remote/post';
import {Events, Screens} from '@constants';
import {CHANNEL_CONTENT_READY_NATIVE_ID} from '@constants/navigation';
import {renderWithEverything} from '@test/intl-test-helper';
import TestHelper from '@test/test_helper';
import * as perfDiag from '@utils/perf_diag';

import PostList from './post_list';

jest.mock('@stream-io/flat-list-mvcp', () => {
    const react = jest.requireActual('react');
    const {FlatList: NativeFlatList} = jest.requireActual('react-native');
    return {
        FlatList: react.forwardRef((props: object, ref: React.Ref<FlatList<unknown>>) => (
            react.createElement(NativeFlatList, {...props, ref, nativeID: 'position-owner-wrapper'})
        )),
    };
});

const mockBatch = {ready: true};
jest.mock('./use_initial_post_batch', () => ({useInitialPostBatch: () => ({ready: mockBatch.ready, cache: undefined})}));

jest.mock('@components/post_list/post', () => 'Post');
jest.mock('@components/post_list/thread_overview', () => 'ThreadOverview');
jest.mock('@components/post_list/more_messages', () => 'MoreMessages');
jest.mock('@components/post_list/combined_user_activity', () => 'CombinedUserActivity');
jest.mock('@components/post_list/scroll_to_end_view', () => 'ScrollToEndView');
jest.mock('@actions/remote/post', () => {
    return {
        fetchPosts: jest.fn(),
        fetchPostThread: jest.fn(),
    };
});
jest.mock('@actions/local/post', () => ({
    removePost: jest.fn(),
}));

import type {PostModel} from '@database/models/server';
import type Database from '@nozbe/watermelondb/Database';

type ReactTestInstance = ReturnType<typeof renderWithEverything>['UNSAFE_root'];

describe('components/post_list/PostList', () => {
    let database: Database;
    const serverUrl = 'https://server.com';
    const fetchPostsSpy = jest.spyOn(postFunctions, 'fetchPosts');
    const fetchPostThreadSpy = jest.spyOn(postFunctions, 'fetchPostThread');
    const removePostSpy = jest.spyOn(localPostFunctions, 'removePost');
    const unrelatedNativeEventsAttributes = {
        contentSize: {height: 1000, width: 100},
        layoutMeasurement: {height: 100, width: 100},
    };

    beforeAll(async () => {
        const server = await TestHelper.setupServerDatabase();
        database = server.database;
    });

    beforeEach(() => {
        jest.clearAllMocks();
        Platform.select = jest.fn().mockImplementation((obj) => obj.ios);
    });

    const mockPostModel = (overrides: Partial<PostModel> = {}): PostModel => ({
        id: 'post-id',
        channelId: 'channel-id',
        createAt: Date.now(),
        deleteAt: 0,
        type: 'custom_post_type',
        userId: 'user-id',
        ...overrides,
    } as PostModel);

    const mockPosts = [
        mockPostModel(),
    ];

    const baseProps: ComponentProps<typeof PostList> = {
        appsEnabled: false,
        channelId: 'channel-id',
        currentTimezone: 'UTC',
        currentUserId: 'current-user',
        currentUsername: 'username',
        customEmojiNames: [],
        lastViewedAt: 0,
        location: Screens.CHANNEL,
        posts: mockPosts,
        savedPostIds: new Set(),
        testID: 'post_list',
        shouldShowJoinLeaveMessages: false,
        isChannelAutotranslated: false,
        listRef: createRef<FlatList<string | PostModel>>(),
    };

    it('does not force a delayed scroll after the reader starts browsing cached history', () => {
        jest.useFakeTimers();
        try {
            const {getByTestId} = renderWithEverything(<PostList {...baseProps}/>, {database, serverUrl});
            const flatList = getByTestId('post_list.flat_list');
            const scrollToOffset = jest.spyOn(baseProps.listRef!.current!, 'scrollToOffset');
            act(() => {
                flatList.props.onMomentumScrollEnd({
                    nativeEvent: {contentOffset: {y: 300}, ...unrelatedNativeEventsAttributes},
                });
                jest.advanceTimersByTime(350);
            });
            expect(scrollToOffset).not.toHaveBeenCalled();
        } finally {
            jest.useRealTimers();
        }
    });

    it('preserves the list instance during history refresh and resets it only for a different conversation', () => {
        const view = renderWithEverything(<PostList {...baseProps}/>, {database, serverUrl});
        const cachedList = view.getByTestId('post_list.flat_list');
        view.rerender(
            <PostList
                {...baseProps}
                posts={[mockPostModel({id: 'new-message'}), ...mockPosts]}
            />,
        );
        expect(view.getByTestId('post_list.flat_list')).toBe(cachedList);
        view.rerender(
            <PostList
                {...baseProps}
                channelId='different-channel'
            />,
        );
        expect(view.getByTestId('post_list.flat_list')).not.toBe(cachedList);
    });

    it('uses the position-owning list component at runtime instead of only importing its type', () => {
        const view = renderWithEverything(<PostList {...baseProps}/>, {database, serverUrl});
        expect(view.getByTestId('post_list.flat_list').props.nativeID).toBe('position-owner-wrapper');
    });

    it('records list size for diagnostics without ending the open', () => {
        const markOpen = jest.spyOn(perfDiag, 'markConversationOpen');
        const markContent = jest.spyOn(perfDiag, 'markConversationContent');
        const {getByTestId} = renderWithEverything(<PostList {...baseProps}/>, {database, serverUrl});
        const flatList = getByTestId('post_list.flat_list');

        act(() => {
            flatList.props.onContentSizeChange(100, 0);
        });
        expect(markOpen).not.toHaveBeenCalledWith('channel', 'list_content', 'channel-id');

        act(() => {
            flatList.props.onContentSizeChange(100, 640);
        });
        expect(markOpen).toHaveBeenCalledWith('channel', 'list_content', 'channel-id');
        expect(markOpen).toHaveBeenCalledWith('channel', 'list_render', 'channel-id');
        expect(markOpen).toHaveBeenCalledWith('channel', 'list_commit', 'channel-id');
        expect(markContent).not.toHaveBeenCalled();
        markOpen.mockRestore();
        markContent.mockRestore();
    });

    it.each([
        [Screens.CHANNEL, undefined],
        [Screens.THREAD, 'root-id'],
    ])('marks only the newest Android %s message row as content-ready', (location, rootId) => {
        const previousOS = Platform.OS;
        Platform.OS = 'android';
        try {
            const posts = [mockPostModel({id: 'newest'}), mockPostModel({id: 'older', createAt: 1})];
            const view = renderWithEverything(
                <PostList
                    {...baseProps}
                    location={location}
                    rootId={rootId}
                    posts={posts}
                />,
                {database, serverUrl},
            );
            const rows = view.UNSAFE_root.findAll((node: ReactTestInstance) => (node.type as unknown) === 'Post');
            const marked = rows.filter((row: ReactTestInstance) => row.props.nativeID === CHANNEL_CONTENT_READY_NATIVE_ID);
            expect(marked.map((row: ReactTestInstance) => row.props.post.id)).toEqual(['newest']);
            expect(view.getByTestId('post_list.flat_list').props.nativeID).toBe('position-owner-wrapper');
        } finally {
            Platform.OS = previousOS;
        }
    });

    it('renders correctly with basic props', () => {
        const {getByTestId} = renderWithEverything(
            <PostList
                {...baseProps}
            />,
            {database, serverUrl},
        );
        expect(getByTestId('post_list.flat_list')).toBeTruthy();
    });

    it('renders posts correctly', () => {
        const props = {
            ...baseProps,
            posts: mockPosts,
        };
        const {getByTestId} = renderWithEverything(
            <PostList {...props}/>,
            {database, serverUrl},
        );
        expect(getByTestId('post_list.post')).toBeTruthy();
    });

    it('shows new message line when specified', () => {
        const props = {
            ...baseProps,
            showNewMessageLine: true,
            lastViewedAt: 1234567000, // Before mockPost's create_at
            posts: [mockPostModel({createAt: 1234567890})],
        };
        const {getByTestId} = renderWithEverything(
            <PostList {...props}/>,
            {database, serverUrl},
        );
        expect(getByTestId('post_list.new_messages_line')).toBeTruthy();
    });

    it('handles refresh in channel', async () => {
        const {getByTestId} = renderWithEverything(<PostList {...baseProps}/>, {database, serverUrl});
        const flatList = getByTestId('post_list.flat_list');

        await act(async () => {
            flatList.props.onRefresh();
        });

        expect(fetchPostsSpy).toHaveBeenCalledWith('https://server.com', 'channel-id');
    });

    it('handles refresh in thread', async () => {
        const props = {
            ...baseProps,
            location: Screens.THREAD,
            rootId: 'root-post-id',
        };

        const {getByTestId} = renderWithEverything(
            <PostList {...props}/>,
            {database, serverUrl},
        );

        const flatList = getByTestId('post_list.flat_list');

        await act(async () => {
            flatList.props.onRefresh();
        });

        expect(fetchPostThreadSpy).toHaveBeenCalledWith(serverUrl, 'root-post-id', expect.any(Object));
    });

    it('removes ephemeral posts on refresh', async () => {
        const ephemeralPost = mockPostModel({id: 'ephemeral1', type: 'system_ephemeral'});
        const props = {
            ...baseProps,
            posts: [mockPostModel(), ephemeralPost],
        };

        const {getByTestId} = renderWithEverything(
            <PostList {...props}/>,
            {database, serverUrl},
        );
        const flatList = getByTestId('post_list.flat_list');

        await act(async () => {
            flatList.props.onRefresh();
        });

        expect(removePostSpy).toHaveBeenCalledWith(serverUrl, ephemeralPost);
    });

    it('handles scroll to bottom event', () => {
        const {getByTestId} = renderWithEverything(
            <PostList {...baseProps}/>,
            {database},
        );

        act(() => {
            DeviceEventEmitter.emit(Events.POST_LIST_SCROLL_TO_BOTTOM, Screens.CHANNEL);
        });

        const flatList = getByTestId('post_list.flat_list');
        expect(flatList.props.inverted).toBe(true);
    });

    it('highlights specified post', () => {
        const props = {
            ...baseProps,
            highlightedId: mockPosts[0].id,
        };
        const {getByTestId} = renderWithEverything(
            <PostList {...props}/>,
            {database, serverUrl},
        );

        const post = getByTestId('post_list.post');
        expect(post.props.highlight).toBe(true);
    });

    it('renders thread overview in thread screen', () => {
        const props = {
            ...baseProps,
            location: Screens.THREAD,
            rootId: 'root-post-id',
        };
        const {getByTestId} = renderWithEverything(
            <PostList {...props}/>,
            {database, serverUrl},
        );
        expect(getByTestId('post_list.thread_overview')).toBeTruthy();
    });

    it('shows more messages button when specified', () => {
        const props = {
            ...baseProps,
            showMoreMessages: true,
        };
        const {getByTestId} = renderWithEverything(
            <PostList {...props}/>,
            {database},
        );
        expect(getByTestId('post_list.more_messages_button')).toBeTruthy();
    });

    it('handles onEndReached callback', () => {
        const onEndReached = jest.fn();
        const props = {
            ...baseProps,
            onEndReached,
        };
        const {getByTestId} = renderWithEverything(
            <PostList {...props}/>,
            {database, serverUrl},
        );
        const flatList = getByTestId('post_list.flat_list');

        act(() => {
            flatList.props.onEndReached();
        });

        expect(onEndReached).toHaveBeenCalled();
    });

    it('handles onViewableItemsChanged callback', async () => {
        const emitSpy = jest.spyOn(DeviceEventEmitter, 'emit');
        const {getByTestId} = renderWithEverything(
            <PostList {...baseProps}/>,
            {database, serverUrl},
        );
        const flatList = getByTestId('post_list.flat_list');

        const mockViewableItems = [{
            item: {type: 'post', value: {currentPost: mockPosts[0]}},
            isViewable: true,
        }];

        act(() => {
            flatList.props.onViewableItemsChanged({viewableItems: mockViewableItems});
        });

        // Verify the DeviceEventEmitter.emit was called with correct params
        expect(emitSpy).toHaveBeenCalledWith(
            Events.ITEM_IN_VIEWPORT,
            {[`${Screens.CHANNEL}-${mockPosts[0].id}`]: true},
        );
    });

    it('handles scroll to index failure', async () => {
        const posts = Array.from({length: 10}, (_, i) =>
            mockPostModel({id: `post-${i}`, createAt: Date.now() + i}),
        );
        const props = {
            ...baseProps,
            posts,
            highlightedId: 'post-5',
        };

        const mockScrollToIndex = jest.fn();
        const {getByTestId} = renderWithEverything(
            <PostList {...props}/>,
            {database, serverUrl},
        );
        const flatList = getByTestId('post_list.flat_list');
        flatList.props.scrollToIndex = mockScrollToIndex;

        act(() => {
            flatList.props.onScrollToIndexFailed({
                index: 5,
                highestMeasuredFrameIndex: 3,
                averageItemLength: 100,
            });
        });

        // When highlightedId is present, scrollToIndex should not be called
        expect(mockScrollToIndex).not.toHaveBeenCalled();
    });

    it('scrolls to the highlighted post once a slow first batch is ready', () => {
        jest.useFakeTimers();
        mockBatch.ready = false;
        try {
            const posts = Array.from({length: 10}, (_, i) => mockPostModel({id: `post-${i}`, createAt: 1000 - i}));
            const props = {...baseProps, posts, highlightedId: 'post-5', location: Screens.PERMALINK};
            const view = renderWithEverything(<PostList {...props}/>, {database, serverUrl});
            act(() => {
                jest.advanceTimersByTime(1000);
            });

            mockBatch.ready = true;
            view.rerender(<PostList {...props}/>);
            const scrollToIndex = jest.spyOn(baseProps.listRef!.current!, 'scrollToIndex').mockImplementation(() => undefined);
            act(() => {
                jest.advanceTimersByTime(400);
            });

            expect(scrollToIndex).toHaveBeenCalledTimes(1);
            expect(scrollToIndex).toHaveBeenCalledWith(expect.objectContaining({index: 5, viewPosition: 0.5}));
        } finally {
            mockBatch.ready = true;
            jest.useRealTimers();
        }
    });

    it('moves near an unmeasured highlighted post and retries, at most three times', () => {
        jest.useFakeTimers();
        try {
            const posts = Array.from({length: 10}, (_, i) => mockPostModel({id: `post-${i}`, createAt: 1000 - i}));
            const {getByTestId} = renderWithEverything(<PostList {...baseProps} posts={posts} highlightedId='post-5'/>, {database, serverUrl});
            const list = baseProps.listRef!.current!;
            const scrollToOffset = jest.spyOn(list, 'scrollToOffset').mockImplementation(() => undefined);
            const scrollToIndex = jest.spyOn(list, 'scrollToIndex').mockImplementation(() => undefined);
            act(() => {
                jest.advanceTimersByTime(400);
            });
            scrollToIndex.mockClear();

            const flatList = getByTestId('post_list.flat_list');
            for (let i = 0; i < 5; i++) {
                act(() => {
                    flatList.props.onScrollToIndexFailed({index: 5, highestMeasuredFrameIndex: 3, averageItemLength: 100});
                    jest.advanceTimersByTime(200);
                });
            }

            expect(scrollToOffset).toHaveBeenCalledTimes(3);
            expect(scrollToOffset).toHaveBeenCalledWith({offset: 500, animated: false});
            expect(scrollToIndex).toHaveBeenCalledTimes(3);
            expect(scrollToIndex).toHaveBeenLastCalledWith(expect.objectContaining({index: 5, viewPosition: 0.5}));
        } finally {
            jest.useRealTimers();
        }
    });

    it('renders different post types correctly', async () => {
        const posts = [
            mockPostModel({type: 'system_join_channel'}),
            mockPostModel({type: 'system_leave_channel'}),
        ];
        const props = {
            ...baseProps,
            posts,
            shouldShowJoinLeaveMessages: true,
        };

        const {getByTestId} = renderWithEverything(
            <PostList {...props}/>,
            {database, serverUrl},
        );

        expect(getByTestId('post_list.combined_user_activity')).toBeTruthy();
    });

    it('handles scroll events and not show scroll-to-end button', () => {
        const posts = Array.from({length: 5}, (_, i) =>
            mockPostModel({id: `post-${i}`, createAt: Date.now() + i}),
        );

        const {getByTestId} = renderWithEverything(
            <PostList
                {...baseProps}
                posts={posts}
            />,
            {database, serverUrl},
        );

        const flatList = getByTestId('post_list.flat_list');

        act(() => {
            flatList.props.onScroll({
                nativeEvent: {
                    contentOffset: {y: 0},
                    ...unrelatedNativeEventsAttributes,
                },
            });
        });

        const scrollToEndView = getByTestId('scroll-to-end-view');
        expect(scrollToEndView.props).toHaveProperty('showScrollToEndBtn', false);
        expect(scrollToEndView.props).toHaveProperty('isNewMessage', false);
    });

    it('handles scroll events and updates scroll to end button visibility with new message', () => {
        const posts = Array.from({length: 5}, (_, i) =>
            mockPostModel({id: `post-${i}`, createAt: Date.now() + i}),
        );

        const {getByTestId, rerender} = renderWithEverything(
            <PostList
                {...baseProps}
                posts={posts}
            />,
            {database, serverUrl},
        );

        // a new post added
        const newPosts = [mockPostModel({createAt: Date.now() + 200}), ...posts];

        rerender(
            <PostList
                {...baseProps}
                posts={newPosts}
            />);

        const flatList = getByTestId('post_list.flat_list');

        // which causes the content offset to shift
        act(() => {
            flatList.props.onMomentumScrollEnd({
                nativeEvent: {
                    contentOffset: {y: 200},
                    ...unrelatedNativeEventsAttributes,
                },
            });
        });
        const scrollToEndView = getByTestId('scroll-to-end-view');
        expect(scrollToEndView.props).toHaveProperty('showScrollToEndBtn', true);
        expect(scrollToEndView.props).toHaveProperty('isNewMessage', true);

        // if user post an image, scroll to bottom being called to push offset to 0, which causes the "New Messages" message to disappear
        act(() => {
            flatList.props.onMomentumScrollEnd({
                nativeEvent: {
                    contentOffset: {y: 0},
                    ...unrelatedNativeEventsAttributes,
                },
            });
        });
        expect(scrollToEndView.props).toHaveProperty('showScrollToEndBtn', false);
        expect(scrollToEndView.props).toHaveProperty('isNewMessage', false);
    });

    it('disables pull to refresh when specified', async () => {
        const props = {
            ...baseProps,
            disablePullToRefresh: true,
        };
        const {getByTestId} = renderWithEverything(
            <PostList {...props}/>,
            {database, serverUrl},
        );
        const flatList = getByTestId('post_list.flat_list');

        await act(async () => {
            flatList.props.onRefresh();
        });

        expect(fetchPostsSpy).not.toHaveBeenCalled();
    });
});
