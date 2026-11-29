// Copyright (c) 2015-present Mattermost, Inc. All Rights Reserved.
// See LICENSE.txt for license information.

// Threads of one topic, newest activity first, as Threads-list rows. Root posts
// missing on this device are fetched in batches so every row can render.

import React, {useCallback, useEffect, useMemo, useState} from 'react';
import {useIntl} from 'react-intl';
import {FlatList, type ListRenderItemInfo, RefreshControl, StyleSheet, Text, View} from 'react-native';

import {fetchPostsByIds} from '@actions/remote/post';
import ThreadCard from '@components/thread_card';
import {Screens} from '@constants';
import {useTheme} from '@context/theme';
import {changeOpacity} from '@utils/theme';
import {refreshTopics, type TopicThread} from '@utils/topics';
import {typography} from '@utils/typography';

const BATCH = 100;

type Props = {
    serverUrl: string;
    threads: TopicThread[];
    teammateNameDisplay: string;
};

const styles = StyleSheet.create({
    list: {flexGrow: 1},
    empty: {padding: 24, alignItems: 'center'},
});

export async function fetchMissingRoots(serverUrl: string, ids: string[]) {
    for (let i = 0; i < ids.length; i += BATCH) {
        // eslint-disable-next-line no-await-in-loop
        await fetchPostsByIds(serverUrl, ids.slice(i, i + BATCH));
    }
}

export default function TopicThreadsList({serverUrl, threads, teammateNameDisplay}: Props) {
    const intl = useIntl();
    const theme = useTheme();
    const [refreshing, setRefreshing] = useState(false);
    const ids = useMemo(() => threads.map((t) => t.thread_id), [threads]);
    const idsKey = ids.join(',');

    useEffect(() => {
        if (ids.length) {
            fetchMissingRoots(serverUrl, ids);
        }

        // ids is derived from idsKey
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [serverUrl, idsKey]);

    const onRefresh = useCallback(async () => {
        setRefreshing(true);
        await refreshTopics(serverUrl, true);
        setRefreshing(false);
    }, [serverUrl]);

    const renderItem = useCallback(({item}: ListRenderItemInfo<TopicThread>) => (
        <ThreadCard
            threadId={item.thread_id}
            location={Screens.GLOBAL_THREADS}
            teammateNameDisplay={teammateNameDisplay}
            testID='global_threads.topic.threads'
            fallbackReplyCount={item.reply_count}
            fallbackLastReplyAt={item.last_reply_at}
        />
    ), [teammateNameDisplay]);

    return (
        <FlatList
            data={threads}
            renderItem={renderItem}
            keyExtractor={(t) => t.thread_id}
            contentContainerStyle={styles.list}
            refreshControl={
                <RefreshControl
                    refreshing={refreshing}
                    onRefresh={onRefresh}
                />
            }
            ListEmptyComponent={
                <View style={styles.empty}>
                    <Text style={{color: changeOpacity(theme.centerChannelColor, 0.64), ...typography('Body', 200)}}>
                        {intl.formatMessage({id: 'global_threads.topic.empty', defaultMessage: 'No threads in this topic yet'})}
                    </Text>
                </View>
            }
            testID='global_threads.topic.threads.flat_list'
        />
    );
}
