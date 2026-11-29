// Copyright (c) 2015-present Mattermost, Inc. All Rights Reserved.
// See LICENSE.txt for license information.

// "主题" section at the top of the channel list: the top-level thread topics
// from the thread-topic plugin with thread counts (bold when a topic has unread
// threads). Tapping one opens the Threads screen filtered to that topic.

import {Q} from '@nozbe/watermelondb';
import {withDatabase, withObservables} from '@nozbe/watermelondb/react';
import React, {useCallback, useEffect, useState} from 'react';
import {useIntl} from 'react-intl';
import {AppState, Text, TouchableOpacity, View} from 'react-native';
import {map} from 'rxjs/operators';

import {switchToGlobalThreads} from '@actions/local/thread';
import {ROW_HEIGHT} from '@components/channel_item/channel_item';
import CompassIcon from '@components/compass_icon';
import {MM_TABLES} from '@constants/database';
import {useServerUrl} from '@context/server';
import {useTheme} from '@context/theme';
import {changeOpacity, makeStyleSheetFromTheme} from '@utils/theme';
import {getActiveTopic, getTopicData, refreshTopics, setActiveTopic, subscribeActiveTopic, subscribeTopics, summarizeTopics, type TopicSummary} from '@utils/topics';
import {typography} from '@utils/typography';

import type {WithDatabaseArgs} from '@typings/database/database';
import type ThreadModel from '@typings/database/models/servers/thread';

const {SERVER: {THREAD}} = MM_TABLES;
let collapsedForSession = false;
const idsOf = (rows: ThreadModel[]) => rows.map((r) => r.id);

const getStyleSheet = makeStyleSheetFromTheme((theme: Theme) => ({
    header: {
        paddingVertical: 8,
        marginTop: 12,
        paddingLeft: 2,
        marginLeft: 16,
        flexDirection: 'row',
        alignItems: 'flex-start',
    },
    heading: {
        color: changeOpacity(theme.sidebarText, 0.64),
        textTransform: 'uppercase',
        ...typography('Heading', 75),
    },
    chevron: {
        marginTop: -2,
        marginRight: 2,
        color: changeOpacity(theme.sidebarText, 0.64),
    },
    row: {
        height: ROW_HEIGHT,
        flexDirection: 'row',
        alignItems: 'center',
        paddingLeft: 20,
        paddingRight: 20,
    },
    rowActive: {
        backgroundColor: changeOpacity(theme.sidebarTextActiveColor, 0.1),
        borderLeftColor: theme.sidebarTextActiveBorder,
        borderLeftWidth: 5,
        paddingLeft: 15,
    },
    icon: {
        marginRight: 12,
        color: changeOpacity(theme.sidebarText, 0.64),
    },
    name: {
        flex: 1,
        color: changeOpacity(theme.sidebarText, 0.72),
        ...typography('Body', 200, 'Regular'),
    },
    unread: {
        color: theme.sidebarUnreadText,
        ...typography('Body', 200, 'SemiBold'),
    },
    count: {
        color: changeOpacity(theme.sidebarText, 0.48),
        ...typography('Body', 75, 'Regular'),
    },
}));

type Props = {
    unreadIds: string[];
};

export function TopicsSection({unreadIds}: Props) {
    const intl = useIntl();
    const theme = useTheme();
    const styles = getStyleSheet(theme);
    const serverUrl = useServerUrl();
    const [, setTick] = useState(0);
    const [collapsed, setCollapsed] = useState(collapsedForSession);

    useEffect(() => {
        const bump = () => setTick((n) => n + 1);
        const a = subscribeTopics((url) => url === serverUrl && bump());
        const b = subscribeActiveTopic(bump);
        refreshTopics(serverUrl);
        const appState = AppState.addEventListener('change', (s) => s === 'active' && refreshTopics(serverUrl));
        return () => {
            a();
            b();
            appState.remove();
        };
    }, [serverUrl]);

    const open = useCallback((name: string) => {
        setActiveTopic({serverUrl, top: name, sub: ''});
        switchToGlobalThreads(serverUrl);
    }, [serverUrl]);

    const toggle = useCallback(() => {
        collapsedForSession = !collapsed;
        setCollapsed(!collapsed);
    }, [collapsed]);

    const data = getTopicData(serverUrl);
    if (!data.loaded || !data.tree.length) {
        return null;
    }
    const active = getActiveTopic();
    const summaries = summarizeTopics(data.tree, data.assignments, new Set(unreadIds));
    const visible = collapsed ? summaries.filter((s) => s.unread > 0 || (active?.serverUrl === serverUrl && active.top === s.name)) : summaries;

    return (
        <View testID='channel_list.topics'>
            <TouchableOpacity
                onPress={toggle}
                style={styles.header}
                testID='channel_list.topics.header'
            >
                <CompassIcon
                    name={collapsed ? 'chevron-right' : 'chevron-down'}
                    size={20}
                    style={styles.chevron}
                />
                <Text style={styles.heading}>{intl.formatMessage({id: 'channel_list.topics', defaultMessage: 'Topics'})}</Text>
            </TouchableOpacity>
            {visible.map((s: TopicSummary) => {
                const isActive = active?.serverUrl === serverUrl && active.top === s.name;
                return (
                    <TouchableOpacity
                        key={s.name}
                        onPress={() => open(s.name)}
                        style={[styles.row, isActive && styles.rowActive]}
                        testID={`channel_list.topics.${s.name}`}
                    >
                        <CompassIcon
                            name='folder-outline'
                            size={20}
                            style={styles.icon}
                        />
                        <Text
                            numberOfLines={1}
                            style={[styles.name, s.unread > 0 && styles.unread]}
                        >
                            {s.name}
                        </Text>
                        <Text style={styles.count}>{s.count}</Text>
                    </TouchableOpacity>
                );
            })}
        </View>
    );
}

const enhanced = withObservables([], ({database}: WithDatabaseArgs) => ({
    unreadIds: database.get<ThreadModel>(THREAD).query(Q.where('unread_replies', Q.gt(0))).observeWithColumns(['unread_replies']).pipe(
        map(idsOf),
    ),
}));

export default withDatabase(enhanced(TopicsSection));
