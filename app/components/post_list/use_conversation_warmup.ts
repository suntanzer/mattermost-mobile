// Copyright (c) 2015-present Mattermost, Inc. All Rights Reserved.
// See LICENSE.txt for license information.

import {useDatabase} from '@nozbe/watermelondb/react';
import {useEffect} from 'react';

import {type ConversationScreen, MAX_WARM_CONVERSATIONS, warmConversation} from './conversation_warmup';

const START_DELAY = 120;
const BETWEEN_CONVERSATIONS_DELAY = 24;

export default function useConversationWarmup(screen: ConversationScreen, rankedIds: string[], visible: boolean) {
    const database = useDatabase();
    const rankedKey = JSON.stringify([...new Set(rankedIds)].slice(0, MAX_WARM_CONVERSATIONS));

    useEffect(() => {
        if (!database || !visible || rankedKey === '[]') {
            return undefined;
        }

        const ids: string[] = JSON.parse(rankedKey);
        let cancelled = false;
        let timer: ReturnType<typeof setTimeout>;
        const warmNext = (index: number) => {
            warmConversation(database, screen, ids[index]).then(() => {
                if (!cancelled && index + 1 < ids.length) {
                    timer = setTimeout(warmNext, BETWEEN_CONVERSATIONS_DELAY, index + 1);
                }
            });
        };
        timer = setTimeout(warmNext, START_DELAY, 0);

        return () => {
            cancelled = true;
            clearTimeout(timer);
        };
    }, [database, rankedKey, screen, visible]);
}
