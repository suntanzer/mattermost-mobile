// Copyright (c) 2015-present Mattermost, Inc. All Rights Reserved.
// See LICENSE.txt for license information.

import {act} from '@testing-library/react-native';
import React from 'react';

import {Screens} from '@constants';
import {renderWithIntlAndTheme} from '@test/intl-test-helper';

import ThreadNavigationHeader from './navigation_header';

jest.mock('./thread_status_line', () => 'ThreadStatusLine');
jest.mock('@screens/navigation', () => ({popTopScreen: jest.fn()}));

type ReactTestInstance = ReturnType<typeof renderWithIntlAndTheme>['UNSAFE_root'];

describe('screens/thread/ThreadNavigationHeader', () => {
    it('renders the thread topic bar with only the status line under it and goes back', () => {
        const {popTopScreen} = jest.requireMock('@screens/navigation');
        const view = renderWithIntlAndTheme(
            <ThreadNavigationHeader
                componentId={Screens.THREAD}
                rootId='root-id'
                topic='📌 Deploy plan'
                channelName='Ops'
                channelId='channel-id'
            />,
        );

        expect(view.getByText('📌 Deploy plan')).toBeTruthy();
        expect(view.queryByText('Ops')).toBeNull(); // the second row is the status line only
        const status = view.UNSAFE_root.findAll((node: ReactTestInstance) => (node.type as unknown) === 'ThreadStatusLine');
        expect(status[0].props).toMatchObject({channelId: 'channel-id', rootId: 'root-id'});

        const [back] = view.UNSAFE_root.findAll((node: ReactTestInstance) => node.props.testID === 'navigation.header.back' && typeof node.props.onPress === 'function');
        act(() => back.props.onPress());
        expect(popTopScreen).toHaveBeenCalledWith(Screens.THREAD);
    });
});
