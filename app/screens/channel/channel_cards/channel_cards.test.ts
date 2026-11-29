// Copyright (c) 2015-present Mattermost, Inc. All Rights Reserved.
// See LICENSE.txt for license information.

import {buildChannelCards} from './index';

describe('buildChannelCards', () => {
    it('orders root posts by latest activity and leaves out system messages', () => {
        const posts = [
            {id: 'old_busy', createAt: 100, type: ''},
            {id: 'new_quiet', createAt: 500, type: ''},
            {id: 'join', createAt: 900, type: 'system_join_channel'},
            {id: 'mid', createAt: 300, type: ''},
        ];
        const threads = [
            {id: 'old_busy', replyCount: 12, lastReplyAt: 1000},
            {id: 'mid', replyCount: 2, lastReplyAt: 400},
        ];
        const cards = buildChannelCards(posts as never, threads as never);
        expect(cards.map((c) => c.id)).toEqual(['old_busy', 'new_quiet', 'mid']);
        expect(cards[0]).toEqual({id: 'old_busy', createAt: 100, replyCount: 12, lastActivity: 1000});
        expect(cards[1]).toEqual({id: 'new_quiet', createAt: 500, replyCount: 0, lastActivity: 500});
    });
});
