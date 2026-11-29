// Copyright (c) 2015-present Mattermost, Inc. All Rights Reserved.
// See LICENSE.txt for license information.

import {act} from '@testing-library/react-native';
import React, {createRef, type ComponentProps} from 'react';
import {type FlatList, Platform, Text} from 'react-native';
import {firstValueFrom, Subject} from 'rxjs';

import Loading from '@components/loading';
import {ActionType, Screens} from '@constants';
import {CHANNEL_CONTENT_READY_NATIVE_ID} from '@constants/navigation';
import {observeIsCRTEnabled} from '@queries/servers/thread';
import {renderWithEverything, renderWithIntlAndTheme, waitFor} from '@test/intl-test-helper';
import TestHelper from '@test/test_helper';

import {POST_LIST_LOADING_DELAY} from './config';
import {getWarmConversation, warmConversation} from './conversation_warmup';
import {type PostTextData} from './post/body/message/observables';
import * as PostObservables from './post/observables';
import PostList from './post_list';
import {useInitialPostBatch} from './use_initial_post_batch';

import type PostModel from '@typings/database/models/servers/post';

const mockRenderedPosts = jest.fn();
const mockFirstPaint = jest.fn();

jest.mock('@stream-io/flat-list-mvcp', () => {
    const react = jest.requireActual('react');
    const {FlatList: NativeFlatList} = jest.requireActual('react-native');
    return {
        FlatList: react.forwardRef((props: object, ref: React.Ref<FlatList<unknown>>) => {
            react.useLayoutEffect(() => mockFirstPaint(mockRenderedPosts.mock.calls.map(([id]) => id)), []);
            return react.createElement(NativeFlatList, {...props, ref});
        }),
    };
});
jest.mock('./post/post', () => {
    const react = jest.requireActual('react');
    const {Text: NativeText} = jest.requireActual('react-native');
    return ({post, nativeID}: {post: PostModel; nativeID?: string}) => {
        mockRenderedPosts(post.id);
        return react.createElement(NativeText, {testID: `message.${post.id}`, nativeID}, post.message);
    };
});
jest.mock('./thread_overview', () => 'ThreadOverview');
jest.mock('./scroll_to_end_view', () => 'ScrollToEndView');
jest.mock('./more_messages', () => 'MoreMessages');

const textData: PostTextData = {
    currentUser: undefined,
    isHighlightWithoutNotificationLicensed: false,
    markdownOptions: {enableLatex: false, enableInlineLatex: false, maxNodes: 0, minimumHashtagLength: 0},
};

