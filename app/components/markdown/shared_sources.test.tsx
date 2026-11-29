// Copyright (c) 2015-present Mattermost, Inc. All Rights Reserved.
// See LICENSE.txt for license information.

import React from 'react';

import {Preferences} from '@constants';
import * as UserQueries from '@queries/servers/user';
import {renderWithEverything, waitFor} from '@test/intl-test-helper';
import TestHelper from '@test/test_helper';

import Markdown from './index';

jest.mock('@screens/navigation', () => ({
    dismissAllModalsAndPopToRoot: jest.fn(),
}));

describe('Markdown shared database sources', () => {
    const serverUrl = 'https://shared.sources.test';

    afterEach(async () => {
        await TestHelper.tearDown();
        jest.restoreAllMocks();
    });

    it('renders links and repeated mentions as before while querying each mention name once', async () => {
        const {database, operator} = await TestHelper.setupServerDatabase(serverUrl);
        await operator.handleUsers({users: [{...TestHelper.fakeUser(), id: 'user1id', username: 'user1'}], prepareRecordsOnly: false});
        const usersLike = jest.spyOn(UserQueries, 'queryUsersLike');

        const view = renderWithEverything(
            <Markdown
                baseTextStyle={{}}
                location='Channel'
                theme={Preferences.THEMES.denim}
                value={'See [runbook](https://example.com/r) and https://example.com/x with @user1, @user1 and @user1.'}
            />,
            {database, serverUrl},
        );

        await waitFor(() => expect(view.getAllByText('@user1')).toHaveLength(3));
        expect(view.getByText('runbook')).toBeTruthy();
        expect(view.getByText('https://example.com/x')).toBeTruthy();
        expect(usersLike.mock.calls.filter(([, name]) => name === 'user1')).toHaveLength(1);
    });
});
