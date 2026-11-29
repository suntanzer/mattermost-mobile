// Copyright (c) 2015-present Mattermost, Inc. All Rights Reserved.
// See LICENSE.txt for license information.

import React, {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {defineMessage} from 'react-intl';
import {FlatList, StyleSheet, View} from 'react-native';
import {type Edge, SafeAreaView} from 'react-native-safe-area-context';

import {setGlobalThreadsTab} from '@actions/local/systems';
import {Screens} from '@constants';
import {useServerUrl} from '@context/server';
import {useDefaultHeaderHeight} from '@hooks/header';
import {useTeamSwitch} from '@hooks/team_switch';
import useTabs, {type TabDefinition} from '@hooks/use_tabs';
import SecurityManager from '@managers/security_manager';
import {getActiveTopic, setActiveTopic, subscribeActiveTopic} from '@utils/topics';

import GlobalThreadsNavigationHeader from './navigation_header';
import ThreadsList from './threads_list';
import Header from './threads_list/header';
import TopicMode from './topic_mode';

import type ThreadModel from '@typings/database/models/servers/thread';
import type {AvailableScreens} from '@typings/screens/navigation';

type Props = {
    componentId?: AvailableScreens;
    showHeader?: boolean;
    globalThreadsTab: GlobalThreadsTab;
    hasUnreads: boolean;
    teamId: string;
};

const edges: Edge[] = ['left', 'right'];

const styles = StyleSheet.create({
    flex: {
        flex: 1,
    },
});

const testID = 'global_threads.threads_list';

const GlobalThreads = ({componentId, globalThreadsTab, hasUnreads, teamId, showHeader = true}: Props) => {
    const serverUrl = useServerUrl();
    const switchingTeam = useTeamSwitch();

    const flatListRef = useRef<FlatList<ThreadModel>>(null);

    const defaultHeight = useDefaultHeaderHeight();

    const tabs = useMemo<Array<TabDefinition<GlobalThreadsTab>>>(() => [
        {
            name: defineMessage({
                id: 'global_threads.allThreads',
                defaultMessage: 'All Your Threads',
            }),
            id: 'all',
            requiresUserAttention: false,
        },
        {
            name: defineMessage({
                id: 'global_threads.unreads',
                defaultMessage: 'Unreads',
            }),
            id: 'unreads',
            requiresUserAttention: hasUnreads,
        },
    ], [hasUnreads]);
    const tabOnChange = useCallback(() => {
        flatListRef.current?.scrollToOffset({offset: 0});
    }, []);

    const [tab, tabsProps] = useTabs<GlobalThreadsTab>(globalThreadsTab, tabs, tabOnChange, 'global_threads.threads_list.header');

    // Topic mode: a topic chosen in the channel list's 主题 section; cleared when leaving the screen.
    const [activeTopic, setActive] = useState(getActiveTopic());
    useEffect(() => subscribeActiveTopic(() => setActive(getActiveTopic())), []);
    useEffect(() => () => setActiveTopic(null), []);
    const topic = activeTopic?.serverUrl === serverUrl ? activeTopic : null;

    const mounted = useRef(false);

    const containerStyle = useMemo(() => {
        const marginTop = defaultHeight;
        return {flex: 1, marginTop};
    }, [defaultHeight]);

    useEffect(() => {
        mounted.current = true;
        return () => {
            setGlobalThreadsTab(serverUrl, tab);
            mounted.current = false;
        };
    }, [serverUrl, tab]);

    return (
        <SafeAreaView
            edges={edges}
            mode='margin'
            style={styles.flex}
            testID='global_threads.screen'
            nativeID={SecurityManager.getShieldScreenId(componentId || Screens.GLOBAL_THREADS)}
        >
            {showHeader && <GlobalThreadsNavigationHeader componentId={componentId}/>}
            {!switchingTeam && topic &&
            <View style={containerStyle}>
                <TopicMode
                    serverUrl={serverUrl}
                    top={topic.top}
                    sub={topic.sub}
                />
            </View>
            }
            {!switchingTeam && !topic &&
            <View style={containerStyle}>
                <Header
                    teamId={teamId}
                    testID={`${testID}.header`}
                    hasUnreads={hasUnreads}
                    tabsProps={tabsProps}
                />
                <ThreadsList
                    tab={tab}
                    testID={testID}
                    flatListRef={flatListRef}
                />
            </View>
            }
        </SafeAreaView>
    );
};

export default GlobalThreads;