it('presents dates, intro and all initial messages together, reusing prepared observers during live refresh', async () => {
    const {database} = await TestHelper.setupServerDatabase();
    const pending = new Subject<PostTextData>();
    const getObservables = PostObservables.getPostObservables;
    const observe = jest.spyOn(PostObservables, 'getPostObservables').mockImplementation((props) => {
        const observables = getObservables(props);
        return props.post.id === 'delayed' ? {...observables, textData: pending} : observables;
    });
    const post = (id: string, createAt: number) => TestHelper.fakePostModel({
        id, createAt, userId: TestHelper.basicUser!.id, channelId: TestHelper.basicChannel!.id, message: `Cached ${id}`,
    });
    const posts = [post('delayed', 1600100000000), post('ready', 1600000000000)];
    const props: ComponentProps<typeof PostList> = {
        appsEnabled: false,
        channelId: TestHelper.basicChannel!.id,
        currentTimezone: 'UTC',
        currentUserId: TestHelper.basicUser!.id,
        currentUsername: TestHelper.basicUser!.username,
        customEmojiNames: [],
        lastViewedAt: 0,
        location: Screens.CHANNEL,
        isCRTEnabled: true,
        posts,
        savedPostIds: new Set(),
        testID: 'history',
        shouldShowJoinLeaveMessages: false,
        isChannelAutotranslated: false,
        listRef: createRef<FlatList<string | PostModel>>(),
        footer: <Text>{'Channel introduction'}</Text>,
    };
    const previousOS = Platform.OS;
    Platform.OS = 'android';
    try {
        const screen = renderWithEverything(<PostList {...props}/>, {database});
        expect(screen.queryByTestId('history.preparing.indicator')).toBeNull();
        await waitFor(() => expect(observe).toHaveBeenCalledTimes(2));
        expect(screen.queryByTestId('history.flat_list')).toBeNull();
        expect(screen.queryByText('Channel introduction')).toBeNull();
        expect(screen.queryByText('Cached ready')).toBeNull();
        act(() => pending.next(textData));
        await waitFor(() => expect(screen.getByText('Cached delayed')).toBeTruthy());
        expect(screen.getByText('Cached ready')).toBeTruthy();
        expect(screen.getByText('Cached delayed').props.nativeID).toBe(CHANNEL_CONTENT_READY_NATIVE_ID);
        expect(screen.getByText('Cached ready').props.nativeID).toBeUndefined();
        expect(mockFirstPaint.mock.calls[0][0]).toEqual(expect.arrayContaining(['ready', 'delayed']));
        expect(screen.getByText('Channel introduction')).toBeTruthy();
        expect(observe).toHaveBeenCalledTimes(2);
        const list = screen.getByTestId('history.flat_list');
        const cachedRow = screen.getByText('Cached delayed');
        act(() => pending.next({...textData, isHighlightWithoutNotificationLicensed: true}));
        expect(screen.getByText('Cached delayed')).toBe(cachedRow);
        screen.rerender(
            <PostList
                {...props}
                posts={[...posts]}
            />,
        );
        expect(screen.getByTestId('history.flat_list')).toBe(list);
        expect(screen.getByText('Cached delayed')).toBe(cachedRow);
        expect(screen.queryByTestId('history.preparing')).toBeNull();
        screen.unmount();
        expect(pending.observers).toHaveLength(0);
    } finally {
        Platform.OS = previousOS;
        observe.mockRestore();
        pending.complete();
        await TestHelper.tearDown();
    }
});

it('uses already prepared thread rows on the first render and rejects a different message order', async () => {
    const {database, operator} = await TestHelper.setupServerDatabase();
    const channelId = TestHelper.basicChannel!.id;
    const userId = TestHelper.basicUser!.id;
    const root = TestHelper.fakePost({channel_id: channelId, user_id: userId});
    const reply = TestHelper.fakePost({channel_id: channelId, user_id: userId, root_id: root.id, create_at: root.create_at + 1});
    await operator.handlePosts({
        actionType: ActionType.POSTS.RECEIVED_IN_THREAD,
        posts: [root, reply],
        order: [reply.id, root.id],
        prepareRecordsOnly: false,
    });
    const crt = await firstValueFrom(observeIsCRTEnabled(database));
    const setTimer = global.setTimeout;
    let expire: (() => void) | undefined;
    const timer = jest.spyOn(global, 'setTimeout').mockImplementation((callback, delay, ...args) => {
        if (delay === 60_000) {
            expire = () => callback(...args);
            return setTimer(() => undefined, 0);
        }
        return setTimer(callback, delay, ...args);
    });
    try {
        const pending = warmConversation(database, Screens.THREAD, root.id);
        await waitFor(() => expect(getWarmConversation(database, Screens.THREAD, root.id)).toBeDefined());
        await pending;
        const warm = getWarmConversation(database, Screens.THREAD, root.id);
        expect(warm?.posts?.map((post) => post.id)).toEqual([reply.id]);

        const cachedRoot = warm!.root!;
        const cachedReply = warm!.posts![0];
        const Batch = ({reverse = false}: {reverse?: boolean}) => {
            const [first, second] = reverse ? [cachedRoot, cachedReply] : [cachedReply, cachedRoot];
            const {cache, ready} = useInitialPostBatch(reverse ? 'reverse' : 'open', [
                {type: 'post', value: {currentPost: first, previousPost: reverse ? second : undefined}},
                {type: 'post', value: {currentPost: second, nextPost: first}},
            ], Screens.THREAD, crt, root.id, userId);
            return <Text>{ready && cache === warm!.batch.cache ? 'used warm rows' : 'used live rows'}</Text>;
        };
        const screen = renderWithEverything(<Batch/>, {database});
        expect(screen.getByText('used warm rows')).toBeTruthy();
        screen.rerender(<Batch reverse={true}/>);
        expect(screen.getByText('used live rows')).toBeTruthy();
        screen.unmount();
        expire?.();
        expect(getWarmConversation(database, Screens.THREAD, root.id)).toBeUndefined();
    } finally {
        expire?.();
        timer.mockRestore();
        await TestHelper.tearDown();
    }
});

