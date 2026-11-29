// Copyright (c) 2015-present Mattermost, Inc. All Rights Reserved.
// See LICENSE.txt for license information.

import {render, waitFor} from '@testing-library/react-native';
import React from 'react';
import {NativeModules, Platform, Text, type FlatListProps} from 'react-native';

const ScrollViewManager = {
    enableMaintainVisibleContentPosition: jest.fn().mockResolvedValue(1),
    disableMaintainVisibleContentPosition: jest.fn().mockResolvedValue(null),
};
NativeModules.MvcpScrollViewManager = ScrollViewManager;
const {default: AndroidFlatList} = jest.requireActual<{default: React.ComponentType<FlatListProps<string>>}>(
    '@stream-io/flat-list-mvcp/src/FlatList.android',
);

const originalOS = Platform.OS;

beforeEach(() => {
    jest.clearAllMocks();
    Platform.OS = 'android';
});

afterEach(() => {
    Platform.OS = originalOS;
});

it('enables exactly one Android position keeper and preserves the newest-message index zero', async () => {
    const screen = render(
        <AndroidFlatList
            data={['latest', 'oldest']}
            renderItem={({item}) => <Text>{item}</Text>}
            maintainVisibleContentPosition={{minIndexForVisible: 0, autoscrollToTopThreshold: 60}}
            testID='position-list'
        />,
    );
    await waitFor(() => expect(ScrollViewManager.enableMaintainVisibleContentPosition).toHaveBeenCalledTimes(1));
    expect(jest.mocked(ScrollViewManager.enableMaintainVisibleContentPosition).mock.calls[0].slice(1)).toEqual([60, 0]);

    // Passing this to RN0.77 also enables its built-in native position keeper.
    expect(screen.getByTestId('position-list').props.maintainVisibleContentPosition).toBeUndefined();
});
