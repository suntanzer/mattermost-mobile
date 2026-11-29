// Copyright (c) 2015-present Mattermost, Inc. All Rights Reserved.
// See LICENSE.txt for license information.

import React, {type ComponentProps} from 'react';
import {StyleSheet} from 'react-native';

import {renderWithIntlAndTheme} from '@test/intl-test-helper';
import TestHelper from '@test/test_helper';

import Post from './post';

jest.mock('./avatar', () => () => null);
jest.mock('./footer', () => () => null);
jest.mock('./body', () => 'PostBody');
jest.mock('./header/header', () => 'PostHeader');
jest.mock('./pre_header', () => 'PreHeader');
jest.mock('@managers/performance_metrics_manager');

it('reserves avatar width and reply-footer height even before their observers render', () => {
    const props: ComponentProps<typeof Post> = {
        appsEnabled: false,
        canDelete: false,
        customEmojiNames: [],
        differentThreadSequence: false,
        hasFiles: false,
        hasReactions: false,
        hasReplies: true,
        highlightReplyBar: false,
        isEphemeral: false,
        isPostAddChannelMember: false,
        isPostPriorityEnabled: false,
        location: 'Channel',
        post: TestHelper.fakePostModel({id: 'root', rootId: ''}),
        isLastPost: true,
        isChannelAutotranslated: false,
        isCRTEnabled: true,
        testID: 'post',
        thread: TestHelper.fakeThreadModel({id: 'root', replyCount: 3, isFollowing: true}),
        headerData: {
            author: undefined,
            commentCount: 3,
            enablePostUsernameOverride: false,
            isCustomStatusEnabled: false,
            isMilitaryTime: false,
            rootPostAuthor: null,
            teammateNameDisplay: 'username',
            hideGuestTags: false,
        },
    };
    const {getByTestId} = renderWithIntlAndTheme(<Post {...props}/>);
    expect(StyleSheet.flatten(getByTestId('post.root.avatar_slot').props.style)).toEqual(expect.objectContaining({minWidth: 32, minHeight: 32}));
    expect(StyleSheet.flatten(getByTestId('post.root.thread_footer_slot').props.style)).toEqual({minHeight: 40});
});
