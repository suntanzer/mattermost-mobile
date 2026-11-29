// Copyright (c) 2015-present Mattermost, Inc. All Rights Reserved.
// See LICENSE.txt for license information.

import {act, fireEvent} from '@testing-library/react-native';
import React from 'react';
import {type ViewToken} from 'react-native';

import {Preferences} from '@constants';
import {renderWithIntlAndTheme} from '@test/intl-test-helper';

import MoreMessages from './more_messages';

jest.mock('@actions/local/channel');
jest.mock('@context/server', () => ({useServerUrl: () => 'https://scroll.test'}));
jest.mock('@calls/hooks', () => ({useCallsAdjustment: () => 0}));

it('does not jump to an unread line discovered after cached messages are already visible', () => {
    let visible!: (items: ViewToken[]) => void;
    const scrollToIndex = jest.fn();
    const props = {
        channelId: 'cached-channel',
        newMessageLineIndex: -1,
        posts: [],
        registerViewableItemsListener: (fn: (items: ViewToken[]) => void) => {
            visible = fn;
            return () => undefined;
        },
        registerScrollEndIndexListener: () => () => undefined,
        scrollToIndex,
        unreadCount: 7,
        theme: Preferences.THEMES.denim,
        testID: 'more-messages',
    };
    const viewable = [0, 1, 2].map((index) => ({index, isViewable: true, key: `post-${index}`, item: {type: 'post'}}));
    const view = renderWithIntlAndTheme(<MoreMessages {...props}/>);
    act(() => visible([viewable[0]]));
    view.rerender(
        <MoreMessages
            {...props}
            newMessageLineIndex={2}
        />,
    );
    act(() => visible(viewable));
    expect(scrollToIndex).not.toHaveBeenCalled();

    fireEvent.press(view.getByTestId('more-messages'));
    expect(scrollToIndex).toHaveBeenCalledWith(2, true);
});

it('retains initial unread positioning when the unread line is already known at first display', () => {
    let visible!: (items: ViewToken[]) => void;
    const scrollToIndex = jest.fn();
    renderWithIntlAndTheme(
        <MoreMessages
            channelId='unread-channel'
            newMessageLineIndex={1}
            posts={[]}
            registerViewableItemsListener={(fn) => {
                visible = fn;
                return () => undefined;
            }}
            registerScrollEndIndexListener={() => () => undefined}
            scrollToIndex={scrollToIndex}
            unreadCount={3}
            theme={Preferences.THEMES.denim}
            testID='more-messages'
        />,
    );
    act(() => visible([0, 1].map((index) => ({index, isViewable: true, key: `${index}`, item: {type: 'post'}}))));
    expect(scrollToIndex).toHaveBeenCalledTimes(1);
    expect(scrollToIndex).toHaveBeenCalledWith(1, true, false);
});

it('opens threads on the newest reply instead of jumping to the unread line', () => {
    let visible!: (items: ViewToken[]) => void;
    const scrollToIndex = jest.fn();
    const view = renderWithIntlAndTheme(
        <MoreMessages
            channelId='thread-channel'
            isCRTEnabled={true}
            rootId='root1'
            newMessageLineIndex={1}
            posts={[]}
            registerViewableItemsListener={(fn) => {
                visible = fn;
                return () => undefined;
            }}
            registerScrollEndIndexListener={() => () => undefined}
            scrollToIndex={scrollToIndex}
            unreadCount={3}
            theme={Preferences.THEMES.denim}
            testID='more-messages'
        />,
    );
    act(() => visible([0, 1].map((index) => ({index, isViewable: true, key: `${index}`, item: {type: 'post'}}))));
    expect(scrollToIndex).not.toHaveBeenCalled();

    fireEvent.press(view.getByTestId('more-messages'));
    expect(scrollToIndex).toHaveBeenCalledWith(1, true);
});
