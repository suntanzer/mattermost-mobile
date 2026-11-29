// Copyright (c) 2015-present Mattermost, Inc. All Rights Reserved.
// See LICENSE.txt for license information.

import {act} from '@testing-library/react-native';
import React from 'react';
import {ActivityIndicator, DeviceEventEmitter} from 'react-native';

import {Events} from '@constants';
import {renderWithIntlAndTheme} from '@test/intl-test-helper';
import TestHelper from '@test/test_helper';

import Intro from './intro';

jest.mock('./public_or_private_channel', () => 'PublicOrPrivateChannel');
jest.mock('./townsquare', () => 'TownSquare');
jest.mock('./direct_channel', () => 'DirectChannel');
jest.mock('@context/server', () => ({useServerUrl: () => 'https://cache.test'}));

it('keeps an existing channel footer geometry while cached history refreshes', () => {
    const channel = TestHelper.fakeChannelModel({id: 'channel', type: 'O', name: 'test'});
    const {UNSAFE_getByType: getByType, UNSAFE_queryByType: queryByType} = renderWithIntlAndTheme(
        <Intro
            channel={channel}
            roles={[]}
        />,
    );
    const introType = 'PublicOrPrivateChannel' as unknown as React.ComponentType;
    const before = getByType(introType);
    act(() => DeviceEventEmitter.emit(Events.LOADING_CHANNEL_POSTS, {serverUrl: 'https://cache.test', channelId: 'channel', value: true}));
    expect(queryByType(ActivityIndicator)).toBeNull();
    expect(getByType(introType)).toBe(before);
});