it('shows progress only when message preparation lasts past the loading delay', () => {
    jest.useFakeTimers();
    try {
        const screen = renderWithIntlAndTheme(
            <Loading
                indicatorDelay={POST_LIST_LOADING_DELAY}
                testID='history.preparing'
            />,
        );
        act(() => jest.advanceTimersByTime(POST_LIST_LOADING_DELAY - 1));
        expect(screen.queryByTestId('history.preparing.indicator')).toBeNull();
        act(() => jest.advanceTimersByTime(1));
        expect(screen.getByTestId('history.preparing.indicator')).toBeTruthy();
        screen.unmount();
    } finally {
        jest.useRealTimers();
    }
});

it('ignores a pending batch replaced by newer data or another conversation, and leaves true empty channels usable', async () => {
    const {database} = await TestHelper.setupServerDatabase();
    const pendingA = new Subject<PostTextData>();
    const pendingB = new Subject<PostTextData>();
    const pendingC = new Subject<PostTextData>();
    const streams = new Map([['a', pendingA], ['b', pendingB], ['c', pendingC]]);
    const getObservables = PostObservables.getPostObservables;
    const observe = jest.spyOn(PostObservables, 'getPostObservables').mockImplementation((props) => ({
        ...getObservables(props),
        textData: streams.get(props.post.id)!,
    }));
    const post = (id: string) => TestHelper.fakePostModel({id, channelId: TestHelper.basicChannel!.id, userId: TestHelper.basicUser!.id});
    const a = post('a');
    const b = post('b');
    const c = post('c');
    const Batch = ({id, value}: {id: string; value?: PostModel}) => {
        const {ready} = useInitialPostBatch(id, value ? [{type: 'post', value: {currentPost: value}}] : [], Screens.THREAD, true);
        return <Text testID='batch-state'>{ready ? 'ready' : 'pending'}</Text>;
    };
    try {
        const screen = renderWithEverything(
            <Batch
                id='same-thread'
                value={a}
            />,
            {database},
        );
        await waitFor(() => expect(pendingA.observers).toHaveLength(1));
        expect(screen.getByTestId('batch-state').props.children).toBe('pending');

        // Background sync changes the first batch before it has been presented.
        screen.rerender(
            <Batch
                id='same-thread'
                value={b}
            />,
        );
        await waitFor(() => expect(pendingB.observers).toHaveLength(1));
        expect(pendingA.observers).toHaveLength(0);
        act(() => pendingA.next(textData));
        expect(screen.getByTestId('batch-state').props.children).toBe('pending');
        screen.rerender(
            <Batch
                id='different-thread'
                value={c}
            />,
        );
        await waitFor(() => expect(pendingC.observers).toHaveLength(1));
        expect(pendingB.observers).toHaveLength(0);
        act(() => pendingB.next(textData));
        expect(screen.getByTestId('batch-state').props.children).toBe('pending');
        act(() => pendingC.next(textData));
        await waitFor(() => expect(screen.getByTestId('batch-state').props.children).toBe('ready'));
        screen.rerender(<Batch id='empty-channel'/>);
        expect(screen.getByTestId('batch-state').props.children).toBe('ready');
        expect(pendingC.observers).toHaveLength(0);
        screen.unmount();
    } finally {
        observe.mockRestore();
        streams.forEach((stream) => stream.complete());
        await TestHelper.tearDown();
    }
});
