// Copyright (c) 2015-present Mattermost, Inc. All Rights Reserved.
// See LICENSE.txt for license information.

import React from 'react';
import {Text, View} from 'react-native';

import {useTheme} from '@context/theme';
import {makeStyleSheetFromTheme} from '@utils/theme';
import {typography} from '@utils/typography';

import ThreadStatusLine from './thread_status_line';

type Props = {
    topic: string;
    channelId: string;
    rootId: string;
};

const getStyleSheet = makeStyleSheetFromTheme((theme: Theme) => ({
    container: {
        flex: 1,
    },
    topicText: {
        color: theme.sidebarHeaderTextColor,
        textAlign: 'center' as const,
        ...typography('Heading', 200),
    },
    row2: {
        flexDirection: 'row' as const,
        justifyContent: 'center' as const,
        alignItems: 'center' as const,
        marginTop: 2,
        height: 24,
    },
    typing: {
        flex: 1,
        minWidth: 0,
        overflow: 'hidden' as const,
    },
}));

function ThreadTopicTitle({topic, channelId, rootId}: Props) {
    const theme = useTheme();
    const styles = getStyleSheet(theme);

    return (
        <View style={styles.container}>
            <Text
                numberOfLines={1}
                style={styles.topicText}
                ellipsizeMode='tail'
            >
                {topic}
            </Text>
            <View
                style={styles.row2}
                testID='thread.title.status_row'
            >
                <View
                    style={styles.typing}
                    testID='thread.title.typing'
                >
                    <ThreadStatusLine
                        key={`${channelId}:${rootId}`}
                        channelId={channelId}
                        rootId={rootId}
                    />
                </View>
            </View>
        </View>
    );
}

export default ThreadTopicTitle;
