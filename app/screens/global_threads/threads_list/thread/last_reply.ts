// Copyright (c) 2015-present Mattermost, Inc. All Rights Reserved.
// See LICENSE.txt for license information.

import type {StoredThreadReplyPreview} from '@queries/servers/system';
import type PostModel from '@typings/database/models/servers/post';

export type LastReply = {id: string; userId: string; message: string; createAt: number};

// Prefer the locally stored reply unless the server preview is newer.
export function pickLastReply(local?: PostModel, preview?: StoredThreadReplyPreview): LastReply | undefined {
    if (local && (!preview || local.createAt >= preview.create_at)) {
        return {id: local.id, userId: local.userId, message: local.message, createAt: local.createAt};
    }
    if (preview) {
        return {id: preview.post_id, userId: preview.user_id, message: preview.message, createAt: preview.create_at};
    }
    return undefined;
}
