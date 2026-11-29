// Copyright (c) 2015-present Mattermost, Inc. All Rights Reserved.
// See LICENSE.txt for license information.

import React from 'react';
import {StyleSheet} from 'react-native';

import {renderWithIntl} from '@test/intl-test-helper';

import NavigationHeader from './index';

jest.mock('@hooks/header', () => ({
    __esModule: true,
    default: () => ({defaultHeight: 80, largeHeight: 140, headerOffset: 60}),
}));

it('gives a fixed bar its complete anchored geometry immediately and preserves its native view on data updates', () => {
    const screen = renderWithIntl(<NavigationHeader title='Threads'/>);
    const title = screen.getByTestId('navigation.header.title');
    const bar = screen.getByTestId('navigation.header.container');
    expect(StyleSheet.flatten(bar.props.style)).toEqual(expect.objectContaining({top: 0, left: 0, height: 80, minHeight: 80}));
    expect(StyleSheet.flatten(bar.props.style).maxHeight).toBeUndefined();
    screen.rerender(
        <NavigationHeader
            title='Resolved channel'
            subtitle='3 members'
        />,
    );
    expect(screen.getByTestId('navigation.header.container')).toBe(bar);
    expect(screen.getByTestId('navigation.header.title')).toBe(title);
});
