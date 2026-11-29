// Copyright (c) 2015-present Mattermost, Inc. All Rights Reserved.
// See LICENSE.txt for license information.

import {getThreadTopic} from './thread_topic';

describe('getThreadTopic', () => {
    it.each([
        ['**📌 Deploy plan**\n\nbody', '📌 Deploy plan'],
        ['**Deploy plan**\n\nbody', '📌 Deploy plan'],
        ['[ Deploy plan ]\n\nbody', '📌 Deploy plan'],
        ['[Deploy plan] rest of line', '📌 Deploy plan'],
        ['First line\nsecond line', 'First line'],
        ['Plain paragraph\n\nnext paragraph', 'Plain paragraph'],
        ['', ''],
    ])('reads %j as %j', (message, topic) => {
        expect(getThreadTopic(message)).toBe(topic);
    });
});
