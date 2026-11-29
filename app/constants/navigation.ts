// Copyright (c) 2015-present Mattermost, Inc. All Rights Reserved.
// See LICENSE.txt for license information.

import keyMirror from '@utils/key_mirror';

// Marks the newest message row; conversation-open diagnostics end on its layout.
export const CHANNEL_CONTENT_READY_NATIVE_ID = 'mattermost.channel.content-ready';

// Android conversation screens slide in from the right as soon as they are
// pushed. The slide gives the first message rows this long to render.
export const CONVERSATION_SLIDE_MS = 280;

const Navigation = keyMirror({
    NAVIGATE_TO_TAB: null,
    NAVIGATION_HOME: null,
    NAVIGATION_SHOW_OVERLAY: null,
});

export default Navigation;
