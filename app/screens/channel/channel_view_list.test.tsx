// Copyright (c) 2015-present Mattermost, Inc. All Rights Reserved.
// See LICENSE.txt for license information.

import React from 'react';

import {renderWithIntlAndTheme} from '@test/intl-test-helper';

import {ChannelViewList} from './channel_view_list';

jest.mock('./channel_cards', () => {
    const {Text} = require('react-native');
    return function MockCards() {
        return <Text testID='mock.cards'>{'cards'}</Text>;
    };
});
jest.mock('./channel_post_list', () => {
    const {Text} = require('react-native');
    return function MockMessages() {
        return <Text testID='mock.messages'>{'messages'}</Text>;
    };
});

it('shows thread cards by default and the message list when chosen', () => {
    const listRef = {current: null};
    const cards = renderWithIntlAndTheme(
        <ChannelViewList
            channelId='c'
            viewMode='cards'
            listRef={listRef}
        />,
    );
    expect(cards.getByTestId('mock.cards')).toBeTruthy();
    const messages = renderWithIntlAndTheme(
        <ChannelViewList
            channelId='c'
            viewMode='messages'
            listRef={listRef}
        />,
    );
    expect(messages.getByTestId('mock.messages')).toBeTruthy();
});
