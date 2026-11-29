// Copyright (c) 2015-present Mattermost, Inc. All Rights Reserved.
// See LICENSE.txt for license information.

import {act} from '@testing-library/react-native';
import React, {type ComponentProps} from 'react';
import {Subject, of as of$} from 'rxjs';

import NetworkManager from '@managers/network_manager';
import {getPostById} from '@queries/servers/post';
import {renderWithEverything, waitFor} from '@test/intl-test-helper';
import TestHelper from '@test/test_helper';

import {getPostHeaderObservables} from './header/observables';
import Post from './post';

import ConnectedPost from './index';

jest.mock('./body', () => 'PostBody');
jest.mock('./header/header', () => 'PostHeader');
jest.mock('./header/observables', () => ({getPostHeaderObservables: jest.fn()}));
jest.mock('@managers/performance_metrics_manager');

it('does not paint a cached message body until its header is ready, then paints both together', async () => {
    const serverUrl = 'https://header-readiness.test';
    await NetworkManager.createClient(serverUrl);
    const {database} = await TestHelper.setupServerDatabase(serverUrl);
    const pendingCount = new Subject<number>();
    const ready = {
        author: of$(TestHelper.fakeUserModel({username: 'Cached author'})),
        commentCount: pendingCount,
        enablePostUsernameOverride: of$(false),
        isCustomStatusEnabled: of$(false),
        isMilitaryTime: of$(false),
        rootPostAuthor: of$(null),
        teammateNameDisplay: of$('username'),
        hideGuestTags: of$(false),
    };
    jest.mocked(getPostHeaderObservables).mockReturnValue(ready);
    try {
        const post = (await getPostById(database, TestHelper.basicPost!.id))!;
        const props: ComponentProps<typeof Post> = {
            appsEnabled: false,
            canDelete: false,
            customEmojiNames: [],
            differentThreadSequence: false,
            hasFiles: false,
            hasReactions: false,
            hasReplies: false,
            highlightReplyBar: false,
            isEphemeral: false,
            isPostAddChannelMember: false,
            isPostPriorityEnabled: false,
            location: 'Thread',
            post,
            isLastPost: true,
            isChannelAutotranslated: false,
        };
        const {UNSAFE_queryByType: queryByType, UNSAFE_getByType: getByType} = renderWithEverything(
            <ConnectedPost
                {...props}
                nextPost={undefined}
                previousPost={undefined}
            />,
            {database, serverUrl},
        );
        const bodyType = 'PostBody' as unknown as React.ComponentType;
        const headerType = 'PostHeader' as unknown as React.ComponentType;

        // Let all other local database observers complete while the header is pending.
        await waitFor(() => expect(getPostHeaderObservables).toHaveBeenCalled());
        expect(queryByType(headerType)).toBeNull();
        expect(queryByType(bodyType)).toBeNull();
        act(() => pendingCount.next(0));
        await waitFor(() => expect(getByType(headerType).props.author.username).toBe('Cached author'));
        expect(getByType(bodyType).props.post.id).toBe(post.id);

        // Live header updates must preserve the existing body instance.
        const body = getByType(bodyType);
        act(() => pendingCount.next(1));
        expect(getByType(bodyType)).toBe(body);
    } finally {
        pendingCount.complete();
        await TestHelper.tearDown();
        NetworkManager.invalidateClient(serverUrl);
    }
});
