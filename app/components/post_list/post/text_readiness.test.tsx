// Copyright (c) 2015-present Mattermost, Inc. All Rights Reserved.
// See LICENSE.txt for license information.

import {act} from '@testing-library/react-native';
import React from 'react';
import {Subject} from 'rxjs';

import NetworkManager from '@managers/network_manager';
import {getPostById} from '@queries/servers/post';
import {renderWithEverything, waitFor} from '@test/intl-test-helper';
import TestHelper from '@test/test_helper';

import {observePostTextData, type PostTextData} from './body/message/observables';

import ConnectedPost from './index';

jest.mock('./body/message/observables', () => ({observePostTextData: jest.fn()}));
jest.mock('./header/header', () => 'PostHeader');
jest.mock('@managers/performance_metrics_manager');

it('renders real markdown text with the header, without starting nested text observers', async () => {
    const serverUrl = 'https://text-readiness.test';
    await NetworkManager.createClient(serverUrl);
    const {database} = await TestHelper.setupServerDatabase(serverUrl);
    const textData = new Subject<PostTextData>();
    jest.mocked(observePostTextData).mockReturnValue(textData);
    try {
        const post = (await getPostById(database, TestHelper.basicPost!.id))!;
        const screen = renderWithEverything(
            <ConnectedPost
                appsEnabled={false}
                customEmojiNames={[]}
                location='Thread'
                post={post}
                nextPost={undefined}
                previousPost={undefined}
                isChannelAutotranslated={false}
            />,
            {database, serverUrl},
        );
        const {UNSAFE_queryByType: queryByType, UNSAFE_getByType: getByType} = screen;
        await waitFor(() => expect(observePostTextData).toHaveBeenCalledTimes(1));
        const headerType = 'PostHeader' as unknown as React.ComponentType;
        expect(queryByType(headerType)).toBeNull();
        expect(screen.queryByText(post.message)).toBeNull();
        const data: PostTextData = {
            currentUser: undefined,
            isHighlightWithoutNotificationLicensed: false,
            markdownOptions: {enableLatex: false, enableInlineLatex: false, maxNodes: 0, minimumHashtagLength: 0},
        };
        act(() => textData.next(data));
        await waitFor(() => expect(screen.getByText(post.message)).toBeTruthy());
        expect(getByType(headerType)).toBeTruthy();
        expect(observePostTextData).toHaveBeenCalledTimes(1);
        const text = screen.getByText(post.message);
        act(() => textData.next({...data, markdownOptions: {...data.markdownOptions, minimumHashtagLength: 3}}));
        expect(screen.getByText(post.message)).toBe(text);
    } finally {
        textData.complete();
        await TestHelper.tearDown();
        NetworkManager.invalidateClient(serverUrl);
    }
});
