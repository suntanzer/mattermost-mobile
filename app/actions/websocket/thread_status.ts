// Copyright (c) 2015-present Mattermost, Inc. All Rights Reserved.
// See LICENSE.txt for license information.

import {setThreadStatus} from '@utils/thread_status';

export function handleThreadBridgeStatusEvent(serverUrl: string, msg: WebSocketMessage) {
    try {
        const raw = typeof msg.data?.status === 'string' ? JSON.parse(msg.data.status) : msg.data?.status;
        setThreadStatus(serverUrl, raw);
    } catch {
        // malformed plugin payload: ignore
    }
}
