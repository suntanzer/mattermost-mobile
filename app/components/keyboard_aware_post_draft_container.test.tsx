// Copyright (c) 2015-present Mattermost, Inc. All Rights Reserved.
// See LICENSE.txt for license information.

import {act, fireEvent, render} from '@testing-library/react-native';
import React, {useEffect} from 'react';
import {Platform, Text, View} from 'react-native';

// The test harness also exports its own Platform object. Select Android before
// requiring the component, which chooses its native wrapper at module scope.
Platform.OS = 'android';
const {KeyboardAwarePostDraftContainer} = jest.requireActual<typeof import('./keyboard_aware_post_draft_container')>('./keyboard_aware_post_draft_container');

jest.mock('react-native/Libraries/Utilities/Platform', () => ({
    OS: 'android',
    select: (values: Record<string, unknown>) => values.android ?? values.default,
}));
jest.mock('@components/input_accessory_view', () => ({
    InputAccessoryViewContainer: 'InputAccessoryViewContainer',
    InputAccessoryViewContent: 'InputAccessoryViewContent',
}));
jest.mock('@hooks/device', () => ({
    useIsTablet: () => false,
    useWindowDimensions: () => ({height: 800, width: 400}),
}));
jest.mock('@hooks/keyboardAnimation', () => ({
    useKeyboardAnimation: () => ({
        keyboardTranslateY: {value: 0},
        bottomInset: {value: 0},
        scrollOffset: {value: 0},
        scrollPosition: {value: 0},
        onScroll: jest.fn(),
        isKeyboardFullyOpen: {value: false},
        isKeyboardFullyClosed: {value: true},
        isKeyboardInTransition: {value: false},
        isInputAccessoryViewMode: {value: false},
        isTransitioningFromCustomView: {value: false},
    }),
}));
jest.mock('@hooks/useKeyboardScrollAdjustment', () => ({useKeyboardScrollAdjustment: jest.fn()}));

it('shows Android history first with measured composer space, then resizes without remounting', () => {
    const mountedHeights: number[] = [];
    const List = ({height}: {height: number}) => {
        useEffect(() => {
            mountedHeights.push(height);

        // Capture the first visible geometry only.
        // eslint-disable-next-line react-hooks/exhaustive-deps
        }, []);
        return <Text testID='history'>{height}</Text>;
    };
    const raf = jest.spyOn(global, 'requestAnimationFrame');
    const frames: Array<(timestamp: number) => void> = [];
    raf.mockImplementation((callback) => {
        frames.push(callback);
        return frames.length;
    });
    try {
        const {getByTestId, queryByTestId} = render(
            <KeyboardAwarePostDraftContainer
                textInputNativeID='draft'
                renderList={({postInputContainerHeight}) => <List height={postInputContainerHeight}/>}
            >
                <View testID='composer'/>
            </KeyboardAwarePostDraftContainer>,
        );
        expect(queryByTestId('history')).toBeNull();
        const measure = (height: number) => fireEvent(getByTestId('composer').parent!, 'layout', {
            nativeEvent: {layout: {height, width: 400, x: 0, y: 0}},
        });
        measure(0);
        expect(queryByTestId('history')).toBeNull();
        measure(124);
        expect(getByTestId('history').props.children).toBe(124);
        expect(mountedHeights).toEqual([124]);
        measure(160);
        act(() => {
            frames.splice(0).forEach((callback) => callback(0));
        });
        expect(getByTestId('history').props.children).toBe(160);
        expect(mountedHeights).toEqual([124]);
    } finally {
        raf.mockRestore();
    }
});
