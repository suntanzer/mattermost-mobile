// Copyright (c) 2015-present Mattermost, Inc. All Rights Reserved.
// See LICENSE.txt for license information.

import {FlatList} from '@stream-io/flat-list-mvcp';
import React, {type ReactElement, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState} from 'react';
import {DeviceEventEmitter, type GestureResponderEvent, type ListRenderItemInfo, Platform, type StyleProp, StyleSheet, type ViewStyle, type NativeSyntheticEvent, type NativeScrollEvent} from 'react-native';
import {useKeyboardState} from 'react-native-keyboard-controller';
import Animated, {runOnJS, useAnimatedProps, useAnimatedReaction, useSharedValue, type AnimatedStyle} from 'react-native-reanimated';

import {removePost} from '@actions/local/post';
import {fetchPosts, fetchPostThread} from '@actions/remote/post';
import Loading from '@components/loading';
import CombinedUserActivity from '@components/post_list/combined_user_activity';
import DateSeparator from '@components/post_list/date_separator';
import NewMessagesLine from '@components/post_list/new_message_line';
import Post from '@components/post_list/post';
import ThreadOverview from '@components/post_list/thread_overview';
import {Events, Screens} from '@constants';
import {CHANNEL_CONTENT_READY_NATIVE_ID} from '@constants/navigation';
import {PostTypes} from '@constants/post';
import {useKeyboardAnimationContext} from '@context/keyboard_animation';
import {useServerUrl} from '@context/server';
import {useTheme} from '@context/theme';
import {DEFAULT_INPUT_ACCESSORY_HEIGHT} from '@hooks/useInputAccessoryView';
import {markConversationOpen, noteConversationOpen, noteListScroll, type PerfDiagKind} from '@utils/perf_diag';
import {getDateForDateLine, preparePostList} from '@utils/post_list';

import {INITIAL_BATCH_TO_RENDER, POST_LIST_LOADING_DELAY, SCROLL_POSITION_CONFIG, VIEWABILITY_CONFIG} from './config';
import MoreMessages from './more_messages';
import {PostObservationCacheContext} from './post/observation_cache';
import ScrollToEndView from './scroll_to_end_view';
import {useInitialPostBatch} from './use_initial_post_batch';
import {usePinToNewest} from './use_pin_to_newest';

import type {PostListItem, PostListOtherItem, ViewableItemsChanged, ViewableItemsChangedListenerEvent} from '@typings/components/post_list';
import type PostModel from '@typings/database/models/servers/post';
import type {AvailableScreens} from '@typings/screens/navigation';

type Props = {
    appsEnabled: boolean;
    channelId: string;
    contentContainerStyle?: StyleProp<AnimatedStyle<ViewStyle>>;
    currentTimezone: string | null;
    currentUserId: string;
    currentUsername: string;
    customEmojiNames: string[];
    disablePullToRefresh?: boolean;
    highlightedId?: PostModel['id'];
    highlightPinnedOrSaved?: boolean;
    isCRTEnabled?: boolean;
    isPostAcknowledgementEnabled?: boolean;
    lastViewedAt: number;
    location: AvailableScreens;
    onEndReached?: () => void;
    posts: PostModel[];
    rootId?: string;
    shouldRenderReplyButton?: boolean;
    shouldShowJoinLeaveMessages: boolean;
    showMoreMessages?: boolean;
    showNewMessageLine?: boolean;
    footer?: ReactElement;
    header?: ReactElement;
    testID: string;
    currentCallBarVisible?: boolean;
    savedPostIds: Set<string>;
    isChannelAutotranslated: boolean;
    listRef?: React.RefObject<FlatList<string | PostModel>>;
    onTouchMove?: (event: GestureResponderEvent) => void;
    onTouchEnd?: () => void;
}

type onScrollEndIndexListenerEvent = (endIndex: number) => void;

type ScrollIndexFailed = {
    index: number;
    highestMeasuredFrameIndex: number;
    averageItemLength: number;
};

// Use the patched position owner at runtime, not just its ref type. Reanimated's
// built-in FlatList would bypass the Android single-owner/no-jump fix.
const AnimatedPostList = Animated.createAnimatedComponent(FlatList) as unknown as typeof Animated.FlatList;

