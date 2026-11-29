// Copyright (c) 2015-present Mattermost, Inc. All Rights Reserved.
// See LICENSE.txt for license information.

// Channel as thread cards (the default channel view): every root post of the
// channel as a Threads-list row, newest activity first (last reply, or the post
// itself when it has none). Older root posts load at the end of the list; a new
// message from the composer starts a new thread at the top.

import {Q} from '@nozbe/watermelondb';
import {withDatabase, withObservables} from '@nozbe/watermelondb/react';
import React, {useCallback, useMemo, useRef, useState} from 'react';
import {useIntl} from 'react-intl';
import {FlatList, type GestureResponderEvent, type ListRenderItemInfo, RefreshControl, StyleSheet, Text, View} from 'react-native';
import {useSafeAreaInsets} from 'react-native-safe-area-context';
import {combineLatest, of as of$} from 'rxjs';
import {map, switchMap} from 'rxjs/operators';

import {fetchPostsBefore, fetchPostsForChannel} from '@actions/remote/post';
import ThreadCard from '@components/thread_card';
import {Screens} from '@constants';
import {MM_TABLES} from '@constants/database';
import {useKeyboardAnimationContext} from '@context/keyboard_animation';
import {useServerUrl} from '@context/server';
import {useTheme} from '@context/theme';
import {useIsTablet} from '@hooks/device';
import {observeTeammateNameDisplay} from '@queries/servers/user';
import {changeOpacity} from '@utils/theme';
import {typography} from '@utils/typography';

import type {WithDatabaseArgs} from '@typings/database/database';
import type PostModel from '@typings/database/models/servers/post';
import type ThreadModel from '@typings/database/models/servers/thread';

const {SERVER: {POST, THREAD}} = MM_TABLES;
const MAX_CARDS = 500;

export type ChannelCard = {id: string; createAt: number; replyCount: number; lastActivity: number};

// Cards newest activity first; system messages (joins, header changes) are not threads.
export function buildChannelCards(posts: Array<Pick<PostModel, 'id' | 'createAt' | 'type'>>, threads: Array<Pick<ThreadModel, 'id' | 'replyCount' | 'lastReplyAt'>>): ChannelCard[] {
    const byId = new Map(threads.map((t) => [t.id, t]));
    return posts.
        filter((p) => !p.type || !p.type.startsWith('system_')).
        map((p) => {
            const t = byId.get(p.id);
            return {id: p.id, createAt: p.createAt, replyCount: t?.replyCount || 0, lastActivity: Math.max(p.createAt, t?.lastReplyAt || 0)};
        }).
        sort((a, b) => b.lastActivity - a.lastActivity);
}

type Props = {
    channelId: string;
    cards: ChannelCard[];
    teammateNameDisplay: string;
    onTouchMove?: (event: GestureResponderEvent) => void;
    onTouchEnd?: () => void;
};

const styles = StyleSheet.create({
    list: {flexGrow: 1},
    empty: {padding: 24, alignItems: 'center'},
});

export function ChannelCards({channelId, cards, teammateNameDisplay, onTouchMove, onTouchEnd}: Props) {
    const intl = useIntl();
    const theme = useTheme();
    const serverUrl = useServerUrl();
    const listRef = useRef<FlatList<ChannelCard>>(null);
    const [refreshing, setRefreshing] = useState(false);
    const loadingOlder = useRef(false);

    // The channel content starts under the header by the status-bar inset (fine
    // for the inverted message list, whose top is the far end), and the
    // composer floats over the bottom: pad both so the first and last cards show.
    const insets = useSafeAreaInsets();
    const isTablet = useIsTablet();
    const {postInputContainerHeight} = useKeyboardAnimationContext();
    const topPadding = isTablet ? 0 : insets.top;
    const contentStyle = useMemo(() => [styles.list, {paddingTop: topPadding, paddingBottom: postInputContainerHeight}], [topPadding, postInputContainerHeight]);
    const oldestRootId = useMemo(() => cards.reduce((o, c) => (!o || c.createAt < o.createAt ? c : o), undefined as ChannelCard | undefined)?.id, [cards]);

    const onRefresh = useCallback(async () => {
        setRefreshing(true);
        await fetchPostsForChannel(serverUrl, channelId);
        setRefreshing(false);
    }, [serverUrl, channelId]);

    const onEndReached = useCallback(async () => {
        if (loadingOlder.current || !oldestRootId) {
            return;
        }
        loadingOlder.current = true;
        await fetchPostsBefore(serverUrl, channelId, oldestRootId);
        loadingOlder.current = false;
    }, [serverUrl, channelId, oldestRootId]);

    const renderItem = useCallback(({item}: ListRenderItemInfo<ChannelCard>) => (
        <ThreadCard
            threadId={item.id}
            location={Screens.CHANNEL}
            teammateNameDisplay={teammateNameDisplay}
            testID='channel.cards'
            fallbackReplyCount={item.replyCount}
            fallbackLastReplyAt={item.lastActivity}
        />
    ), [teammateNameDisplay]);

    return (
        <FlatList
            ref={listRef}
            data={cards}
            renderItem={renderItem}
            keyExtractor={(c) => c.id}
            contentContainerStyle={contentStyle}
            onEndReached={onEndReached}
            onEndReachedThreshold={0.5}
            onTouchMove={onTouchMove}
            onTouchEnd={onTouchEnd}
            keyboardShouldPersistTaps='handled'
            refreshControl={
                <RefreshControl
                    refreshing={refreshing}
                    onRefresh={onRefresh}
                    progressViewOffset={topPadding}
                />
            }
            ListEmptyComponent={
                <View style={styles.empty}>
                    <Text style={{color: changeOpacity(theme.centerChannelColor, 0.64), ...typography('Body', 200)}}>
                        {intl.formatMessage({id: 'channel.cards.empty', defaultMessage: 'No threads in this channel yet'})}
                    </Text>
                </View>
            }
            testID='channel.cards.flat_list'
        />
    );
}

function observeThreadsOf(database: WithDatabaseArgs['database'], rows: PostModel[]) {
    if (!rows.length) {
        return of$([] as ThreadModel[]);
    }
    const ids = rows.map((r) => r.id);
    return database.get<ThreadModel>(THREAD).query(Q.where('id', Q.oneOf(ids))).observeWithColumns(['last_reply_at', 'reply_count']);
}

const enhanced = withObservables(['channelId'], ({database, channelId}: WithDatabaseArgs & {channelId: string}) => {
    const posts = database.get<PostModel>(POST).query(
        Q.where('channel_id', channelId),
        Q.where('root_id', ''),
        Q.where('delete_at', 0),
        Q.sortBy('create_at', Q.desc),
        Q.take(MAX_CARDS),
    ).observeWithColumns(['update_at']);
    const threads = posts.pipe(switchMap((rows) => observeThreadsOf(database, rows)));
    return {
        cards: combineLatest([posts, threads]).pipe(map(([p, t]) => buildChannelCards(p, t))),
        teammateNameDisplay: observeTeammateNameDisplay(database),
    };
});

export default withDatabase(enhanced(ChannelCards));
