// Copyright (c) 2015-present Mattermost, Inc. All Rights Reserved.
// See LICENSE.txt for license information.

import React, {useCallback} from 'react';
import {useIntl} from 'react-intl';
import {Text, TouchableOpacity, View} from 'react-native';

import CompassIcon from '@components/compass_icon';
import {showOptionsSheet} from '@components/topics/options_sheet';
import {useTheme} from '@context/theme';
import {changeOpacity, makeStyleSheetFromTheme} from '@utils/theme';
import {setActiveTopic, subtopicsFor, type TopicSummary} from '@utils/topics';
import {typography} from '@utils/typography';

const getStyleSheet = makeStyleSheetFromTheme((theme: Theme) => ({
    container: {
        flexDirection: 'row',
        alignItems: 'center',
        height: 52,
        paddingHorizontal: 12,
        borderBottomWidth: 1,
        borderBottomColor: changeOpacity(theme.centerChannelColor, 0.08),
    },
    back: {
        padding: 4,
        marginRight: 4,
    },
    icon: {
        marginRight: 6,
        color: changeOpacity(theme.centerChannelColor, 0.64),
    },
    name: {
        flexShrink: 1,
        color: theme.centerChannelColor,
        ...typography('Heading', 300, 'SemiBold'),
    },
    count: {
        marginLeft: 6,
        color: changeOpacity(theme.centerChannelColor, 0.56),
        ...typography('Body', 100, 'Regular'),
    },
    filter: {
        flexDirection: 'row',
        alignItems: 'center',
        marginLeft: 'auto',
        maxWidth: '50%',
        paddingHorizontal: 10,
        paddingVertical: 6,
        borderRadius: 4,
        borderWidth: 1,
        borderColor: changeOpacity(theme.centerChannelColor, 0.16),
    },
    filterText: {
        flexShrink: 1,
        color: theme.centerChannelColor,
        ...typography('Body', 100, 'Regular'),
    },
}));

type Props = {
    serverUrl: string;
    summary: TopicSummary;
    sub: string;
};

export default function TopicHeader({serverUrl, summary, sub}: Props) {
    const intl = useIntl();
    const theme = useTheme();
    const styles = getStyleSheet(theme);
    const subs = subtopicsFor(summary);
    const allLabel = intl.formatMessage({id: 'global_threads.topic.all', defaultMessage: 'All ({count})'}, {count: summary.count});
    const current = sub ? subs.find((s) => s.name === sub) : undefined;

    const openFilter = useCallback(() => {
        showOptionsSheet(theme, {
            title: intl.formatMessage({id: 'global_threads.topic.subtopic', defaultMessage: 'Subtopic'}),
            testID: 'global_threads.topic.filter',
            options: [
                {value: '', label: allLabel, selected: !sub},
                ...subs.map((s) => ({value: s.name, label: `${s.name} (${s.count})`, selected: s.name === sub})),
            ],
            onSelect: (value) => setActiveTopic({serverUrl, top: summary.name, sub: value}),
        });
    }, [allLabel, intl, serverUrl, sub, subs, summary.name, theme]);

    return (
        <View
            style={styles.container}
            testID='global_threads.topic.header'
        >
            <TouchableOpacity
                onPress={() => setActiveTopic(null)}
                style={styles.back}
                testID='global_threads.topic.back'
                accessibilityLabel={intl.formatMessage({id: 'global_threads.topic.back', defaultMessage: 'Back to all threads'})}
            >
                <CompassIcon
                    name='arrow-left'
                    size={22}
                    color={changeOpacity(theme.centerChannelColor, 0.64)}
                />
            </TouchableOpacity>
            <CompassIcon
                name='folder-outline'
                size={20}
                style={styles.icon}
            />
            <Text
                numberOfLines={1}
                style={styles.name}
            >
                {summary.name}
            </Text>
            <Text style={styles.count}>{summary.count}</Text>
            {subs.length > 1 && (
                <TouchableOpacity
                    onPress={openFilter}
                    style={styles.filter}
                    testID='global_threads.topic.filter.button'
                >
                    <Text
                        numberOfLines={1}
                        style={styles.filterText}
                    >
                        {current ? `${current.name} (${current.count})` : allLabel}
                    </Text>
                    <CompassIcon
                        name='chevron-down'
                        size={18}
                        color={changeOpacity(theme.centerChannelColor, 0.64)}
                    />
                </TouchableOpacity>
            )}
        </View>
    );
}
