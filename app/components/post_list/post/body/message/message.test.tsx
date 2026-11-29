// Copyright (c) 2015-present Mattermost, Inc. All Rights Reserved.
// See LICENSE.txt for license information.

import {fireEvent} from '@testing-library/react-native';
import React from 'react';
import {ScrollView, StyleSheet} from 'react-native';

import {Preferences, Screens} from '@constants';
import {renderWithIntl} from '@test/intl-test-helper';
import TestHelper from '@test/test_helper';

import Message from './message';

jest.mock('@components/markdown', () => 'Markdown');
jest.mock('./show_more_button', () => 'ShowMoreButton');

it('adds collapse controls without adding a new flow row after measuring a long message', () => {
    const {UNSAFE_getByType: getByType, UNSAFE_queryByType: queryByType} = renderWithIntl(
        <Message
            highlight={false}
            isEdited={false}
            isPendingOrFailed={false}
            isReplyPost={false}
            location={Screens.THREAD}
            post={TestHelper.fakePostModel({message: 'Long cached message'})}
            theme={Preferences.THEMES.denim}
            isChannelAutotranslated={false}
        />,
    );

    // Markdown's parent is the intrinsic content measurement view.
    const markdownType = 'Markdown' as unknown as React.ComponentType;
    const buttonType = 'ShowMoreButton' as unknown as React.ComponentType;
    expect(queryByType(buttonType)).toBeNull();
    const content = getByType(markdownType).parent!;
    fireEvent(content, 'layout', {nativeEvent: {layout: {height: 2000, width: 300, x: 0, y: 0}}});
    const button = getByType(buttonType);
    expect(StyleSheet.flatten(button.parent!.props.style)).toEqual(expect.objectContaining({position: 'absolute', bottom: 0}));
    fireEvent(button, 'press');
    expect(getByType(buttonType).props.showMore).toBe(false);
    expect(StyleSheet.flatten(getByType(ScrollView).props.contentContainerStyle)).toEqual({paddingBottom: 54});
    fireEvent(content, 'layout', {nativeEvent: {layout: {height: 100, width: 300, x: 0, y: 0}}});
    expect(queryByType(buttonType)).toBeNull();
    expect(getByType(ScrollView).props.contentContainerStyle).toBeUndefined();
});
