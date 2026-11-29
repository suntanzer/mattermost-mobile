// Copyright (c) 2015-present Mattermost, Inc. All Rights Reserved.
// See LICENSE.txt for license information.

import React, {useCallback} from 'react';
import {Keyboard, View} from 'react-native';
import {useSafeAreaInsets} from 'react-native-safe-area-context';

import CompassIcon from '@components/compass_icon';
import TouchableWithFeedback from '@components/touchable_with_feedback';
import {useTheme} from '@context/theme';
import {useDefaultHeaderHeight} from '@hooks/header';
import {popTopScreen} from '@screens/navigation';
import {makeStyleSheetFromTheme} from '@utils/theme';

import ThreadTopicTitle from './thread_topic_title';

import type {AvailableScreens} from '@typings/screens/navigation';

export type ThreadHeaderInfo = {
    topic: string;
    channelName: string;
    channelId: string;
};

type Props = ThreadHeaderInfo & {
    componentId: AvailableScreens;
    rootId: string;
};

const hitSlop = {top: 20, bottom: 20, left: 20, right: 20};

const getStyleSheet = makeStyleSheetFromTheme((theme: Theme) => ({
    container: {
        alignItems: 'center',
        backgroundColor: theme.sidebarBg,
        flexDirection: 'row',
        paddingLeft: 16,
        zIndex: 10,
    },

    // Centered, using the width between the back arrow and the edge.
    title: {
        flex: 1,
        marginLeft: 8,
        marginRight: 12,
    },
}));

// Android renders the thread bar in React, like the channel and Threads screens,
// so the native push can hold the previous screen until thread content is laid
// out. The title content is the same component the native toolbar hosted.
const ThreadNavigationHeader = ({componentId, rootId, topic, channelId}: Props) => {
    const theme = useTheme();
    const styles = getStyleSheet(theme);
    const insets = useSafeAreaInsets();
    const height = useDefaultHeaderHeight();

    const onBackPress = useCallback(() => {
        Keyboard.dismiss();
        popTopScreen(componentId);
    }, [componentId]);

    return (
        <View
            style={[styles.container, {height, paddingTop: insets.top}]}
            testID='thread.navigation_header'
        >
            <TouchableWithFeedback
                borderlessRipple={true}
                onPress={onBackPress}
                rippleRadius={20}
                type='native'
                testID='navigation.header.back'
                hitSlop={hitSlop}
            >
                <CompassIcon
                    size={24}
                    name='arrow-left'
                    color={theme.sidebarHeaderTextColor}
                />
            </TouchableWithFeedback>
            <View style={styles.title}>
                <ThreadTopicTitle
                    topic={topic}
                    channelId={channelId}
                    rootId={rootId}
                />
            </View>
        </View>
    );
};

export default React.memo(ThreadNavigationHeader);
