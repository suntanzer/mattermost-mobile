// Copyright (c) 2015-present Mattermost, Inc. All Rights Reserved.
// See LICENSE.txt for license information.

import {useDatabase} from '@nozbe/watermelondb/react';
import {renderHook, waitFor} from '@testing-library/react-native';

import {Screens} from '@constants';

import {warmConversation} from './conversation_warmup';
import useConversationWarmup from './use_conversation_warmup';

jest.mock('@nozbe/watermelondb/react', () => ({
    ...jest.requireActual('@nozbe/watermelondb/react'),
    useDatabase: jest.fn(),
}));
jest.mock('./conversation_warmup', () => ({
    ...jest.requireActual('./conversation_warmup'),
    warmConversation: jest.fn(),
}));

it('prepares the first 30 distinct list entries in order and pauses when the list is hidden', async () => {
    const database = {} as ReturnType<typeof useDatabase>;
    jest.mocked(useDatabase).mockReturnValue(database);
    let finishFirst!: () => void;
    const first = new Promise<void>((resolve) => {
        finishFirst = resolve;
    });
    jest.mocked(warmConversation).mockResolvedValue(undefined).mockReturnValueOnce(first);

    const ids = Array.from({length: 36}, (_, index) => `id-${index}`);
    const hook = renderHook(({visible}) => useConversationWarmup(Screens.THREAD, [ids[0], ...ids], visible), {initialProps: {visible: true}});
    try {
        await waitFor(() => expect(warmConversation).toHaveBeenCalledWith(database, Screens.THREAD, ids[0]));
        hook.rerender({visible: false});
        finishFirst();
        await new Promise((resolve) => setTimeout(resolve, 75));
        expect(warmConversation).toHaveBeenCalledTimes(1);

        jest.mocked(warmConversation).mockClear();
        hook.rerender({visible: true});
        await waitFor(() => expect(warmConversation).toHaveBeenCalledTimes(30), {timeout: 3000});
        expect(jest.mocked(warmConversation).mock.calls.map(([, , id]) => id)).toEqual(ids.slice(0, 30));
    } finally {
        hook.unmount();
    }
});
