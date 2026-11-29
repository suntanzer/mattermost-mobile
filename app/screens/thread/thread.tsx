// Copyright (c) 2015-present Mattermost, Inc. All Rights Reserved.
// See LICENSE.txt for license information.

import React, {useCallback, useEffect, useMemo, useState} from 'react';
import {useIntl} from 'react-intl';
import {Platform, type LayoutChangeEvent, StyleSheet, View} from 'react-native';
import {KeyboardProvider} from 'react-native-keyboard-controller';
import {type Edge, SafeAreaView} from 'react-native-safe-area-context';

import {storeLastViewedThreadIdAndServer, removeLastViewedThreadIdAndServer} from '@actions/app/global';
import FloatingCallContainer from '@calls/components/floating_call_container';
import FreezeScreen from '@components/freeze_screen';
import RoundedHeaderContext from '@components/rounded_header_context';
import {Screens} from '@constants';
import useAndroidHardwareBackHandler from '@hooks/android_back_handler';
import {useIsTablet} from '@hooks/device';
import useDidUpdate from '@hooks/did_update';
import {useIsScreenVisible} from '@hooks/use_screen_visibility';
import SecurityManager from '@managers/security_manager';
import {popTopScreen, setButtons} from '@screens/navigation';
import EphemeralStore from '@store/ephemeral_store';
import NavigationStore from '@store/navigation_store';
import {markConversationOpen} from '@utils/perf_diag';
import {getThreadTopic} from '@utils/thread_topic';

import ThreadNavigationHeader from './navigation_header';
import ThreadContent from './thread_content';

import type PostModel from '@typings/database/models/servers/post';
import type {AvailableScreens} from '@typings/screens/navigation';

type ThreadProps = {
    componentId: AvailableScreens;
    isCRTEnabled: boolean;
    includeChannelBanner: boolean;
    showJoinCallBanner: boolean;
    isInACall: boolean;
    showIncomingCalls: boolean;
    rootId: string;
    rootPost?: PostModel;
    channelName?: string;
    scheduledPostCount: number;
};

const styles = StyleSheet.create({
    flex: {flex: 1},
});

const Thread = ({
    componentId,
    isCRTEnabled,
    includeChannelBanner,
    rootId,
    rootPost,
    channelName = '',
    showJoinCallBanner,
    isInACall,
    showIncomingCalls,
    scheduledPostCount,
}: ThreadProps) => {
    markConversationOpen('thread', 'screen_render', rootId);
    const [containerHeight, setContainerHeight] = useState(0);
    const isVisible = useIsScreenVisible(componentId);
    const isTablet = useIsTablet();
    const [isEmojiSearchFocused, setIsEmojiSearchFocused] = useState(false);

    // Remove bottom safe area when emoji search is focused to eliminate gap between emoji picker and keyboard
    const safeAreaViewEdges: Edge[] = useMemo(() => {
        if (isTablet) {
            return ['left', 'right'];
        }
        if (isEmojiSearchFocused) {
            return ['left', 'right'];
        }
        return ['left', 'right', 'bottom'];
    }, [isTablet, isEmojiSearchFocused]);

    const close = useCallback(() => {
        popTopScreen(componentId);
    }, [componentId]);

    useAndroidHardwareBackHandler(componentId, close);

    useEffect(() => {
        setButtons(componentId, {rightButtons: []});
    }, [componentId]);

    // Android hides the native toolbar for threads and renders this bar in React.
    const intl = useIntl();
    const hasReactHeader = Platform.OS === 'android' && !isTablet;
    const topic = useMemo(() => (
        getThreadTopic(rootPost?.message || '') || intl.formatMessage({id: 'thread.header.thread', defaultMessage: 'Thread'})
    ), [rootPost?.message, intl]);

    useEffect(() => {
        // when opened from notification, first screen in stack is HOME
        // if last screen was global thread or thread opened from notification, store the last viewed thread id
        const isFromGlobalOrNotification = NavigationStore.getScreensInStack()[1] === Screens.GLOBAL_THREADS || NavigationStore.getScreensInStack()[1] === Screens.HOME;
        if (isCRTEnabled && isFromGlobalOrNotification) {
            storeLastViewedThreadIdAndServer(rootId);
        }

        return () => {
            if (isCRTEnabled) {
                removeLastViewedThreadIdAndServer();
            }
            if (rootId === EphemeralStore.getCurrentThreadId()) {
                EphemeralStore.setCurrentThreadId('');
            }
            setButtons(componentId, {rightButtons: []});
        };
    }, [rootId, componentId, isCRTEnabled]);

    useDidUpdate(() => {
        if (!rootPost) {
            close();
        }
    }, [componentId, rootPost]);

    const onLayout = useCallback((e: LayoutChangeEvent) => {
        setContainerHeight(e.nativeEvent.layout.height);
    }, []);

    const showFloatingCallContainer = showJoinCallBanner || isInACall || showIncomingCalls;

    return (
        <FreezeScreen>
            <SafeAreaView
                style={styles.flex}
                mode='margin'
                edges={safeAreaViewEdges}
                testID='thread.screen'
                onLayout={onLayout}
                nativeID={SecurityManager.getShieldScreenId(componentId)}
            >
                {hasReactHeader ? (
                    <>
                        <ThreadNavigationHeader
                            componentId={componentId}
                            rootId={rootId}
                            topic={topic}
                            channelName={channelName}
                            channelId={rootPost?.channelId || ''}
                        />
                        <View>
                            <RoundedHeaderContext/>
                        </View>
                    </>
                ) : (
                    <RoundedHeaderContext/>
                )}
                {Boolean(rootPost) &&
                (Platform.OS === 'ios' ? (
                    <KeyboardProvider>
                        <ThreadContent
                            rootId={rootId}
                            rootPost={rootPost!}
                            scheduledPostCount={scheduledPostCount}
                            containerHeight={containerHeight}
                            enabled={isVisible}
                            includeChannelBanner={includeChannelBanner}
                            onEmojiSearchFocusChange={setIsEmojiSearchFocused}
                        />
                    </KeyboardProvider>
                ) : (
                    <ThreadContent
                        rootId={rootId}
                        rootPost={rootPost!}
                        scheduledPostCount={scheduledPostCount}
                        containerHeight={containerHeight}
                        enabled={isVisible}
                        includeChannelBanner={includeChannelBanner}
                        onEmojiSearchFocusChange={setIsEmojiSearchFocused}
                    />
                ))
                }
                {showFloatingCallContainer &&
                    <FloatingCallContainer
                        channelId={rootPost!.channelId}
                        showJoinCallBanner={showJoinCallBanner}
                        showIncomingCalls={showIncomingCalls}
                        isInACall={isInACall}
                        threadScreen={true}
                        includeChannelBanner={includeChannelBanner}
                    />
                }
            </SafeAreaView>
        </FreezeScreen>
    );
};

export default Thread;