const CONTENT_OFFSET_THRESHOLD = 160;
const HIGHLIGHT_SCROLL_DELAY = 300;
const HIGHLIGHT_SCROLL_RETRIES = 3;
const SCROLL_EVENT_THROTTLE = Platform.select({android: 17, default: 60});

const keyExtractor = (item: PostListItem | PostListOtherItem) => (item.type === 'post' ? item.value.currentPost.id : item.value);

const styles = StyleSheet.create({
    flex: {
        flex: 1,
    },
    container: {
        flex: 1,
    },
});

const PostList = ({
    appsEnabled,
    channelId,
    contentContainerStyle,
    currentTimezone,
    currentUserId,
    currentUsername,
    customEmojiNames,
    disablePullToRefresh,
    footer,
    header,
    highlightedId,
    highlightPinnedOrSaved = true,
    isCRTEnabled,
    isPostAcknowledgementEnabled,
    lastViewedAt,
    location,
    onEndReached,
    posts,
    rootId,
    shouldRenderReplyButton = true,
    shouldShowJoinLeaveMessages,
    showMoreMessages,
    showNewMessageLine = true,
    testID,
    savedPostIds,
    isChannelAutotranslated,
    listRef,
    onTouchMove,
    onTouchEnd,
}: Props) => {
    const firstIdInPosts = posts[0]?.id;

    const {
        keyboardTranslateY: keyboardHeightValue,
        bottomInset: contentInset,
        onScroll: onScrollProp,
        postInputContainerHeight,
        keyboardHeight,
        isKeyboardFullyOpen,
        isKeyboardFullyClosed,
        inputAccessoryViewAnimatedHeight,
        isInputAccessoryViewMode,
        scrollPosition,
    } = useKeyboardAnimationContext();

    const onScrollEndIndexListener = useRef<onScrollEndIndexListenerEvent>();
    const onViewableItemsChangedListener = useRef<ViewableItemsChangedListenerEvent>();
    const scrolledToHighlighted = useRef(false);
    const highlightRetries = useRef(0);
    const [refreshing, setRefreshing] = useState(false);
    const [showScrollToEndBtn, setShowScrollToEndBtn] = useState(false);
    const [lastPostId, setLastPostId] = useState<string | undefined>(firstIdInPosts);
    const [progressViewOffset, setProgressViewOffset] = useState(postInputContainerHeight);
    const [emojiPickerPadding, setEmojiPickerPadding] = useState(0);
    const theme = useTheme();
    const serverUrl = useServerUrl();
    const {isVisible: isKeyboardVisible} = useKeyboardState();

    // Update progressViewOffset to position RefreshControl correctly when keyboard-aware props are applied.
    // Only update when keyboard state changes (fully open ↔ fully closed) to prevent flickering during animation.
    const prevIsFullyOpen = useSharedValue(false);
    const prevIsFullyClosed = useSharedValue(true);
    useAnimatedReaction(
        () => ({
            isFullyOpen: isKeyboardFullyOpen.value,
            isFullyClosed: isKeyboardFullyClosed.value,
            keyboardTranslateY: keyboardHeightValue.value,
        }),
        ({isFullyOpen, isFullyClosed, keyboardTranslateY}) => {
            // Only update when state actually changes (transition detected)
            const stateChanged = (prevIsFullyClosed.value !== isFullyClosed) || (prevIsFullyOpen.value !== isFullyOpen);

            if (stateChanged && (isFullyOpen || isFullyClosed)) {
                const offset = postInputContainerHeight + keyboardTranslateY;
                runOnJS(setProgressViewOffset)(offset);
            }
            prevIsFullyOpen.value = isFullyOpen;
            prevIsFullyClosed.value = isFullyClosed;
        },
        [postInputContainerHeight],
    );

    const orderedPosts = useMemo(() => {
        return preparePostList(posts, lastViewedAt, showNewMessageLine, currentUserId, currentUsername, shouldShowJoinLeaveMessages, currentTimezone, location === Screens.THREAD, savedPostIds);
    }, [posts, lastViewedAt, showNewMessageLine, currentUserId, currentUsername, shouldShowJoinLeaveMessages, currentTimezone, location, savedPostIds]);

    // The newest Android channel/thread row ends the conversation-open diagnostics.
    const firstChannelPostId = useMemo(() => {
        if (Platform.OS === 'android' && (location === Screens.CHANNEL || location === Screens.THREAD)) {
            const firstPost = orderedPosts.find((item) => item.type === 'post');
            return firstPost?.value.currentPost.id;
        }
        return undefined;
    }, [location, orderedPosts]);

    const {ready: initialBatchReady, cache: initialObservationCache} = useInitialPostBatch(`${channelId}:${rootId || ''}`, orderedPosts, location, isCRTEnabled, rootId || channelId, currentUserId);

    const initialIndex = useMemo(() => {
        return orderedPosts.findIndex((i) => i.type === 'start-of-new-messages');
    }, [orderedPosts]);

    let perfKind: PerfDiagKind | undefined;
    if (location === Screens.CHANNEL) {
        perfKind = 'channel';
    } else if (location === Screens.THREAD) {
        perfKind = 'thread';
    }
    const perfId = location === Screens.THREAD ? rootId : channelId;

    const pinToNewest = usePinToNewest({
        listRef: listRef as React.RefObject<FlatList<unknown>>,
        scrollPosition,
        keyboardHeight,
        inputAccessoryHeight: inputAccessoryViewAnimatedHeight,
        enabled: Boolean(perfKind) && !highlightedId,
        rows: orderedPosts.length,
        diagKind: perfKind,
        diagId: perfId,
    });

    if (perfKind && perfId) {
        markConversationOpen(perfKind, 'list_render', perfId);
    }

    useLayoutEffect(() => {
        if (perfKind && perfId && initialBatchReady) {
            markConversationOpen(perfKind, 'list_commit', perfId);
        }
    }, [initialBatchReady, perfKind, perfId]);

    useEffect(() => {
        if (perfKind && perfId) {
            markConversationOpen(perfKind, initialBatchReady ? 'batch_ready' : 'batch_wait', perfId);
            if (initialBatchReady) {
                noteConversationOpen(perfKind, perfId, 'rows', String(orderedPosts.filter((item) => item.type === 'post').length));
            }
        }

    // The row count is only sampled when the first batch becomes ready.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [initialBatchReady, perfKind, perfId]);

    // Diagnostics only: list size can include the intro or loading footer alone,
    // so the open ends on the first message row layout instead (see Post).
    const {onContentSizeChange: pinOnContentSizeChange, pin: pinList, unpin: unpinList} = pinToNewest;
    const onContentSizeChange = useCallback((_width: number, height: number) => {
        if (perfKind && perfId && height > 0) {
            markConversationOpen(perfKind, 'list_content', perfId);
        }
        pinOnContentSizeChange(height);
    }, [perfKind, perfId, pinOnContentSizeChange]);

    const isNewMessage = lastPostId ? firstIdInPosts !== lastPostId : false;

    const scrollToEnd = useCallback(() => {
        const activeHeight = Math.max(keyboardHeight.value, inputAccessoryViewAnimatedHeight.value);
        const targetOffset = -activeHeight;

        pinList();
        noteListScroll('scroll_to_end');
        listRef?.current?.scrollToOffset({offset: targetOffset, animated: true});

        setShowScrollToEndBtn(false);
    }, [inputAccessoryViewAnimatedHeight, keyboardHeight, listRef, pinList]);

    useEffect(() => {
        const scrollToBottom = (screen: string) => {
            if (screen === location) {
                const scrollToBottomTimer = setTimeout(() => {
                    scrollToEnd();
                    clearTimeout(scrollToBottomTimer);
                }, 400);
            }
        };

        const scrollBottomListener = DeviceEventEmitter.addListener(Events.POST_LIST_SCROLL_TO_BOTTOM, scrollToBottom);

        return () => {
            scrollBottomListener.remove();
        };
    }, [location, scrollToEnd]);

    const onRefresh = useCallback(async () => {
        if (disablePullToRefresh) {
            return;
        }
        setRefreshing(true);
        if (location === Screens.CHANNEL && channelId) {
            await fetchPosts(serverUrl, channelId);
        } else if (location === Screens.THREAD && rootId) {
            const options: FetchPaginatedThreadOptions = {};
            const lastPost = posts[0];
            if (lastPost) {
                options.fromCreateAt = lastPost.createAt;
                options.fromPost = lastPost.id;
                options.direction = 'down';
            }
            await fetchPostThread(serverUrl, rootId, options);
        }
        const removalPromises = posts.
            filter((post) => post.type === PostTypes.EPHEMERAL).
            map((post) => removePost(serverUrl, post));
        await Promise.all(removalPromises);
        setRefreshing(false);
    }, [disablePullToRefresh, location, channelId, rootId, posts, serverUrl]);

    const scrollToIndex = useCallback((index: number, animated = true, applyOffset = true) => {
        if (index < 0 || !listRef?.current) {
            return;
        }

        unpinList('scroll_to_index');
        listRef.current.scrollToIndex({
            animated,
            index,
            viewOffset: applyOffset ? Platform.select({ios: -45, default: 0}) : 0,
            viewPosition: 1, // 0 is at bottom
        });
    }, [listRef, unpinList]);

    const internalOnScroll = useCallback((event: NativeSyntheticEvent<NativeScrollEvent>) => {
        const {y} = event.nativeEvent.contentOffset;
        const isThresholdReached = y > CONTENT_OFFSET_THRESHOLD;

        if (isThresholdReached !== showScrollToEndBtn) {
            setShowScrollToEndBtn(isThresholdReached);
        }

        if (!y && lastPostId !== firstIdInPosts) {
            setLastPostId(firstIdInPosts);
        }
    }, [firstIdInPosts, lastPostId, showScrollToEndBtn]);

    const {onMomentumScrollEnd: pinOnMomentumScrollEnd} = pinToNewest;
    const onMomentumScrollEnd = useCallback((event: NativeSyntheticEvent<NativeScrollEvent>) => {
        pinOnMomentumScrollEnd();
        internalOnScroll(event);
    }, [internalOnScroll, pinOnMomentumScrollEnd]);

    const onScrollToIndexFailed = useCallback((info: ScrollIndexFailed) => {
        const index = Math.min(info.highestMeasuredFrameIndex, info.index);

        if (highlightedId) {
            // The highlighted row is not measured yet: move near it, then retry.
            if (highlightRetries.current < HIGHLIGHT_SCROLL_RETRIES) {
                highlightRetries.current += 1;
                listRef?.current?.scrollToOffset({offset: info.averageItemLength * info.index, animated: false});
                setTimeout(() => {
                    listRef?.current?.scrollToIndex({animated: true, index: info.index, viewOffset: 0, viewPosition: 0.5});
                }, 150);
            }
            return;
        }

        if (!highlightedId) {
            if (onScrollEndIndexListener.current) {
                onScrollEndIndexListener.current(index);
            }
            scrollToIndex(index);
        }
    }, [highlightedId, listRef, scrollToIndex]);

    const onViewableItemsChanged = useCallback(({viewableItems}: ViewableItemsChanged) => {
        if (!viewableItems.length) {
            return;
        }

        const viewableItemsMap = viewableItems.reduce((acc: Record<string, boolean>, {item, isViewable}) => {
            if (isViewable && item.type === 'post') {
                acc[`${location}-${item.value.currentPost.id}`] = true;
            }
            return acc;
        }, {});

        DeviceEventEmitter.emit(Events.ITEM_IN_VIEWPORT, viewableItemsMap);

        if (onViewableItemsChangedListener.current) {
            onViewableItemsChangedListener.current(viewableItems);
        }
    }, [location]);

    const registerScrollEndIndexListener = useCallback((listener: onScrollEndIndexListenerEvent) => {
        onScrollEndIndexListener.current = listener;
        const removeListener = () => {
            onScrollEndIndexListener.current = undefined;
        };

        return removeListener;
    }, []);

    const registerViewableItemsListener = useCallback((listener: ViewableItemsChangedListenerEvent) => {
        onViewableItemsChangedListener.current = listener;
        const removeListener = () => {
            onViewableItemsChangedListener.current = undefined;
        };

        return removeListener;
    }, []);

    const renderItem = useCallback(({item}: ListRenderItemInfo<PostListItem | PostListOtherItem>) => {
        switch (item.type) {
            case 'start-of-new-messages':
                return (
                    <NewMessagesLine
                        key={item.value}
                        theme={theme}
                        testID={`${testID}.new_messages_line`}
                    />
                );
            case 'date':
                return (
                    <DateSeparator
                        key={item.value}
                        date={getDateForDateLine(item.value)}
                        timezone={currentTimezone}
                    />
                );
            case 'thread-overview':
                return (
                    <ThreadOverview
                        key={item.value}
                        rootId={rootId!}
                        testID={`${testID}.thread_overview`}
                    />
                );
            case 'user-activity': {
                const postProps = {
                    currentUsername,
                    postId: item.value,
                    location,
                    style: styles.container,
                    testID: `${testID}.combined_user_activity`,
                    showJoinLeave: shouldShowJoinLeaveMessages,
                    theme,
                };

                return (
                    <CombinedUserActivity
                        {...postProps}
                        key={item.value}
                    />);
            }
            default: {
                const post = item.value.currentPost;
                const {isSaved, nextPost, previousPost} = item.value;
                const skipSaveddHeader = (location === Screens.THREAD && post.id === rootId);
                const postProps = {
                    appsEnabled,
                    customEmojiNames,
                    isCRTEnabled,
                    isPostAcknowledgementEnabled,
                    highlight: highlightedId === post.id,
                    highlightPinnedOrSaved,
                    isSaved,
                    location,
                    nativeID: post.id === firstChannelPostId ? CHANNEL_CONTENT_READY_NATIVE_ID : undefined,
                    nextPost,
                    post,
                    previousPost,
                    rootId,
                    shouldRenderReplyButton,
                    skipSaveddHeader,
                    testID: `${testID}.post`,
                    isChannelAutotranslated,
                };

                return (
                    <Post
                        {...postProps}
                        key={post.id}
                    />
                );
            }
        }
    }, [appsEnabled, currentTimezone, currentUsername, customEmojiNames, firstChannelPostId, highlightPinnedOrSaved, highlightedId, isCRTEnabled, isChannelAutotranslated, isPostAcknowledgementEnabled, location, rootId, shouldRenderReplyButton, shouldShowJoinLeaveMessages, testID, theme]);

    // Scroll to the highlighted post once the list is actually mounted (it renders a
    // loader until the first batch is ready) and the post is in the data. Only mark it
    // done after a scroll was issued, so a slow first batch does not lose the jump.
    useEffect(() => {
        if (!highlightedId || !initialBatchReady || scrolledToHighlighted.current) {
            return undefined;
        }
        const t = setTimeout(() => {
            // eslint-disable-next-line max-nested-callbacks
            const index = orderedPosts.findIndex((p) => p.type === 'post' && p.value.currentPost.id === highlightedId);
            if (index < 0 || !listRef?.current || scrolledToHighlighted.current) {
                return;
            }
            scrolledToHighlighted.current = true;
            noteListScroll('highlight');
            listRef.current.scrollToIndex({
                animated: true,
                index,
                viewOffset: 0,
                viewPosition: 0.5, // 0 is at bottom
            });
        }, HIGHLIGHT_SCROLL_DELAY);

        return () => clearTimeout(t);

    // - listRef and scrolledToHighlighted are refs (stable references)
    // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [orderedPosts, highlightedId, initialBatchReady]);

    // Sync emoji picker padding from SharedValue to React state
    // This ensures the padding updates when SharedValues change
    useAnimatedReaction(
        () => {
            const shouldAddEmojiPickerPadding = Platform.OS === 'android' && !isKeyboardVisible && isInputAccessoryViewMode.value;
            const emojiPickerHeight = shouldAddEmojiPickerPadding ? (inputAccessoryViewAnimatedHeight.value || DEFAULT_INPUT_ACCESSORY_HEIGHT) : 0;
            return emojiPickerHeight;
        },
        (emojiPickerHeight) => {
            runOnJS(setEmojiPickerPadding)(emojiPickerHeight);
        },
        [isKeyboardVisible],
    );

    // Combine contentContainerStyle with padding style
    // Use regular style with state value synced from SharedValues
    const contentContainerStyleWithPadding = useMemo(() => {
        const paddingStyle = {paddingTop: location === Screens.PERMALINK ? 0 : postInputContainerHeight + emojiPickerPadding};
        return contentContainerStyle ? [contentContainerStyle, paddingStyle] : paddingStyle;
    }, [location, postInputContainerHeight, emojiPickerPadding, contentContainerStyle]);

    // contentInset only for dynamic keyboard height
    const animatedProps = useAnimatedProps(
        () => ({
            contentInset: {
                top: contentInset.value, // For inverted FlatList, applies to visual bottom
            },
        }),
        [contentInset],
    );

    if (!initialBatchReady) {
        return (
            <Loading
                containerStyle={styles.flex}
                themeColor='centerChannelColor'
                indicatorDelay={POST_LIST_LOADING_DELAY}
                testID={`${testID}.preparing`}
            />
        );
    }

    return (
        <PostObservationCacheContext.Provider value={initialObservationCache}>
            <AnimatedPostList
                key={`${channelId}:${rootId || ''}`}
                animatedProps={animatedProps}
                automaticallyAdjustContentInsets={false}
                contentInsetAdjustmentBehavior='never'
                contentContainerStyle={contentContainerStyleWithPadding}
                data={orderedPosts}
                keyboardDismissMode='interactive'
                keyboardShouldPersistTaps='handled'
                keyExtractor={keyExtractor}
                initialNumToRender={INITIAL_BATCH_TO_RENDER}
                ListHeaderComponent={header}
                ListFooterComponent={footer}
                maintainVisibleContentPosition={SCROLL_POSITION_CONFIG}
                maxToRenderPerBatch={10}
                windowSize={Platform.OS === 'android' ? 10 : 21}
                onEndReached={onEndReached}
                onEndReachedThreshold={0.9}
                onScroll={onScrollProp}
                onContentSizeChange={onContentSizeChange}
                onMomentumScrollBegin={pinToNewest.onMomentumScrollBegin}
                onMomentumScrollEnd={onMomentumScrollEnd}
                onScrollBeginDrag={pinToNewest.onScrollBeginDrag}
                onScrollEndDrag={pinToNewest.onScrollEndDrag}
                onScrollToIndexFailed={onScrollToIndexFailed}
                onViewableItemsChanged={onViewableItemsChanged}
                progressViewOffset={progressViewOffset}
                ref={listRef}
                removeClippedSubviews={true}
                renderItem={renderItem}
                scrollEventThrottle={SCROLL_EVENT_THROTTLE}
                style={styles.flex}
                viewabilityConfig={VIEWABILITY_CONFIG}
                testID={`${testID}.flat_list`}
                inverted={true}
                refreshing={refreshing}
                onTouchMove={onTouchMove}
                onTouchEnd={onTouchEnd}
                onRefresh={onRefresh}
            />
            {location !== Screens.PERMALINK &&
            <ScrollToEndView
                onPress={scrollToEnd}
                isNewMessage={isNewMessage}
                showScrollToEndBtn={showScrollToEndBtn}
                location={location}
                testID={'scroll-to-end-view'}
            />
            }
            {showMoreMessages &&
            <MoreMessages
                channelId={channelId}
                isCRTEnabled={isCRTEnabled}
                newMessageLineIndex={initialIndex}
                posts={orderedPosts}
                registerScrollEndIndexListener={registerScrollEndIndexListener}
                registerViewableItemsListener={registerViewableItemsListener}
                rootId={rootId}
                scrollToIndex={scrollToIndex}
                theme={theme}
                testID={`${testID}.more_messages_button`}
            />
            }
        </PostObservationCacheContext.Provider>
    );
};

export default PostList;
