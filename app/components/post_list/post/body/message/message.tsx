// Copyright (c) 2015-present Mattermost, Inc. All Rights Reserved.
// See LICENSE.txt for license information.

import React, {useCallback, useMemo, useState} from 'react';
import {useIntl} from 'react-intl';
import {type LayoutChangeEvent, ScrollView, useWindowDimensions, View} from 'react-native';
import Animated from 'react-native-reanimated';

import Markdown from '@components/markdown';
import {isChannelMentions} from '@components/markdown/channel_mention/channel_mention';
import ResolvedMarkdown from '@components/markdown/markdown';
import {SEARCH} from '@constants/screens';
import {useShowMoreAnimatedStyle} from '@hooks/show_more';
import {getPostTranslatedMessage, getPostTranslation} from '@utils/post';
import {makeStyleSheetFromTheme} from '@utils/theme';
import {typography} from '@utils/typography';

import ShowMoreButton from './show_more_button';

import type {PostTextData} from './observables';
import type PostModel from '@typings/database/models/servers/post';
import type UserModel from '@typings/database/models/servers/user';
import type {HighlightWithoutNotificationKey, SearchPattern} from '@typings/global/markdown';
import type {AvailableScreens} from '@typings/screens/navigation';

type MessageProps = {
    currentUser?: UserModel;
    markdownOptions?: PostTextData['markdownOptions'];
    isHighlightWithoutNotificationLicensed?: boolean;
    highlight: boolean;
    isEdited: boolean;
    isPendingOrFailed: boolean;
    isReplyPost: boolean;
    layoutWidth?: number;
    location: AvailableScreens;
    post: PostModel;
    searchPatterns?: SearchPattern[];
    theme: Theme;
    isChannelAutotranslated: boolean;
}

const SHOW_MORE_HEIGHT = 54;

const EMPTY_HIGHLIGHT_KEYS: HighlightWithoutNotificationKey[] = [];

const getStyleSheet = makeStyleSheetFromTheme((theme: Theme) => {
    return {
        messageContainer: {
            width: '100%',
        },
        reply: {
            paddingRight: 10,
        },
        message: {
            color: theme.centerChannelColor,
            ...typography('Body', 200),
            lineHeight: undefined, // remove line height, not needed and causes problems with md images
        },
        pendingPost: {
            opacity: 0.5,
        },
        expandedContent: {
            paddingBottom: SHOW_MORE_HEIGHT,
        },
        collapseControl: {
            position: 'absolute',
            bottom: 0,
            left: 0,
            right: 0,
            height: SHOW_MORE_HEIGHT,
        },
    };
});

const Message = ({
    currentUser,
    markdownOptions,
    isHighlightWithoutNotificationLicensed,
    highlight,
    isEdited,
    isPendingOrFailed,
    isReplyPost,
    layoutWidth,
    location,
    post,
    searchPatterns,
    theme,
    isChannelAutotranslated,
}: MessageProps) => {
    const [open, setOpen] = useState(false);
    const [height, setHeight] = useState<number|undefined>();
    const dimensions = useWindowDimensions();
    const maxHeight = Math.round((dimensions.height * 0.5) + SHOW_MORE_HEIGHT);
    const isCollapsible = (height || 0) > maxHeight;
    const isExpanded = isCollapsible && open;
    const animatedStyle = useShowMoreAnimatedStyle(height === undefined ? undefined : height + SHOW_MORE_HEIGHT, maxHeight, isExpanded);
    const style = getStyleSheet(theme);
    const intl = useIntl();

    // We need to memoize these two values because they are actually getters that return a new list
    // on every render. We need to trust that changes in the currentUser will trigger the recalculation.
    const mentionKeys = useMemo(() => currentUser?.mentionKeys ?? undefined, [currentUser]);
    const highlightKeys = useMemo(() => {
        if (isHighlightWithoutNotificationLicensed) {
            return currentUser?.highlightKeys ?? EMPTY_HIGHLIGHT_KEYS;
        }
        return EMPTY_HIGHLIGHT_KEYS;
    }, [currentUser, isHighlightWithoutNotificationLicensed]);

    const onLayout = useCallback((event: LayoutChangeEvent) => {
        const h = event.nativeEvent.layout.height;
        setHeight(h > maxHeight ? h : undefined);
    }, [maxHeight]);
    const onPress = () => setOpen(!open);

    const channelMentions = useMemo(() => {
        return isChannelMentions(post.props?.channel_mentions) ? post.props.channel_mentions : {};
    }, [post.props?.channel_mentions]);

    const translation = getPostTranslation(post, intl.locale);
    let message = post.message;
    if (isChannelAutotranslated && post.type === '' && translation?.state === 'ready') {
        message = getPostTranslatedMessage(post.message, translation);
    }

    const markdownProps = {
        baseTextStyle: style.message,
        channelId: post.channelId,
        channelMentions,
        imagesMetadata: post.metadata?.images,
        isEdited,
        isReplyPost,
        isSearchResult: location === SEARCH,
        layoutWidth,
        location,
        postId: post.id,
        value: message,
        mentionKeys,
        highlightKeys,
        searchPatterns,
        theme,
        isUnsafeLinksPost: Boolean(post.props?.unsafe_links && post.props.unsafe_links !== ''),
    };

    return (
        <View>
            <Animated.View style={animatedStyle}>
                <ScrollView
                    contentContainerStyle={isExpanded ? style.expandedContent : undefined}
                    keyboardShouldPersistTaps={'always'}
                    scrollEnabled={false}
                    showsVerticalScrollIndicator={false}
                    showsHorizontalScrollIndicator={false}
                >
                    <View
                        style={[style.messageContainer, (isReplyPost && style.reply), (isPendingOrFailed && style.pendingPost)]}
                        onLayout={onLayout}
                    >
                        {markdownOptions ? (
                            <ResolvedMarkdown
                                {...markdownProps}
                                {...markdownOptions}
                            />
                        ) : (
                            <Markdown {...markdownProps}/>
                        )}
                    </View>
                </ScrollView>
            </Animated.View>
            {isCollapsible &&
            <View style={style.collapseControl}>
                <ShowMoreButton
                    highlight={highlight}
                    theme={theme}
                    showMore={!isExpanded}
                    onPress={onPress}
                />
            </View>
            }
        </View>
    );
};

export default Message;
