// Copyright (c) 2015-present Mattermost, Inc. All Rights Reserved.
// See LICENSE.txt for license information.

import {renderHook} from '@testing-library/react-hooks';

import {logInfo} from '@utils/log';
import {PERF_DIAG_TAG, resetPerfDiagForTests} from '@utils/perf_diag';

import {PIN_THRESHOLD, usePinToNewest} from './use_pin_to_newest';

import type {SharedValue} from 'react-native-reanimated';

jest.mock('@utils/log', () => ({logInfo: jest.fn()}));

const shared = (value: number) => ({value}) as SharedValue<number>;

const setup = (enabled = true) => {
    const scrollToOffset = jest.fn();
    const listRef = {current: {scrollToOffset}} as any;
    const scrollPosition = shared(0);
    const keyboardHeight = shared(0);
    const inputAccessoryHeight = shared(0);
    const hook = renderHook(({rows}) => usePinToNewest({
        listRef,
        scrollPosition,
        keyboardHeight,
        inputAccessoryHeight,
        enabled,
        rows,
        diagKind: 'thread',
        diagId: 'root1',
    }), {initialProps: {rows: 30}});
    return {hook, scrollToOffset, scrollPosition, keyboardHeight};
};

const listEvents = () => jest.mocked(logInfo).mock.calls.
    map(([line]) => String(line)).
    filter((line) => line.startsWith(PERF_DIAG_TAG)).
    map((line) => JSON.parse(line.slice(PERF_DIAG_TAG.length + 1))).
    filter((e) => e.kind === 'list');

describe('usePinToNewest', () => {
    beforeEach(() => {
        jest.mocked(logInfo).mockClear();
        resetPerfDiagForTests();
    });

    it('keeps the newest message in view when content changes and the reader has not scrolled away', () => {
        const {hook, scrollToOffset, keyboardHeight} = setup();
        keyboardHeight.value = 300;

        hook.result.current.onContentSizeChange(1000);
        hook.result.current.onContentSizeChange(400); // list shrank during a refresh
        hook.result.current.onContentSizeChange(400); // unchanged height: no scroll

        expect(scrollToOffset).toHaveBeenCalledTimes(2);
        expect(scrollToOffset).toHaveBeenLastCalledWith({offset: -300, animated: false});
    });

    it('leaves the position alone once the reader scrolls into history, and pins again at the newest message', () => {
        const {hook, scrollToOffset, scrollPosition} = setup();

        hook.result.current.onScrollBeginDrag();
        hook.result.current.onContentSizeChange(1000); // content changes while dragging
        scrollPosition.value = 2000;
        hook.result.current.onScrollEndDrag();
        hook.result.current.onContentSizeChange(1200);
        expect(scrollToOffset).not.toHaveBeenCalled();

        hook.result.current.onMomentumScrollBegin();
        scrollPosition.value = PIN_THRESHOLD - 1;
        hook.result.current.onMomentumScrollEnd();
        hook.result.current.onContentSizeChange(1300);
        expect(scrollToOffset).toHaveBeenCalledTimes(1);
    });

    it('stops pinning after a programmatic jump (unread line, highlight) and resumes on scroll to end', () => {
        const {hook, scrollToOffset} = setup();
        hook.result.current.unpin('scroll_to_index');
        hook.result.current.onContentSizeChange(1000);
        expect(scrollToOffset).not.toHaveBeenCalled();

        hook.result.current.pin();
        hook.result.current.onContentSizeChange(1100);
        expect(scrollToOffset).toHaveBeenCalledTimes(1);
    });

    it('does not pin highlight and permalink views', () => {
        const {hook, scrollToOffset} = setup(false);
        hook.result.current.onContentSizeChange(1000);
        expect(scrollToOffset).not.toHaveBeenCalled();
    });

    it('records a sudden shrink of the list', () => {
        const {hook} = setup();
        hook.rerender({rows: 28});
        hook.rerender({rows: 2});
        expect(listEvents()).toEqual([{v: 1, kind: 'list', event: 'list_shrink', conv: 'thread', id: 'root1', from: 28, to: 2, pinned: true}]);
    });
});
